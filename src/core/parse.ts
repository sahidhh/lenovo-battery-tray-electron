import type { ChargeMode, DeviceState, PowerMode } from '../shared/types';

const CHARGE_MODES: readonly ChargeMode[] = ['Normal', 'Conservation', 'RapidCharge'];
const POWER_MODES: readonly PowerMode[] = ['Auto', 'Cool', 'Performance'];

export function parseChargeMode(s: string): ChargeMode | null {
  const t = s.trim();
  return CHARGE_MODES.find((m) => m === t) ?? null;
}

export function parsePowerMode(s: string): PowerMode | null {
  const t = s.trim();
  return POWER_MODES.find((m) => m === t) ?? null;
}

/** Split `key=value` lines on the FIRST `=` only. Accepts LF or CRLF; ignores blank lines. */
export function parseKeyValues(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i <= 0) continue;
    out.set(line.slice(0, i).trim(), line.slice(i + 1).trim());
  }
  return out;
}

/** `cap` is a decimal mask: bit 0 CLEAR = Auto, bit 1 = Cool, bit 3 = Performance. */
export function availableFromCap(cap: number): PowerMode[] {
  const out: PowerMode[] = [];
  if ((cap & 1) === 0) out.push('Auto');
  if ((cap & 2) !== 0) out.push('Cool');
  if ((cap & 8) !== 0) out.push('Performance');
  return out;
}

export interface ParsedDiag {
  driverOk: boolean;
  state: DeviceState;
}

export function parseDiag(text: string, readAt: number): ParsedDiag {
  const kv = parseKeyValues(text);

  const driverOk = kv.get('energydrv') === 'ok';

  const charge = parseChargeMode(kv.get('mode') ?? '');

  const capsText = kv.get('caps') ?? '';
  const caps = {
    conservation: /\bcons:True\b/i.test(capsText),
    rapid: /\brapid:True\b/i.test(capsText),
  };

  let power: DeviceState['power'] = null;
  const pm = kv.get('powermode');
  if (pm !== undefined && pm !== 'absent') {
    const capMatch = /\bcap=(\d+)/.exec(kv.get('powerraw') ?? '');
    const isError = pm.startsWith('error:');
    power = {
      mode: isError ? null : parsePowerMode(pm),
      available: isError || !capMatch ? [] : availableFromCap(Number(capMatch[1])),
    };
  }

  return { driverOk, state: { charge, caps, power, readAt } };
}
