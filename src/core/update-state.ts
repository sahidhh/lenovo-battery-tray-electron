export type UpdateStatus = 'disabled' | 'idle' | 'checking' | 'downloading' | 'ready' | 'failed';

export interface UpdateState {
  status: UpdateStatus;
  /** Version of the update being downloaded or ready. */
  version: string | null;
}

export type UpdateEvent =
  | { type: 'check' }
  | { type: 'available'; version: string }
  | { type: 'none' }
  | { type: 'downloaded'; version: string }
  | { type: 'error' };

export const FIRST_CHECK_MS = 30_000;
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

export interface UpdateEnv { isPackaged: boolean; platform: string; smoke: boolean }

export function isUpdateEnabled(e: UpdateEnv): boolean {
  return e.isPackaged && e.platform === 'win32' && !e.smoke;
}

export function initialUpdateState(enabled: boolean): UpdateState {
  return { status: enabled ? 'idle' : 'disabled', version: null };
}

/** A pure transition. `disabled` and `ready` never change; a new check never starts while one runs. */
export function nextUpdateState(s: UpdateState, ev: UpdateEvent): UpdateState {
  if (s.status === 'disabled' || s.status === 'ready') return s;
  switch (ev.type) {
    case 'check':
      return s.status === 'checking' || s.status === 'downloading' ? s : { status: 'checking', version: null };
    case 'available':
      return { status: 'downloading', version: ev.version };
    case 'none':
      return { status: 'idle', version: null };
    case 'downloaded':
      return { status: 'ready', version: ev.version };
    case 'error':
      return { status: 'failed', version: null };
  }
}

export interface UpdateMenuItem { label: string; enabled: boolean; visible: boolean }

export function updateMenuItem(s: UpdateState): UpdateMenuItem {
  switch (s.status) {
    case 'disabled': return { label: 'Check for updates', enabled: false, visible: false };
    case 'checking': return { label: 'Checking for updates', enabled: false, visible: true };
    case 'downloading': return { label: 'Downloading update', enabled: false, visible: true };
    case 'ready': return { label: `Restart to update to ${s.version ?? ''}`.trim(), enabled: true, visible: true };
    default: return { label: 'Check for updates', enabled: true, visible: true };
  }
}

export const CHECK_FAILED_TEXT = 'The update failed. Try again later.';
export const INSTALL_FAILED_TEXT = 'The update could not be installed. Quit the app to try again.';
export const latestVersionText = (version: string): string => `You have the latest version (${version})`;
