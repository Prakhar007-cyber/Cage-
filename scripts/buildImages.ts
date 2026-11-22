/**
 * buildImages.ts — builds the sandbox images (one per language, see src/languages.ts).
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
  ['cage-java:1', 'java/Dockerfile'],
  ['cage-go:1', 'go/Dockerfile'],
  ['cage-csharp:1', 'csharp/Dockerfile'],
  ['cage-rust:1', 'rust/Dockerfile'],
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
