import { readFileSync } from 'node:fs';
import { createDemoMedia } from './demo-media.mjs';

// Local opt-in only. The private manifest is ignored by git and denied by
// Vite. Never discover files by scanning the desktop or allow paths in URLs.
function load() {
  try {
    const { root, files } = JSON.parse(readFileSync('.scratch/.env.local-video', 'utf8'));
    return createDemoMedia(root, files);
  } catch {
    return createDemoMedia('.', {});
  }
}
export const localDemo = load();
