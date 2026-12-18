import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:child_process', () => ({ execFile: vi.fn() }));

import { execFile } from 'node:child_process';
import {
  PS_TIMEOUT_MS,
  createPsRunner,
  powershellPath,
  resolveScriptPath,
  toPsArgs,
} from './ps-runner';

type Cb = (err: Error | null, stdout: string, stderr: string) => void;
const exec = vi.mocked(execFile) as unknown as ReturnType<typeof vi.fn>;

function reply(err: Error | null, stdout = '', stderr = ''): void {
  exec.mockImplementation((_f: string, _a: string[], _o: object, cb: Cb) => {
    cb(err, stdout, stderr);
  });
}

// Braces matter: a returned function would run as a teardown hook.
beforeEach(() => {
  exec.mockReset();
});

describe('toPsArgs', () => {
  it('maps every PsCommand shape to argv', () => {
    expect(toPsArgs({ cmd: 'diag' })).toEqual(['diag']);
    expect(toPsArgs({ cmd: 'toggle-rapid' })).toEqual(['toggle-rapid']);
    expect(toPsArgs({ cmd: 'set', mode: 'Conservation' })).toEqual(['set', 'Conservation']);
    expect(toPsArgs({ cmd: 'power-set', mode: 'Cool' })).toEqual(['power-set', 'Cool']);
  });
});

describe('createPsRunner', () => {
  it('runs the in-box powershell with a fixed argv array and hidden window', async () => {
    reply(null, 'Normal\r\n');
    const res = await createPsRunner('C:\\x\\lenovo-battery.ps1')({ cmd: 'set', mode: 'Normal' });
    expect(res).toEqual({ code: 0, stdout: 'Normal\r\n', stderr: '', timedOut: false });
    const [file, args, opts] = exec.mock.calls[0] as [string, string[], Record<string, unknown>];
    expect(file).toBe(powershellPath());
    expect(file.toLowerCase()).toMatch(/system32.windowspowershell.v1\.0.powershell\.exe$/);
    expect(args).toEqual([
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'C:\\x\\lenovo-battery.ps1', 'set', 'Normal',
    ]);
    expect(opts.windowsHide).toBe(true);
    expect(opts.timeout).toBe(PS_TIMEOUT_MS);
    expect(PS_TIMEOUT_MS).toBe(15_000);
  });

  it('returns a nonzero exit as a result instead of throwing', async () => {
    reply(Object.assign(new Error('failed'), { code: 2 }), 'cannot open \\\\.\\EnergyDrv (Win32 error 2)\r\n');
    const res = await createPsRunner('s.ps1')({ cmd: 'diag' });
    expect(res.code).toBe(2);
    expect(res.stdout).toContain('EnergyDrv');
    expect(res.timedOut).toBe(false);
  });

  it('flags a timeout kill', async () => {
    reply(Object.assign(new Error('timed out'), { killed: true, code: null }));
    const res = await createPsRunner('s.ps1')({ cmd: 'diag' });
    expect(res.timedOut).toBe(true);
    expect(res.code).toBe(-1);
  });

  it('reports a spawn failure as code -1 with the message', async () => {
    reply(Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }));
    const res = await createPsRunner('s.ps1')({ cmd: 'diag' });
    expect(res).toMatchObject({ code: -1, stderr: 'spawn ENOENT', timedOut: false });
  });
});

describe('resolveScriptPath', () => {
  it('uses process.resourcesPath when packaged and ./resources in dev', () => {
    const base = { resourcesPath: 'R', appRoot: 'A' };
    expect(resolveScriptPath({ ...base, isPackaged: true }).replaceAll('\\', '/')).toBe('R/lenovo-battery.ps1');
    expect(resolveScriptPath({ ...base, isPackaged: false }).replaceAll('\\', '/')).toBe('A/resources/lenovo-battery.ps1');
  });
});
