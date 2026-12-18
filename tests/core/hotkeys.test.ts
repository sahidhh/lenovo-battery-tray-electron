import { describe, expect, it } from 'vitest';
import { checkAccelerator, shouldRegisterHotkeys, validateHotkeys } from '../../src/core/hotkeys';

const ok = (a: string) => {
  const r = checkAccelerator(a);
  return r.ok ? r.normalized : null;
};

describe('checkAccelerator', () => {
  it('accepts the defaults', () => {
    expect(ok('Control+Alt+6')).toBe('Control+Alt+6');
    expect(ok('Control+Alt+8')).toBe('Control+Alt+8');
  });
  it('reads Ctrl as Control and keeps Shift optional', () => {
    expect(ok('Ctrl+Shift+F5')).toBe('Control+Shift+F5');
    expect(ok('Super+x')).toBe('Super+X');
  });
  it('needs one of Control, Alt, Super and one key', () => {
    expect(ok('Shift+6')).toBeNull();
    expect(ok('6')).toBeNull();
    expect(ok('Control+Alt')).toBeNull();
    expect(ok('Control+A+B')).toBeNull();
    expect(ok('Control+')).toBeNull();
    expect(ok('Control+Alt+Bogus')).toBeNull();
  });
  it('refuses other aliases', () => {
    for (const a of ['Cmd+6', 'Command+6', 'CmdOrCtrl+6', 'Option+6', 'Meta+6', 'AltGr+6', 'Win+6']) {
      expect(ok(a), a).toBeNull();
    }
  });
});

describe('validateHotkeys', () => {
  const base = { 'toggle-conservation': 'Control+Alt+6', 'toggle-rapid': 'Control+Alt+7', 'power-step': 'Control+Alt+8' };
  it('passes valid maps and treats empty as off', () => {
    expect(validateHotkeys(base)).toEqual({});
    expect(validateHotkeys({ ...base, 'power-step': '', 'toggle-rapid': '' })).toEqual({});
  });
  it('refuses a duplicate, including via aliases', () => {
    const errs = validateHotkeys({ ...base, 'toggle-rapid': 'Ctrl+Alt+6' });
    expect(Object.keys(errs)).toEqual(['toggle-rapid']);
  });
  it('refuses a bad accelerator', () => {
    expect(Object.keys(validateHotkeys({ ...base, 'power-step': 'Cmd+8' }))).toEqual(['power-step']);
  });
});

describe('shouldRegisterHotkeys', () => {
  it('is true only on Windows without --smoke', () => {
    expect(shouldRegisterHotkeys(['app'], 'win32')).toBe(true);
    expect(shouldRegisterHotkeys(['app', '--smoke'], 'win32')).toBe(false);
    expect(shouldRegisterHotkeys(['app'], 'darwin')).toBe(false);
    expect(shouldRegisterHotkeys(['app'], 'linux')).toBe(false);
  });
});
