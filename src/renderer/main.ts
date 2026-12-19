import type { ControllerView } from '../core/controller';
import type { Api, LoginState } from '../shared/ipc';
import type { HotkeyAction } from '../shared/types';
import { captureHotkey } from './hotkey-capture';

declare global {
  interface Window {
    api: Api;
  }
}

const ACTIONS: readonly HotkeyAction[] = ['toggle-conservation', 'toggle-rapid', 'power-step'];
const NOT_AVAILABLE = 'Not available';

const ERROR_TEXT: Record<string, string> = {
  'not-windows': 'Needs a Lenovo laptop on Windows',
  'driver-missing': 'The Lenovo energy driver could not be opened.',
  'firmware-ignored': 'The firmware ignored the change. The mode shown is the real mode.',
  unsupported: 'This laptop does not support that.',
  timeout: 'PowerShell took too long to answer.',
  unexpected: 'Something unexpected went wrong.',
};

function el<T extends HTMLElement>(id: string): T {
  const e = document.getElementById(id);
  if (!e) throw new Error(`missing #${id}`);
  return e as T;
}

let saved: Record<HotkeyAction, string> = { 'toggle-conservation': '', 'toggle-rapid': '', 'power-step': '' };

function renderState(view: ControllerView): void {
  const s = view.state;
  el('charge').textContent = s ? (s.charge ?? NOT_AVAILABLE) : view.error ? NOT_AVAILABLE : 'Reading…';
  el('power').textContent = s ? (s.power?.mode ?? NOT_AVAILABLE) : view.error ? NOT_AVAILABLE : 'Reading…';
  const problem = el('problem');
  problem.textContent = view.error ? (ERROR_TEXT[view.error] ?? ERROR_TEXT['unexpected'] ?? '') : '';
  problem.hidden = !view.error;
}

function renderHotkeys(): void {
  for (const a of ACTIONS) {
    const input = el<HTMLInputElement>(`hk-${a}`);
    input.value = saved[a] === '' ? 'Off' : saved[a];
  }
}

function renderLogin(login: LoginState): void {
  const box = el<HTMLInputElement>('login');
  box.checked = login === 'on';
  box.disabled = login === 'unavailable';
  el('login-why').textContent = login === 'unavailable'
    ? 'Only the installed app on Windows can start at login.'
    : '';
}

function errorText(e: unknown): string {
  return e instanceof Error && e.message ? e.message : 'Unknown error';
}

async function save(action: HotkeyAction, value: string): Promise<void> {
  const why = el(`why-${action}`);
  why.textContent = '';
  try {
    const res = await window.api.saveHotkeys({ ...saved, [action]: value });
    saved = res.hotkeys;
    const r = res.results[action];
    if (!r.ok) why.textContent = r.reason;
    // A refusal on one field must show beside that field, not another.
    for (const a of ACTIONS) {
      const other = res.results[a];
      if (a !== action && !other.ok) el(`why-${a}`).textContent = other.reason;
    }
  } catch (e) {
    why.textContent = `Could not save: ${errorText(e)}`;
  }
  renderHotkeys();
}

function wireHotkey(action: HotkeyAction): void {
  const input = el<HTMLInputElement>(`hk-${action}`);
  input.addEventListener('focus', () => { input.classList.add('capturing'); void window.api.setCapturing(true); });
  input.addEventListener('blur', () => { input.classList.remove('capturing'); void window.api.setCapturing(false); renderHotkeys(); });
  input.addEventListener('keydown', (e) => {
    const r = captureHotkey(e);
    if (r.kind === 'ignore') return;
    e.preventDefault();
    if (r.kind === 'cancel') { input.blur(); return; }
    if (r.kind === 'invalid') { el(`why-${action}`).textContent = r.reason; return; }
    void save(action, r.kind === 'clear' ? '' : r.value);
  });
}

async function init(): Promise<void> {
  ACTIONS.forEach(wireHotkey);

  el<HTMLInputElement>('login').addEventListener('change', async (e) => {
    const box = e.currentTarget as HTMLInputElement;
    try {
      renderLogin(await window.api.setOpenAtLogin(box.checked));
    } catch (err) {
      box.checked = !box.checked;
      el('login-why').textContent = `Could not change it: ${errorText(err)}`;
    }
  });

  el('copy').addEventListener('click', async () => {
    const out = el('copy-result');
    out.className = 'hint';
    try {
      await window.api.copyDiag();
      out.textContent = 'Diagnostics copied to the clipboard.';
      out.classList.add('ok');
    } catch (err) {
      out.textContent = `Could not copy diagnostics: ${errorText(err)}`;
      out.classList.add('bad');
    }
  });

  window.api.onState(renderState);

  // Windows Settings can change the startup entry while this window is hidden.
  window.addEventListener('focus', () => {
    window.api.getView().then((v) => renderLogin(v.login)).catch(() => {});
  });

  try {
    const v = await window.api.getView();
    saved = v.hotkeys;
    renderState(v.controller);
    renderHotkeys();
    renderLogin(v.login);
    el('about').textContent = `Version ${v.version}`;
  } catch (e) {
    const problem = el('problem');
    problem.textContent = `Could not load settings: ${errorText(e)}`;
    problem.hidden = false;
  }
  // The smoke test reads this flag to prove the renderer script ran under the CSP.
  document.body.dataset.ready = 'true';
}

void init();

export {};
