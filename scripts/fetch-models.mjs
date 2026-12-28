import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'config/model-sources.json'), 'utf8'));
const directory = path.join(root, '.scratch/pose-source');
fs.mkdirSync(directory, { recursive: true });
const only = process.argv.slice(2).filter((arg) => !arg.startsWith('--'));
const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');
const deployed=JSON.parse(fs.readFileSync(path.join(root,'config/models.json'),'utf8'));
const pose=path.join(root,'public/models/pose');
const matches=(file,hash)=>fs.existsSync(file)&&sha256(fs.readFileSync(file))===hash;
if (!process.argv.includes('--rebuild') && matches(path.join(pose,'detector.tflite'),'46837eb883e6ec75b52c5f5ff6a9b78bd35e66c13f95e8c3566c582d146cb1d9')
    && Object.entries(deployed.tiers).every(([key,entry])=>
      (only.length&&!only.includes(key)) || matches(path.join(pose,path.basename(entry.path)),entry.sha256))) {
  console.log('Compact pose models are already present and verified.');
  process.exit(0);
}
let failed = false;
for (const [tier, model] of Object.entries(config.tiers)) {
  if (only.length && !only.includes(tier)) continue;
  const target = path.join(directory, path.basename(model.path));
  const verify = () => {
    if (!fs.existsSync(target)) return false;
    const data = fs.readFileSync(target);
    return data.length === model.bytes && sha256(data) === model.sha256;
  };
  if (verify()) { console.log(`✓ ${tier}: already present and verified (${model.bytes} bytes)`); continue; }
  console.log(`↓ ${tier}: downloading ${model.source}`);
  let ok = false;
  for (let attempt = 1; attempt <= 4 && !ok; attempt++) {
    const part = `${target}.part`;
    try {
      const response = await fetch(model.source, { redirect: 'follow', signal: AbortSignal.timeout(15 * 60 * 1000) });
      if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
      let received = 0; let last = Date.now();
      const out = fs.createWriteStream(part);
      for await (const chunk of response.body) {
        received += chunk.length; out.write(chunk);
        if (Date.now() - last > 5000) { console.log(`  ${tier}: ${(received / 1048576).toFixed(1)} / ${(model.bytes / 1048576).toFixed(1)} MB`); last = Date.now(); }
      }
      await new Promise((resolve, reject) => { out.end(resolve); out.on('error', reject); });
      const data = fs.readFileSync(part);
      if (data.length !== model.bytes) throw new Error(`size ${data.length} != expected ${model.bytes}`);
      if (sha256(data) !== model.sha256) throw new Error('SHA-256 mismatch; download may be truncated/corrupt');
      fs.renameSync(part, target); ok = true; console.log(`✓ ${tier}: ${bytes(data.length)} downloaded and SHA-256 verified`);
    } catch (error) {
      console.warn(`  ${tier}: attempt ${attempt} failed — ${error.message}`);
      try { fs.rmSync(`${target}.part`, { force: true }); } catch { /* ignore */ }
      if (attempt < 4) await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  if (!ok) { console.error(`✗ ${tier}: failed. Re-run the script; already verified tiers are skipped.`); failed = true; }
}
const python=process.env.PYTHON||(process.platform==='win32'?'python':'python3');
const run=spawnSync(python,[path.join(root,'scripts/compact-pose.py')],{stdio:'inherit'});
if (run.status!==0) {
  console.error('Rebuilding models requires Python with numpy, flatbuffers and ai-edge-litert. See MODEL.md.');
  process.exit(1);
}
if (failed) process.exit(1);
console.log('Models ready. These weights are gitignored and not part of the source repo.');
function bytes(value) { return `${(value / 1024 / 1024).toFixed(1)} MB`; }
