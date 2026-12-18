import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { availableFromCap, parseDiag, parseKeyValues } from '../../src/core/parse';

const fixture = readFileSync(join(__dirname, '../fixtures/diag.txt'), 'utf8');

// Driver-missing diag output from the spec, inline.
const driverMissing = [
  'energydrv=err=2',
  'mode=error:cannot open \\\\.\\EnergyDrv (Win32 error 2)',
  'caps=cons:False,rapid:False',
  'powermode=Auto',
  'powerraw=auto=2 cur=0 cap=10',
].join('\n');

describe('parseKeyValues', () => {
  it('splits on the first = only', () => {
    expect(parseKeyValues('powerraw=auto=2 cur=0 cap=10\n').get('powerraw')).toBe('auto=2 cur=0 cap=10');
  });
});

describe('availableFromCap', () => {
  it.each([
    [10, ['Auto', 'Cool', 'Performance']],
    [11, ['Cool', 'Performance']],
    [2, ['Auto', 'Cool']],
  ])('cap %i', (cap, want) => {
    expect(availableFromCap(cap)).toEqual(want);
  });
});

describe('parseDiag', () => {
  it('parses the real fixture', () => {
    const { driverOk, state } = parseDiag(fixture, 42);
    expect(driverOk).toBe(true);
    expect(state).toEqual({
      charge: 'Conservation',
      caps: { conservation: true, rapid: true },
      power: { mode: 'Auto', available: ['Auto', 'Cool', 'Performance'] },
      readAt: 42,
    });
  });

  it('parses CRLF and trailing blank lines the same as LF', () => {
    const crlf = fixture.replace(/\n/g, '\r\n') + '\r\n\r\n';
    expect(parseDiag(crlf, 1)).toEqual(parseDiag(fixture, 1));
    expect(parseDiag(fixture + '\n\n', 1)).toEqual(parseDiag(fixture, 1));
  });

  it('powermode=absent gives power null', () => {
    const t = fixture.replace('powermode=Auto', 'powermode=absent');
    expect(parseDiag(t, 1).state.power).toBeNull();
  });

  it('powermode=Unknown(n) gives mode null', () => {
    const t = fixture.replace('powermode=Auto', 'powermode=Unknown(7)');
    expect(parseDiag(t, 1).state.power).toEqual({ mode: null, available: ['Auto', 'Cool', 'Performance'] });
  });

  it('powermode=error gives mode null and no modes', () => {
    const t = fixture.replace('powermode=Auto', 'powermode=error:boom');
    expect(parseDiag(t, 1).state.power).toEqual({ mode: null, available: [] });
  });

  it('caps=error gives both false', () => {
    const t = fixture.replace('caps=cons:True,rapid:True', 'caps=error:boom');
    expect(parseDiag(t, 1).state.caps).toEqual({ conservation: false, rapid: false });
  });

  it('driver-missing output: driverOk false, charge null', () => {
    const { driverOk, state } = parseDiag(driverMissing, 1);
    expect(driverOk).toBe(false);
    expect(state.charge).toBeNull();
    expect(state.caps).toEqual({ conservation: false, rapid: false });
  });

  it('mode=error with a good driver gives charge null', () => {
    const t = fixture.replace('mode=Conservation', 'mode=error:read failed');
    const { driverOk, state } = parseDiag(t, 1);
    expect(driverOk).toBe(true);
    expect(state.charge).toBeNull();
  });
});
