import { BrowserWindow } from 'electron';

export interface SettingsWindowDeps {
  preloadFile: string;
  /** Loads the settings page into the window. */
  load: (w: BrowserWindow) => void;
  /** The window lost focus or was hidden. */
  onBlur: () => void;
}

export interface SettingsWindow {
  /** Creates the window hidden if it does not exist yet. */
  ensure(): BrowserWindow;
  /** Shows and focuses the one window. A second call never makes another. */
  open(): void;
  current(): BrowserWindow | null;
  /** True only for the main frame of the settings window. */
  isTrustedFrame(frame: unknown): boolean;
  /** Called on `before-quit`: from then on close really closes. */
  markQuitting(): void;
}

export function createSettingsWindow(deps: SettingsWindowDeps): SettingsWindow {
  let win: BrowserWindow | null = null;
  let quitting = false;

  const current = (): BrowserWindow | null => (win && !win.isDestroyed() ? win : null);

  function ensure(): BrowserWindow {
    const existing = current();
    if (existing) return existing;
    const w = new BrowserWindow({
      show: false,
      width: 480,
      height: 560,
      title: 'Lenovo Battery Tray',
      webPreferences: {
        preload: deps.preloadFile,
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    });
    w.removeMenu();
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.webContents.on('will-attach-webview', (e) => e.preventDefault());
    w.on('close', (e) => {
      if (quitting) return;
      e.preventDefault();
      w.hide();
    });
    w.on('blur', deps.onBlur);
    w.on('hide', deps.onBlur);
    w.on('closed', () => { if (win === w) win = null; });
    win = w;
    deps.load(w);
    return w;
  }

  return {
    ensure,
    open() {
      const w = ensure();
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
    },
    current,
    isTrustedFrame(frame) {
      const w = current();
      return !!w && !!frame && frame === w.webContents.mainFrame;
    },
    markQuitting() { quitting = true; },
  };
}
