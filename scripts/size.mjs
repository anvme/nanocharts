// Fails when a shipped file grows past its limit, or is suspiciously small. Raise a limit on purpose, in the commit that needs it.
import { readFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';

const limits = {
  'dist/nanocharts.min.global.js': 14200, 'dist/index.min.js': 14200, 'dist/style.min.css': 720,
  'dist/nanocharts.bootstrap5.min.js': 15000, 'dist/nanocharts.bootstrap6.min.js': 15000, 'dist/nanocharts.tailwind.min.js': 15200,
};

for (const [file, limit] of Object.entries(limits)) {
  const size = brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  const ok = size <= limit && size > limit / 2; // an empty file is not a good one
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${file}: ${size} of ${limit} bytes (brotli)`);
  if (!ok) process.exitCode = 1;
}
