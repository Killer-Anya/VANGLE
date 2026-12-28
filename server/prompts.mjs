import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.mjs';
import { ApiError } from './errors.mjs';

let cache = null;
function load() {
  if (cache) return cache;
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  cache = {
    system: read('prompts/system/volleyball-coach.zh-CN.txt').trim(),
    template: read('prompts/analysis/user-template.txt').trim(),
    schemaText: read('prompts/schemas/analysis.schema.json').trim(),
    schema: JSON.parse(read('prompts/schemas/analysis.schema.json')),
  };
  return cache;
}

export function getPromptAssets() { return load(); }

export function buildPrompts(input, maxInputBytes) {
  const { system, template, schemaText } = load();
  const inputJson = JSON.stringify(input, null, 2).replaceAll('<', '\\u003c');
  const schemaSafe = schemaText.replaceAll('<', '\\u003c');
  const user = template.replace('{{INPUT_JSON}}', inputJson).replace('{{SCHEMA_JSON}}', schemaSafe);
  const bytes = Buffer.byteLength(system + '\n' + user, 'utf8');
  if (bytes > maxInputBytes) {
    throw new ApiError(413, 'INPUT_TOO_LARGE', `分析输入为 ${bytes} 字节，超过配置上限 ${maxInputBytes} 字节；请缩短问题或备注。`);
  }
  return { system, user, bytes };
}
