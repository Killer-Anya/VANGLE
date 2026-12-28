import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'node_modules/@litertjs/core/wasm');
const target = path.join(root, 'public/models/litert');
fs.mkdirSync(target, { recursive: true });
const files = ['litert_wasm_internal', 'litert_wasm_compat_internal'].flatMap(stem=>[stem+'.js',stem+'.wasm']);
for (const file of files) {
  if (!fs.existsSync(path.join(source, file))) { console.error(`Missing ${file}. Run npm install first.`); process.exit(1); }
  fs.copyFileSync(path.join(source, file), path.join(target, file));
  console.log(`copied ${file} (${(fs.statSync(path.join(target, file)).size / 1024 / 1024).toFixed(1)} MB)`);
}
