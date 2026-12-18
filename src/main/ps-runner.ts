import { execFile } from 'node:child_process';
import { join } from 'node:path';
import type { PsCommand, PsResult, PsRunner } from '../core/ps-command';

export const PS_TIMEOUT_MS = 15_000;
const SCRIPT_NAME = 'lenovo-battery.ps1';

export interface ResourceOptions {
  isPackaged: boolean;
  /** process.resourcesPath, used when packaged. */
  resourcesPath: string;
  /** Project root (app.getAppPath()), used in dev. */
  appRoot: string;
}

/** Packaged: extraResources land in process.resourcesPath. Dev: `<appRoot>/resources`. */
export function resolveResource(rel: string, o: ResourceOptions): string {
  return o.isPackaged ? join(o.resourcesPath, rel) : join(o.appRoot, 'resources', rel);
}

export function resolveScriptPath(o: ResourceOptions): string {
  return resolveResource(SCRIPT_NAME, o);
}

/** Full path to the in-box Windows PowerShell 5.1, not whatever is first on PATH. */
export function powershellPath(systemRoot: string = process.env.SystemRoot ?? 'C:\\Windows'): string {
  return join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/** The only place a PsCommand turns into argv (REQ-S003). */
export function toPsArgs(c: PsCommand): string[] {
  switch (c.cmd) {
    case 'set':
    case 'power-set':
      return [c.cmd, c.mode];
    default:
      return [c.cmd];
  }
}

export function createPsRunner(scriptPath: string): PsRunner {
  return (c) =>
    new Promise<PsResult>((resolve) => {
      execFile(
        powershellPath(),
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...toPsArgs(c)],
        { windowsHide: true, timeout: PS_TIMEOUT_MS, encoding: 'utf8', maxBuffer: 1024 * 1024 },
        (err, stdout, stderr) => {
          if (!err) {
            resolve({ code: 0, stdout, stderr, timedOut: false });
            return;
          }
          const e = err as NodeJS.ErrnoException & { killed?: boolean; code?: number | string };
          resolve({
            code: typeof e.code === 'number' ? e.code : -1,
            stdout,
            stderr: stderr || e.message,
            timedOut: e.killed === true,
          });
        },
      );
    });
}
