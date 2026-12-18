import type { ChargeMode, DeviceState, PowerMode } from '../shared/types';
import type { PsCommand, PsResult, PsRunner } from './ps-command';
import { parseChargeMode, parseDiag, parsePowerMode } from './parse';

export type BatteryErrorKind =
  | 'driver-missing' | 'firmware-ignored' | 'unsupported' | 'timeout' | 'unexpected';
export class BatteryError extends Error {
  constructor(readonly kind: BatteryErrorKind, message: string) { super(message); }
}
export interface BatteryClient {
  read(): Promise<DeviceState>;
  diagText(): Promise<string>;
  setCharge(m: ChargeMode): Promise<ChargeMode>;
  toggle(a: 'toggle-conservation' | 'toggle-rapid'): Promise<ChargeMode>;
  setPower(m: PowerMode): Promise<PowerMode>;
  stepPower(): Promise<PowerMode>;
}

function firstLine(s: string): string {
  return s.split(/\r?\n/).map((l) => l.trim()).find((l) => l !== '') ?? '';
}

function failure(r: PsResult): BatteryError {
  // Script messages are on stdout; stderr only carries a failed spawn (code -1).
  const text = firstLine(r.stdout) || firstLine(r.stderr);
  if (r.timedOut) return new BatteryError('timeout', text || 'PowerShell timed out');
  if (r.code === 2) return new BatteryError('driver-missing', text || 'Energy driver missing');
  if (r.code === 3) return new BatteryError('firmware-ignored', text || 'Firmware ignored the write');
  return new BatteryError('unexpected', text || `PowerShell exited with code ${r.code}`);
}

export function createBatteryClient(run: PsRunner, now: () => number = Date.now): BatteryClient {
  let tail: Promise<unknown> = Promise.resolve();

  // One command at a time, in order. A failed call never blocks the next one.
  function exec(c: PsCommand): Promise<PsResult> {
    const p = tail.then(() => run(c));
    tail = p.catch(() => undefined);
    return p.catch((e: unknown) => {
      throw new BatteryError('unexpected', e instanceof Error ? e.message : String(e));
    });
  }

  async function ok(c: PsCommand): Promise<PsResult> {
    const r = await exec(c);
    if (r.timedOut || r.code !== 0) throw failure(r);
    return r;
  }

  async function chargeCall(c: PsCommand): Promise<ChargeMode> {
    const r = await ok(c);
    const mode = parseChargeMode(firstLine(r.stdout));
    if (!mode) throw new BatteryError('unexpected', `Unexpected output: ${firstLine(r.stdout)}`);
    return mode;
  }

  async function powerCall(c: PsCommand): Promise<PowerMode> {
    const r = await ok(c);
    const line = firstLine(r.stdout);
    if (line === 'powermode=absent') throw new BatteryError('unsupported', 'Power mode is not supported');
    const mode = parsePowerMode(line);
    if (!mode) throw new BatteryError('unexpected', `Unexpected output: ${line}`);
    return mode;
  }

  return {
    async read() {
      const r = await ok({ cmd: 'diag' });
      const { driverOk, state } = parseDiag(r.stdout, now());
      if (!driverOk) throw new BatteryError('driver-missing', 'Energy driver is not available');
      return state;
    },
    async diagText() {
      return (await ok({ cmd: 'diag' })).stdout;
    },
    setCharge: (mode) => chargeCall({ cmd: 'set', mode }),
    toggle: (cmd) => chargeCall({ cmd }),
    setPower: (mode) => powerCall({ cmd: 'power-set', mode }),
    stepPower: () => powerCall({ cmd: 'power-step' }),
  };
}
