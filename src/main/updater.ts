import {
  CHECK_INTERVAL_MS, CHECK_FAILED_TEXT, FIRST_CHECK_MS, INSTALL_FAILED_TEXT, initialUpdateState, latestVersionText,
  nextUpdateState,
  type UpdateEvent, type UpdateState,
} from '../core/update-state';

/** The slice of `electron-updater`'s autoUpdater that this adapter uses. */
export interface AutoUpdaterLike {
  autoDownload: boolean;
  autoInstallOnAppQuit: boolean;
  allowPrerelease: boolean;
  allowDowngrade: boolean;
  checkForUpdates(): Promise<unknown>;
  quitAndInstall(): void;
  on(event: string, cb: (...args: any[]) => void): unknown;
}

export interface UpdaterDeps {
  enabled: boolean;
  currentVersion: string;
  autoUpdater: AutoUpdaterLike;
  notify: (message: string) => void;
  log: (line: string) => void;
}

export interface Updater {
  state(): UpdateState;
  /** Menu action: install when ready, otherwise check now. */
  activate(): void;
  stop(): void;
}

export function createUpdater(deps: UpdaterDeps): Updater {
  const { autoUpdater: au, notify, log } = deps;
  let state = initialUpdateState(deps.enabled);
  let manual = false;
  let first: ReturnType<typeof setTimeout> | null = null;
  let every: ReturnType<typeof setInterval> | null = null;

  const send = (ev: UpdateEvent): void => {
    state = nextUpdateState(state, ev);
  };

  const check = (isManual: boolean): void => {
    // A scheduled check may re-run while a previous one is stale in `checking`
    // (electron-updater de-duplicates in-flight checks); a menu check may not.
    const ok = state.status === 'idle' || state.status === 'failed' || (!isManual && state.status === 'checking');
    if (!ok) return;
    manual = isManual;
    send({ type: 'check' });
    au.checkForUpdates()
      // A failed download rejects this second promise too.
      .then((r) => (r as { downloadPromise?: Promise<unknown> | null } | null)?.downloadPromise)
      .catch((e: unknown) => fail(e));
  };

  const fail = (e: unknown): void => {
    // One failure can arrive as an event and as a rejection. The first one changes the state.
    if (state.status !== 'checking' && state.status !== 'downloading' && state.status !== 'ready') return;
    log(`update failed: ${e instanceof Error ? e.message : String(e)}`);
    if (state.status === 'ready') notify(INSTALL_FAILED_TEXT);
    else if (manual) notify(CHECK_FAILED_TEXT);
    manual = false;
    send({ type: 'error' });
  };

  if (deps.enabled) {
    au.autoDownload = true;
    au.autoInstallOnAppQuit = true;
    au.allowPrerelease = false;
    au.allowDowngrade = false;
    au.on('update-available', (info: { version: string }) => send({ type: 'available', version: info.version }));
    au.on('update-not-available', () => {
      send({ type: 'none' });
      if (manual) notify(latestVersionText(deps.currentVersion));
      manual = false;
    });
    au.on('update-downloaded', (info: { version: string }) => send({ type: 'downloaded', version: info.version }));
    au.on('error', fail);
    first = setTimeout(() => {
      check(false);
      every = setInterval(() => check(false), CHECK_INTERVAL_MS);
    }, FIRST_CHECK_MS);
  }

  return {
    state: () => state,
    activate: () => {
      if (state.status === 'ready') au.quitAndInstall();
      else check(true);
    },
    stop: () => {
      if (first) clearTimeout(first);
      if (every) clearInterval(every);
      first = null;
      every = null;
    },
  };
}
