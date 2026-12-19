import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, createConfigStore, validateConfig } from '../../src/core/config';

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'lbte-cfg-'));
  file = join(dir, 'config.json');
});
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

describe('defaults', () => {
  it('match the spec', () => {
    expect(DEFAULT_CONFIG).toEqual({
      hotkeys: { 'toggle-conservation': 'Control+Alt+6', 'toggle-rapid': 'Control+Alt+7', 'power-step': 'Control+Alt+8' },
      pollSeconds: 0,
    });
  });
});

describe('validateConfig', () => {
  it('drops unknown keys and merges partial input', () => {
    const c = validateConfig({ extra: 1, hotkeys: { 'power-step': 'Alt+9', nope: 'x' } });
    expect(c).toEqual({ hotkeys: { ...DEFAULT_CONFIG.hotkeys, 'power-step': 'Alt+9' }, pollSeconds: 0 });
  });
  it('accepts 0 and 10..3600 for pollSeconds, else 0', () => {
    for (const [v, want] of [[0, 0], [10, 10], [3600, 3600], [9, 0], [3601, 0], [-5, 0], [12.5, 0], ['30', 0], [null, 0]] as const) {
      expect(validateConfig({ pollSeconds: v }).pollSeconds).toBe(want);
    }
  });
  it('lets an empty string turn an action off', () => {
    expect(validateConfig({ hotkeys: { 'toggle-rapid': '' } }).hotkeys['toggle-rapid']).toBe('');
  });
  it('replaces a bad accelerator with its default', () => {
    expect(validateConfig({ hotkeys: { 'toggle-rapid': 'Cmd+7' } }).hotkeys['toggle-rapid']).toBe('Control+Alt+7');
  });
  it('refuses a duplicate', () => {
    const h = validateConfig({ hotkeys: { 'toggle-rapid': 'Ctrl+Alt+6' } }).hotkeys;
    expect(h['toggle-conservation']).toBe('Control+Alt+6');
    expect(h['toggle-rapid']).toBe('Control+Alt+7');
  });
  it('leaves no duplicate when a default collides with another entry', () => {
    const h = validateConfig({ hotkeys: { 'toggle-conservation': 'bad', 'toggle-rapid': 'Control+Alt+6' } }).hotkeys;
    expect(h).toEqual(DEFAULT_CONFIG.hotkeys);
  });
  it('survives non-object input', () => {
    for (const v of [null, undefined, 5, 'x', [], { hotkeys: 3 }]) expect(validateConfig(v)).toEqual(DEFAULT_CONFIG);
  });
});

describe('config store', () => {
  it('gives defaults for a missing file and writes nothing', () => {
    const r = createConfigStore(file).load();
    expect(r).toEqual({ config: DEFAULT_CONFIG, warning: null });
    expect(readdirSync(dir)).toEqual([]);
  });
  it('merges a partial file over defaults', () => {
    writeFileSync(file, JSON.stringify({ pollSeconds: 30, junk: true }));
    const r = createConfigStore(file).load();
    expect(r.config).toEqual({ ...DEFAULT_CONFIG, pollSeconds: 30 });
    expect(r.warning).toBeNull();
  });
  it('reads a file with a byte order mark', () => {
    writeFileSync(file, '\uFEFF' + JSON.stringify({ pollSeconds: 30 }));
    expect(createConfigStore(file).load()).toEqual({ config: { ...DEFAULT_CONFIG, pollSeconds: 30 }, warning: null });
  });
  it.each(['{not json', '[1,2]', ''])('keeps bad file %j byte-identical and warns once', (text) => {
    writeFileSync(file, text);
    const r = createConfigStore(file).load();
    expect(r.config).toEqual(DEFAULT_CONFIG);
    expect(r.warning).toBeTruthy();
    expect(readFileSync(file, 'utf8')).toBe(text);
  });
  it('save replaces a bad file, leaves no temp file, and round-trips', () => {
    writeFileSync(file, '{bad');
    const store = createConfigStore(file);
    const cfg = { ...DEFAULT_CONFIG, pollSeconds: 60 };
    store.save(cfg);
    expect(readdirSync(dir)).toEqual(['config.json']);
    expect(store.load()).toEqual({ config: cfg, warning: null });
  });
  it('save creates a missing folder', () => {
    const nested = join(dir, 'a', 'config.json');
    createConfigStore(nested).save(DEFAULT_CONFIG);
    expect(existsSync(nested)).toBe(true);
  });
});
