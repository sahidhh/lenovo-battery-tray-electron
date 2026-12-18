import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { BatteryError, createBatteryClient } from '../../src/core/battery-client';
import type { PsCommand, PsResult, PsRunner } from '../../src/core/ps-command';

const fixture = readFileSync(join(__dirname, '../fixtures/diag.txt'), 'utf8');

const res = (p: Partial<PsResult> = {}): PsResult => ({
  code: 0, stdout: '', stderr: '', timedOut: false, ...p,
});
const fake = (r: PsResult | ((c: PsCommand) => PsResult)) =>
  vi.fn<PsRunner>(async (c) => (typeof r === 'function' ? r(c) : r));

async function kind(p: Promise<unknown>): Promise<string> {
  try { await p; } catch (e) { return e instanceof BatteryError ? e.kind : 'not-battery-error'; }
  return 'resolved';
}

describe('read', () => {
  it('makes exactly one diag call and returns the state', async () => {
    const run = fake(res({ stdout: fixture }));
    const s = await createBatteryClient(run, () => 7).read();
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith({ cmd: 'diag' });
    expect(s).toEqual({
      charge: 'Conservation',
      caps: { conservation: true, rapid: true },
      power: { mode: 'Auto', available: ['Auto', 'Cool', 'Performance'] },
      readAt: 7,
    });
  });

  it('rejects with driver-missing when energydrv is not ok', async () => {
    const out = 'energydrv=err=2\nmode=error:x\ncaps=cons:False,rapid:False\npowermode=Auto\npowerraw=auto=2 cur=0 cap=10\n';
    expect(await kind(createBatteryClient(fake(res({ stdout: out }))).read())).toBe('driver-missing');
  });

  it('mode=error with a good driver gives charge null', async () => {
    const out = fixture.replace('mode=Conservation', 'mode=error:x');
    expect((await createBatteryClient(fake(res({ stdout: out }))).read()).charge).toBeNull();
  });

  it('diagText returns raw stdout from one call', async () => {
    const run = fake(res({ stdout: fixture }));
    expect(await createBatteryClient(run).diagText()).toBe(fixture);
    expect(run).toHaveBeenCalledTimes(1);
  });
});

describe('error mapping', () => {
  it.each([
    [{ code: 2 }, 'driver-missing'],
    [{ code: 3 }, 'firmware-ignored'],
    [{ code: 1 }, 'unexpected'],
    [{ code: -1, stderr: 'spawn failed' }, 'unexpected'],
    [{ code: 0, timedOut: true }, 'timeout'],
    [{ code: -1, timedOut: true }, 'timeout'],
  ] as [Partial<PsResult>, string][])('%j gives %s', async (p, want) => {
    expect(await kind(createBatteryClient(fake(res(p))).setCharge('Normal'))).toBe(want);
    expect(await kind(createBatteryClient(fake(res(p))).read())).toBe(want);
  });

  it('keeps the script message from stdout', async () => {
    const c = createBatteryClient(fake(res({ code: 3, stdout: 'ignored, state is Normal\r\n' })));
    await expect(c.setCharge('Conservation')).rejects.toThrow('state is Normal');
  });

  it('maps a runner rejection to unexpected', async () => {
    const c = createBatteryClient(vi.fn<PsRunner>(async () => { throw new Error('boom'); }));
    expect(await kind(c.read())).toBe('unexpected');
  });
});

describe('writes', () => {
  it('setCharge sends the set command and parses CRLF output', async () => {
    const run = fake(res({ stdout: 'Conservation\r\n' }));
    expect(await createBatteryClient(run).setCharge('Conservation')).toBe('Conservation');
    expect(run).toHaveBeenCalledWith({ cmd: 'set', mode: 'Conservation' });
  });

  it('toggle returns the new mode', async () => {
    const run = fake(res({ stdout: 'RapidCharge\r\n' }));
    expect(await createBatteryClient(run).toggle('toggle-rapid')).toBe('RapidCharge');
    expect(run).toHaveBeenCalledWith({ cmd: 'toggle-rapid' });
  });

  it('setPower and stepPower return the new power mode', async () => {
    const run = fake(res({ stdout: 'Cool\r\n' }));
    const c = createBatteryClient(run);
    expect(await c.setPower('Cool')).toBe('Cool');
    expect(run).toHaveBeenLastCalledWith({ cmd: 'power-set', mode: 'Cool' });
    expect(await c.stepPower()).toBe('Cool');
    expect(run).toHaveBeenLastCalledWith({ cmd: 'power-step' });
  });

  it('powermode=absent with exit 0 gives unsupported', async () => {
    const c = createBatteryClient(fake(res({ stdout: 'powermode=absent\r\n' })));
    expect(await kind(c.setPower('Cool'))).toBe('unsupported');
    expect(await kind(c.stepPower())).toBe('unsupported');
  });

  it('unparseable output gives unexpected', async () => {
    const c = createBatteryClient(fake(res({ stdout: 'what\r\n' })));
    expect(await kind(c.setCharge('Normal'))).toBe('unexpected');
    expect(await kind(c.stepPower())).toBe('unexpected');
  });
});

describe('serialisation', () => {
  it('never runs two commands at once, in order', async () => {
    let active = 0;
    let maxActive = 0;
    const order: string[] = [];
    const run: PsRunner = async (c) => {
      active++;
      maxActive = Math.max(maxActive, active);
      order.push(c.cmd);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return res({ stdout: c.cmd === 'diag' ? fixture : 'Normal\r\n' });
    };
    const client = createBatteryClient(run);
    await Promise.all([client.read(), client.toggle('toggle-rapid'), client.setCharge('Normal')]);
    expect(maxActive).toBe(1);
    expect(order).toEqual(['diag', 'toggle-rapid', 'set']);
  });

  it('a failed call does not block the next one', async () => {
    const run = vi.fn<PsRunner>()
      .mockResolvedValueOnce(res({ code: 2, stdout: 'cannot open' }))
      .mockResolvedValueOnce(res({ stdout: 'Normal\r\n' }));
    const c = createBatteryClient(run);
    const first = kind(c.setCharge('Normal'));
    const second = c.setCharge('Normal');
    expect(await first).toBe('driver-missing');
    expect(await second).toBe('Normal');
  });

  it('a rejecting runner does not block the next call', async () => {
    const run = vi.fn<PsRunner>()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(res({ stdout: fixture }));
    const c = createBatteryClient(run);
    const first = kind(c.read());
    const second = c.read();
    expect(await first).toBe('unexpected');
    expect((await second).charge).toBe('Conservation');
  });
});
