# GitHub Muggle 0.2.0

[简体中文](README.zh-CN.md)

GitHub Muggle is a Chrome extension that helps people who do not code explore and use GitHub more easily, so more people can enjoy the open-source world.

## Main features

- Simplifies project reading and makes GitHub project content easier to browse.
- Search, translation, and smart download filtering help you find and understand what you need.
- Save projects of interest for later.

## Screenshots

![Discover projects](01-discover-1280x800.png)

![Alternative projects](02-alternatives-1280x800.png)

## Chrome Web Store

Under review; link to be added.

## About the project

Issues, suggestions, and contributions are welcome.

I started this project because, as AI develops, more people like me without technical backgrounds are entering the coding community. I hope to use a more "Muggle-friendly" approach so more people can use GitHub and enjoy the open-source world.

I have no technical background, and AI has helped me with all the iterations of this project. If you would like to help people like us explore GitHub, please join me in making this project better!

(Though it is only a small browser extension.)

## Build and test

This directory is a development version modified from a copy of the 0.1.0 project; the original was not overwritten. It uses Node.js and npm. This build used Node 24.16.0.

Run the following commands in this directory. The first dependency installation requires access to the npm registry.

```sh
npm ci
npm run typecheck
npm run build
npm test
```

The build outputs to dist. Tests use the actual Service Worker, manifest, static files, and the same TypeScript core logic in dist. Keep dist in sync with the source before testing. Load dist in Chrome; when submitting, zip only the files inside dist.

## Key entry points

- src/core/downloader.ts and osDetect.ts match devices to files; downloadMirror.ts validates proxy links.
- src/core/services.ts and src/background handle external requests, origin validation, and authorization. src/core/storage.ts handles local storage and defaults during upgrades.
- src/content provides the GitHub page view, src/popup is the extension popup, and src/hub is the discovery hub.
- src/i18n/locales contains UI languages; public/_locales contains store listing languages. When upgrading the version, update the manifest, package.json, lockfile, and UI version together.
- public/THIRD_PARTY_NOTICES.txt lists all frontend licenses. Keep it in sync when upgrading dependencies.
