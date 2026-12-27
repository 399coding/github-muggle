import fs from 'node:fs';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const root = process.cwd();
const distDir = path.resolve(root, 'dist');

fs.rmSync(distDir, { recursive: true, force: true });

const sharedResolve = { preserveSymlinks: true };

console.log('1/3 Building Popup & Explore Hub pages...');
await build({
  root,
  base: './',
  resolve: sharedResolve,
  plugins: [react()],
  publicDir: path.resolve(root, 'public'),
  build: {
    outDir: distDir,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        popup: path.resolve(root, 'popup.html'),
        hub: path.resolve(root, 'hub.html'),
      },
    },
  },
});

console.log('2/3 Building Manifest V3 Background Service Worker...');
await build({
  root,
  resolve: sharedResolve,
  publicDir: false,
  build: {
    outDir: distDir,
    emptyOutDir: false,
    lib: {
      entry: path.resolve(root, 'src/background/index.ts'),
      name: 'GitHubMuggleBackground',
      formats: ['es'],
      fileName: () => 'background.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

console.log('3/3 Building Self-Contained Content Script (IIFE + Shadow DOM CSS)...');
await build({
  root,
  resolve: sharedResolve,
  publicDir: false,
  plugins: [react()],
  define: {
    'process.env.NODE_ENV': JSON.stringify('production'),
  },
  build: {
    outDir: distDir,
    emptyOutDir: false,
    cssCodeSplit: false,
    lib: {
      entry: path.resolve(root, 'src/content/index.tsx'),
      name: 'GitHubMuggleContent',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
      },
    },
  },
});

console.log('✅ Build complete! Load unpacked folder:', distDir);
