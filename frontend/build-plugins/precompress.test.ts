import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { precompressDir } from './precompress';

describe('precompressDir', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'precompress-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const write = (name: string, contents: string | Buffer) => {
    const file = path.join(dir, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, contents);
    return file;
  };

  it('writes .br and .gz copies that decompress to the original, in subfolders too', () => {
    const js = 'export const answer = 42;\n'.repeat(200);
    const file = write('assets/index-abc123.js', js);
    write('index.html', `<!doctype html>${'<p>hello</p>'.repeat(200)}`);

    const written = precompressDir(dir).sort();

    expect(written).toEqual(
      ['assets/index-abc123.js.br', 'assets/index-abc123.js.gz', 'index.html.br', 'index.html.gz'].map((f) =>
        path.normalize(f),
      ),
    );
    expect(brotliDecompressSync(readFileSync(`${file}.br`)).toString()).toBe(js);
    expect(gunzipSync(readFileSync(`${file}.gz`)).toString()).toBe(js);
  });

  it('skips small files, types Rails would not serve compressed, and copies that would not be smaller', () => {
    write('assets/tiny.css', 'a{color:red}');
    write('logo.png', Buffer.alloc(4096, 1));
    // Random bytes do not compress: both copies would be larger.
    write('assets/noise.js', randomBytes(4096));

    expect(precompressDir(dir)).toEqual([]);
    expect(existsSync(path.join(dir, 'assets/tiny.css.gz'))).toBe(false);
    expect(existsSync(path.join(dir, 'logo.png.gz'))).toBe(false);
  });
});
