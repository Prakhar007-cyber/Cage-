/**
 * buildImages.ts — builds the three sandbox images (cage-cpp, cage-python, cage-node).
 *
 * The build context is images/ so every image gets the same supervisor.py. Run: npm run images
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { ROOT_DIR } from '../src/config';

const images: Array<[tag: string, dockerfile: string]> = [
  ['cage-python:1', 'python/Dockerfile'],
  ['cage-cpp:1', 'cpp/Dockerfile'],
  ['cage-node:1', 'node/Dockerfile'],
];

const ctx = path.join(ROOT_DIR, 'images');
for (const [tag, file] of images) {
  console.log(`building ${tag} ...`);
  const r = spawnSync('docker', ['build', '-q', '-t', tag, '-f', path.join(ctx, file), ctx], {
    stdio: 'inherit',
  });
  if (r.status !== 0) {
    console.error(`failed to build ${tag}`);
    process.exit(1);
  }
}
console.log('all images built');
