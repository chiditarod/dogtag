import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';

/** Types Rails' static file server (ActionDispatch::Static) serves precompressed. */
const COMPRESSIBLE = /\.(js|mjs|css|html|svg|txt)$/;
/** Smaller files are not worth a second request header's worth of savings. */
const MIN_BYTES = 1024;

/**
 * Writes a `.br` and a `.gz` beside every compressible file in `dir` (recursively), keeping only the
 * ones smaller than the original. Rails serves them by itself to browsers that accept the encoding
 * (ActionDispatch::Static checks for `<file>.br` then `<file>.gz`), so the 850 KB bundle goes out
 * at a fraction of its size with no app config change. Returns the files it wrote, relative to `dir`.
 */
export function precompressDir(dir: string): string[] {
  const written: string[] = [];
  const walk = (current: string) => {
    for (const name of readdirSync(current)) {
      const file = path.join(current, name);
      if (statSync(file).isDirectory()) {
        walk(file);
        continue;
      }
      if (!COMPRESSIBLE.test(name)) continue;
      const source = readFileSync(file);
      if (source.length < MIN_BYTES) continue;
      const variants: [string, Buffer][] = [
        ['.br', brotliCompressSync(source, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } })],
        ['.gz', gzipSync(source, { level: 9 })],
      ];
      for (const [ext, compressed] of variants) {
        if (compressed.length >= source.length) continue;
        writeFileSync(file + ext, compressed);
        written.push(path.relative(dir, file + ext));
      }
    }
  };
  walk(dir);
  return written;
}

/** Vite build plugin: precompresses the finished output directory. */
export function precompress(): Plugin {
  let outDir = '';
  return {
    name: 'dogtag-precompress',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      precompressDir(outDir);
    },
  };
}
