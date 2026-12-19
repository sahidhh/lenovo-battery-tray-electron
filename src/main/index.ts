import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BrowserWindow, Notification, Tray, app, globalShortcut, session } from 'electron';
import { createBatteryClient } from '../core/battery-client';
import { createConfigStore } from '../core/config';
import { createController, type Controller } from '../core/controller';
import { shouldRegisterHotkeys } from '../core/hotkeys';
import { CHANNELS } from '../shared/ipc';
import type { HotkeyAction } from '../shared/types';
import { applyHotkeys, clearHotkeys } from './hotkeys';
import { registerIpc } from './ipc';
import { autoUpdater } from 'electron-updater';
import { isUpdateEnabled } from '../core/update-state';
import { createSettingsWindow } from './settings-window';
import { createUpdater, type Updater } from './updater';
import { createPsRunner, resolveResource, resolveScriptPath } from './ps-runner';
import { SMOKE_TIMEOUT_MS, parseSmokeArgs, runSmoke, writeResult } from './smoke';
import { NOTIFY_TITLE, createTrayAdapter } from './tray';

const APP_ID = 'io.github.sahidhh.lenovo-battery-tray-electron';
const smokeArgs = parseSmokeArgs(process.argv);

app.setAppUserModelId(APP_ID);

// A smoke run uses its own throwaway profile, so it never collides with a running instance.
let smokeDir: string | null = null;
if (smokeArgs.enabled) {
  smokeDir = mkdtempSync(join(tmpdir(), 'lbte-smoke-'));
  app.setPath('userData', smokeDir);
}

const resourceOpts = () => ({
  isPackaged: app.isPackaged,
  resourcesPath: process.resourcesPath,
  appRoot: app.getAppPath(),
});

let tray: Tray | null = null;
let controller: Controller | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let updater: Updater | null = null;
let endCapture: () => void = () => {};

const settings = createSettingsWindow({
  preloadFile: join(__dirname, '../preload/index.js'),
  onBlur: () => endCapture(),
  load: (w) => {
    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
      void w.loadURL(process.env.ELECTRON_RENDERER_URL);
    } else {
      void w.loadFile(join(__dirname, '../renderer/index.html'));
    }
  },
});

function createTray(c: Controller): Tray {
  return createTrayAdapter({
    controller: c,
    iconPath: (name) => resolveResource(`icons/${name}.png`, resourceOpts()),
    onQuit: () => app.quit(),
    onSettings: () => settings.open(),
    updater: updater ?? undefined,
  });
}

function finishSmoke(code: number): void {
  try {
    // Best effort: Chromium still holds files in the profile, so this can fail on Windows.
    if (smokeDir) rmSync(smokeDir, { recursive: true, force: true });
  } catch {
    // The exit code must not depend on cleanup.
  }
  app.exit(code);
}

async function startSmoke(w: BrowserWindow): Promise<void> {
  const timer = setTimeout(() => {
    writeResult(smokeArgs.out, {
      ok: false, platform: process.platform, packaged: app.isPackaged, electron: process.versions.electron,
      durationMs: SMOKE_TIMEOUT_MS,
      checks: [{ name: 'hard-timeout', ok: false, detail: `no result after ${SMOKE_TIMEOUT_MS} ms`, ms: SMOKE_TIMEOUT_MS }],
    });
    finishSmoke(1);
  }, SMOKE_TIMEOUT_MS);
  try {
    await new Promise<void>((resolve, reject) => {
      w.webContents.once('did-finish-load', () => resolve());
      w.webContents.once('did-fail-load', (_e, code, desc) => reject(new Error(`load failed ${code} ${desc}`)));
    });
    const o = resourceOpts();
    const win32 = process.platform === 'win32';
    const code = await runSmoke(
      {
        win: w,
        tray,
        platform: process.platform,
        runner: win32 ? createPsRunner(resolveScriptPath(o)) : null,
        preloadFile: join(__dirname, '../preload/index.js'),
        requiredFiles: [
          resolveScriptPath(o),
          ...['tray-normal', 'tray-conservation', 'tray-rapid'].map((n) => resolveResource(`icons/${n}.png`, o)),
        ],
      },
      { packaged: app.isPackaged, electron: process.versions.electron, out: smokeArgs.out },
    );
    clearTimeout(timer);
    finishSmoke(code);
  } catch (e) {
    clearTimeout(timer);
    writeResult(smokeArgs.out, {
      ok: false, platform: process.platform, packaged: app.isPackaged, electron: process.versions.electron,
      durationMs: 0,
      checks: [{ name: 'smoke-harness', ok: false, detail: e instanceof Error ? e.message : String(e), ms: 0 }],
    });
    finishSmoke(1);
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (app.isReady()) settings.open(); });
  app.on('before-quit', () => settings.markQuitting());
  // A tray app stays resident when its window closes.
  app.on('window-all-closed', () => {});
  void app.whenReady().then(() => {
    app.dock?.hide();
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    // No PsRunner is created off Windows: a null client gives the "not-windows" controller.
    controller = createController(
      process.platform === 'win32' ? createBatteryClient(createPsRunner(resolveScriptPath(resourceOpts()))) : null,
    );
    const notify = (message: string): void => { new Notification({ title: NOTIFY_TITLE, body: message }).show(); };
    updater = createUpdater({
      enabled: isUpdateEnabled({ isPackaged: app.isPackaged, platform: process.platform, smoke: smokeArgs.enabled }),
      currentVersion: app.getVersion(),
      autoUpdater,
      notify,
      log: (line) => console.warn(line),
    });
    tray = createTray(controller);
    const c = controller;
    const store = createConfigStore(join(app.getPath('userData'), 'config.json'));
    const loaded = store.load();
    if (loaded.warning) notify(loaded.warning);
    const hotkeysOn = shouldRegisterHotkeys(process.argv, process.platform);
    const run = (a: HotkeyAction): void => { void c.runAction(a); };
    if (hotkeysOn) applyHotkeys(loaded.config, { run, notify });
    ({ endCapture } = registerIpc({
      controller: c,
      store,
      initial: loaded.config,
      // The window reports failures in its result, so these calls stay silent.
      applyHotkeys: (cfg) => (hotkeysOn ? applyHotkeys(cfg, { run, notify: () => {} }) : []),
      suspendHotkeys: (on) => globalShortcut.setSuspended(on),
      isTrustedFrame: (f) => settings.isTrustedFrame(f),
    }));
    c.onChange((v) => {
      const w = settings.current();
      if (w) w.webContents.send(CHANNELS.state, v);
    });
    // A smoke run makes only its own diag calls.
    if (!smokeArgs.enabled) {
      void controller.refresh();
      if (loaded.config.pollSeconds > 0) {
        pollTimer = setInterval(() => { void c.refresh(); }, loaded.config.pollSeconds * 1000);
      }
    }
    if (smokeArgs.enabled) void startSmoke(settings.ensure());
  });
  app.on('will-quit', () => {
    updater?.stop();
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = null;
    clearHotkeys();
  });
}
