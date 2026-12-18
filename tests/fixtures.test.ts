import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (n: string): string => readFileSync(join(__dirname, 'fixtures', n), 'utf8');

// Guards the captured real output. Parsers in later steps must accept both LF and CRLF:
// `diag` prints with Write-Host (LF on a pipe); the other commands use the output stream (CRLF).
describe('fixtures', () => {
  it('diag has 13 key=value lines including the keys in use', () => {
    const lines = read('diag.txt').split(/\r?\n/).filter(Boolean);
    expect(lines).toHaveLength(13);
    for (const l of lines) expect(l).toMatch(/^[a-z]+=/);
    const keys = lines.map((l) => l.slice(0, l.indexOf('=')));
    expect(keys).toEqual(expect.arrayContaining(['energydrv', 'mode', 'caps', 'powermode', 'powerraw']));
  });

  it('single-line outputs end with CRLF', () => {
    for (const n of ['get.txt', 'caps.txt', 'power-get.txt']) expect(read(n)).toMatch(/[^\r\n]\r\n$/);
  });
});
