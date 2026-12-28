// Fails when a shipped file grows past its limit. Raise a limit on purpose, in the commit that needs it.
import { readFileSync } from 'node:fs';
import { brotliCompressSync, constants } from 'node:zlib';

const limits = { 'dist/nanocharts.min.global.js': 7400, 'dist/index.min.js': 7400, 'dist/style.min.css': 700 };

for (const [file, limit] of Object.entries(limits)) {
  const size = brotliCompressSync(readFileSync(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;
  const ok = size <= limit;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${file}: ${size} of ${limit} bytes (brotli)`);
  if (!ok) process.exitCode = 1;
}
