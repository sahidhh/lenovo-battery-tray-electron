import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { BrowserWindow, Tray } from 'electron';
import type { PsRunner } from '../core/ps-command';
import { API_KEYS } from '../shared/ipc';

export const SMOKE_TIMEOUT_MS = 30_000;
export const EXPECTED_DIAG_LINES = 13;

export interface SmokeArgs { enabled: boolean; out: string | null }

export function parseSmokeArgs(argv: readonly string[]): SmokeArgs {
  const outArg = argv.find((a) => a.startsWith('--smoke-out='));
  return { enabled: argv.includes('--smoke'), out: outArg ? outArg.slice('--smoke-out='.length) : null };
}

export interface SmokeContext {
  win: BrowserWindow;
  tray: Tray | null;
  platform: NodeJS.Platform;
  /** Real runner on Windows, null elsewhere. */
  runner: PsRunner | null;
  /** Absolute paths that must exist in the dev tree or the packaged resources dir. */
  requiredFiles: string[];
  /** The built preload file, read to prove it needs only "electron". */
  preloadFile: string;
}

/** A check returns a short detail string, or throws to fail. */
export interface SmokeCheck { name: string; run: (ctx: SmokeContext) => Promise<string> }

export interface SmokeCheckResult { name: string; ok: boolean; detail: string; ms: number }
export interface SmokeResult {
  ok: boolean;
  platform: string;
  packaged: boolean;
  electron: string;
  durationMs: number;
  checks: SmokeCheckResult[];
}

const inPage = (ctx: SmokeContext, js: string): Promise<unknown> => ctx.win.webContents.executeJavaScript(js, true);

/** Add new checks here. Each is one named, independent proof. */
export const smokeChecks: SmokeCheck[] = [
  {
    name: 'renderer-script-ran',
    async run(ctx) {
      for (let i = 0; i < 50; i++) {
        if ((await inPage(ctx, 'document.body.dataset.ready')) === 'true') return 'renderer script ran under CSP';
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('renderer script did not set the ready flag');
    },
  },
  {
    name: 'preload-bridge',
    async run(ctx) {
      const found = await inPage(ctx, 'typeof window.api === "object" && window.api !== null ? Object.keys(window.api).sort().map((k) => k + ":" + typeof window.api[k]) : null');
      const want = [...API_KEYS].sort().map((k) => `${k}:function`);
      if (JSON.stringify(found) !== JSON.stringify(want)) throw new Error(`window.api is ${JSON.stringify(found)}, expected ${JSON.stringify(want)}`);
      return `window.api has exactly ${want.length} functions`;
    },
  },
  {
    name: 'renderer-isolated',
    async run(ctx) {
      const leaked = await inPage(ctx, 'typeof require !== "undefined" || typeof process !== "undefined"');
      if (leaked) throw new Error('renderer sees Node globals');
      return 'no require/process in renderer';
    },
  },
  {
    name: 'preload-requires-only-electron',
    async run(ctx) {
      const src = readFileSync(ctx.preloadFile, 'utf8');
      const mods = [...new Set([...src.matchAll(/require\((['"])([^'"]+)\1\)/g)].map((m) => m[2]))];
      if (mods.length !== 1 || mods[0] !== 'electron') throw new Error(`preload requires: ${mods.join(', ') || 'nothing'}`);
      return 'requires only "electron"';
    },
  },
  {
    name: 'resources-present',
    async run(ctx) {
      const missing = ctx.requiredFiles.filter((f) => !existsSync(f));
      if (missing.length) throw new Error(`missing: ${missing.join(', ')}`);
      return `${ctx.requiredFiles.length} files`;
    },
  },
  {
    name: 'tray-created',
    async run(ctx) {
      if (!ctx.tray || ctx.tray.isDestroyed()) throw new Error('no tray');
      return 'tray alive';
    },
  },
  {
    name: 'diag-real-script',
    async run(ctx) {
      if (!ctx.runner) return `skipped on ${ctx.platform}`;
      const res = await ctx.runner({ cmd: 'diag' });
      if (res.timedOut || res.code !== 0) throw new Error(`diag exit ${res.code}, timedOut ${res.timedOut}, ${res.stderr.slice(0, 200)}`);
      const lines = res.stdout.split(/\r?\n/).filter((l) => l.length > 0);
      if (lines.length !== EXPECTED_DIAG_LINES) throw new Error(`diag gave ${lines.length} lines, expected ${EXPECTED_DIAG_LINES}`);
      return `${lines.length} lines`;
    },
  },
];

export async function runChecks(ctx: SmokeContext, checks: readonly SmokeCheck[]): Promise<SmokeCheckResult[]> {
  const results: SmokeCheckResult[] = [];
  for (const c of checks) {
    const t0 = Date.now();
    try {
      results.push({ name: c.name, ok: true, detail: await c.run(ctx), ms: Date.now() - t0 });
    } catch (e) {
      results.push({ name: c.name, ok: false, detail: e instanceof Error ? e.message : String(e), ms: Date.now() - t0 });
    }
  }
  return results;
}

export function writeResult(out: string | null, result: SmokeResult): void {
  const json = JSON.stringify(result, null, 2);
  console.log(json);
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, json + '\n');
  }
}

/** Returns the process exit code. 0 = every check passed. */
export async function runSmoke(
  ctx: SmokeContext,
  meta: { packaged: boolean; electron: string; out: string | null },
  checks: readonly SmokeCheck[] = smokeChecks,
): Promise<number> {
  const t0 = Date.now();
  const results = await runChecks(ctx, checks);
  const ok = results.every((r) => r.ok);
  writeResult(meta.out, {
    ok, platform: ctx.platform, packaged: meta.packaged, electron: meta.electron,
    durationMs: Date.now() - t0, checks: results,
  });
  return ok ? 0 : 1;
}
