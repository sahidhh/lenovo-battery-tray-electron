import type { ChargeMode, DeviceState, HotkeyAction, PowerMode } from '../shared/types';
import { BatteryError, type BatteryClient, type BatteryErrorKind } from './battery-client';
import { POWER_LABELS } from './menu-model';

export interface ControllerView {
  state: DeviceState | null;              // null = not read yet
  error: BatteryErrorKind | 'not-windows' | null;
  busy: boolean;
}
export interface Controller {
  view(): ControllerView;
  refresh(maxAgeMs?: number): Promise<void>;   // skips if readAt is newer; calls never stack
  runAction(a: HotkeyAction): Promise<void>;   // ignored while the same action runs
  setCharge(m: ChargeMode): Promise<void>;
  setPower(m: PowerMode): Promise<void>;
  diagText(): Promise<string>;
  onChange(cb: (v: ControllerView) => void): () => void;
  onNotify(cb: (message: string) => void): () => void;
}

export const NOT_WINDOWS_TEXT = 'Needs a Lenovo laptop on Windows';
const DRIVER_TEXT = 'Lenovo Energy driver not found';

function describe(e: unknown, target?: string): { kind: BatteryErrorKind; message: string } {
  const kind = e instanceof BatteryError ? e.kind : 'unexpected';
  const raw = e instanceof Error ? e.message : String(e);
  if (kind === 'driver-missing') return { kind, message: DRIVER_TEXT };
  if (kind === 'firmware-ignored' && target) return { kind, message: `Firmware ignored ${target}` };
  if (kind === 'timeout') return { kind, message: 'PowerShell timed out' };
  return { kind, message: raw };
}

export function createController(client: BatteryClient | null, now: () => number = Date.now): Controller {
  let view: ControllerView = { state: null, error: client ? null : 'not-windows', busy: false };
  const changeCbs = new Set<(v: ControllerView) => void>();
  const notifyCbs = new Set<(m: string) => void>();
  const running = new Set<string>();
  let reading: Promise<void> | null = null;

  const set = (patch: Partial<ControllerView>): void => {
    view = { ...view, ...patch };
    for (const cb of [...changeCbs]) cb(view);
  };
  const notify = (m: string): void => { for (const cb of [...notifyCbs]) cb(m); };

  function doRead(c: BatteryClient): Promise<void> {
    reading ??= (async () => {
      try {
        const state = await c.read();
        set({ state, error: null });
      } catch (e) {
        const { kind, message } = describe(e);
        if (view.error !== kind) notify(message);
        set({ error: kind });
      } finally {
        reading = null;
      }
    })();
    return reading;
  }

  // Runs one write. `apply` maps the returned mode onto the state, with no second client call.
  async function write<T>(key: string, c: BatteryClient, target: string | undefined,
    call: () => Promise<T>, apply: (r: T, s: DeviceState) => DeviceState, after?: (r: T) => void): Promise<void> {
    if (running.has(key)) return;
    running.add(key);
    set({ busy: true });
    try {
      const r = await call();
      const s = view.state;
      set({ state: s ? apply(r, { ...s, readAt: now() }) : s, error: null });
      after?.(r);
    } catch (e) {
      const { kind, message } = describe(e, target);
      notify(message);
      set({ error: kind });
      if (kind !== 'driver-missing') await doRead(c);
    } finally {
      running.delete(key);
      set({ busy: running.size > 0 });
    }
  }

  const withCharge = (m: ChargeMode, s: DeviceState): DeviceState => ({ ...s, charge: m });
  const withPower = (m: PowerMode, s: DeviceState): DeviceState =>
    ({ ...s, power: s.power ? { ...s.power, mode: m } : s.power });

  if (!client) {
    return {
      view: () => view,
      refresh: async () => undefined,
      runAction: async () => undefined,
      setCharge: async () => undefined,
      setPower: async () => undefined,
      diagText: async () => NOT_WINDOWS_TEXT,
      onChange: (cb) => { changeCbs.add(cb); return () => { changeCbs.delete(cb); }; },
      onNotify: (cb) => { notifyCbs.add(cb); return () => { notifyCbs.delete(cb); }; },
    };
  }
  const c = client;

  return {
    view: () => view,
    async refresh(maxAgeMs = 0) {
      const s = view.state;
      if (maxAgeMs > 0 && s && !view.error && now() - s.readAt < maxAgeMs) return;
      await doRead(c);
    },
    runAction(a) {
      if (a === 'power-step') {
        return write(a, c, undefined, () => c.stepPower(), withPower,
          (m) => notify(`Power mode: ${POWER_LABELS[m]}`));
      }
      const target = a === 'toggle-rapid' ? 'RapidCharge' : 'Conservation';
      return write(a, c, target, () => c.toggle(a), withCharge);
    },
    setCharge: (m) => write(`charge:${m}`, c, m, () => c.setCharge(m), withCharge),
    setPower: (m) => write(`power:${m}`, c, m, () => c.setPower(m), withPower),
    async diagText() {
      try { return await c.diagText(); } catch (e) { throw new Error(describe(e).message); }
    },
    onChange: (cb) => { changeCbs.add(cb); return () => { changeCbs.delete(cb); }; },
    onNotify: (cb) => { notifyCbs.add(cb); return () => { notifyCbs.delete(cb); }; },
  };
}
