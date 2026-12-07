import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist', { recursive: true });
await build({ entryPoints: ['src/app.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', outfile: 'dist/app.js' });
await cp('public/index.html', 'dist/index.html');
await cp('public/styles.css', 'dist/styles.css');
console.log('Built dist/');
