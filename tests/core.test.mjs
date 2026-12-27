import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { build } from 'vite';

const root = process.cwd();
const distDir = path.join(root, 'dist');
const tmpTestBundle = path.join(root, 'tests', '.core-bundle.mjs');

// Bundle the real TypeScript core modules via Vite once so Node tests execute the exact production logic
await build({
  root,
  logLevel: 'silent',
  resolve: { preserveSymlinks: true },
  publicDir: false,
  build: {
    outDir: path.join(root, 'tests'),
    emptyOutDir: false,
    lib: {
      entry: path.join(root, 'tests', 'core-entry.ts'),
      formats: ['es'],
      fileName: () => '.core-bundle.mjs',
    },
    rollupOptions: {
      output: { inlineDynamicImports: true },
    },
  },
});

const core = await import(`file:///${tmpTestBundle.replace(/\\/g, '/')}`);

test('Manifest V3 and all dist assets exist and are valid', () => {
  const manifestPath = path.join(distDir, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'dist/manifest.json missing');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.ok(fs.existsSync(path.join(distDir, manifest.background.service_worker)), 'background.js missing');
  assert.ok(fs.existsSync(path.join(distDir, manifest.content_scripts[0].js[0])), 'content.js missing');
  assert.ok(fs.existsSync(path.join(distDir, manifest.action.default_popup)), 'popup.html missing');
  assert.ok(fs.existsSync(path.join(distDir, 'hub.html')), 'hub.html missing');

  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(distDir, String(iconPath))), `Icon missing: ${iconPath}`);
  }

  for (const loc of ['en', 'zh_CN', 'zh_TW', 'ja', 'ko', 'es']) {
    const locFile = path.join(distDir, '_locales', loc, 'messages.json');
    assert.ok(fs.existsSync(locFile), `Locale missing: ${loc}`);
    const parsed = JSON.parse(fs.readFileSync(locFile, 'utf8'));
    assert.ok(parsed.extName?.message, `${loc} missing extName`);
    assert.ok(parsed.extDescription?.message, `${loc} missing extDescription`);
    assert.ok(
      parsed.extName.message.length <= 45,
      `${loc} extName exceeds 45-char CWS limit (${parsed.extName.message.length}): ${parsed.extName.message}`
    );
    assert.ok(
      parsed.extDescription.message.length <= 132,
      `${loc} extDescription exceeds 132-char CWS limit (${parsed.extDescription.message.length}): ${parsed.extDescription.message}`
    );
  }

  // Ensure Shadow DOM CSS was inlined into content.js
  const contentJs = fs.readFileSync(path.join(distDir, 'content.js'), 'utf8');
  assert.ok(contentJs.includes('muggle-scroll'), 'Shadow DOM CSS not inlined in content.js');
});

test('All 6 UI locales have 100% matching translation keys', () => {
  const enDict = core.getDict('en');
  const enKeys = Object.keys(enDict).sort();
  for (const meta of core.LOCALE_LIST) {
    const d = core.getDict(meta.code);
    assert.deepEqual(Object.keys(d).sort(), enKeys, `Key mismatch in locale ${meta.code}`);
    assert.deepEqual(
      Object.keys(d.glossary).sort(),
      Object.keys(enDict.glossary).sort(),
      `Glossary mismatch in locale ${meta.code}`
    );
  }
});

test('Smart Downloader picks exact Windows x64 installer and filters checksums', () => {
  const release = {
    tagName: 'v1.16.0',
    name: 'v1.16.0',
    publishedAt: new Date().toISOString(),
    htmlUrl: 'https://github.com/localsend/localsend/releases/tag/v1.16.0',
    body: '',
    assets: [
      { name: 'SHA256SUMS.txt', downloadUrl: 'https://example.com/sha', size: 512, downloadCount: 200 },
      { name: 'LocalSend-1.16.0-macos-arm64.dmg', downloadUrl: 'https://example.com/mac-arm', size: 22_000_000, downloadCount: 15000 },
      { name: 'LocalSend-1.16.0-windows-arm64.exe', downloadUrl: 'https://example.com/win-arm', size: 18_000_000, downloadCount: 1200 },
      { name: 'LocalSend-1.16.0-windows-x86_64-portable.zip', downloadUrl: 'https://example.com/win-zip', size: 20_000_000, downloadCount: 8000 },
      { name: 'LocalSend-1.16.0-windows-x86_64-setup.exe', downloadUrl: 'https://example.com/win-exe', size: 19_000_000, downloadCount: 45000 },
      { name: 'LocalSend-1.16.0-linux-x86_64.AppImage', downloadUrl: 'https://example.com/linux', size: 25_000_000, downloadCount: 6000 },
      { name: 'LocalSend-1.16.0-android-arm64.apk', downloadUrl: 'https://example.com/apk', size: 14_000_000, downloadCount: 22000 },
    ],
  };

  const winPlan = core.buildDownloadPlan(release, { os: 'windows', arch: 'x64' }, '', release.htmlUrl);
  assert.equal(winPlan.recommended?.name, 'LocalSend-1.16.0-windows-x86_64-setup.exe');
  assert.equal(winPlan.recommended?.kind, 'installer');
  assert.ok(
    winPlan.sameOsAlternatives.some((a) => a.name.includes('portable.zip')),
    'Portable zip should appear in Windows alternatives'
  );
  assert.equal(winPlan.otherPlatforms.macos.length, 1);
  assert.equal(winPlan.otherPlatforms.android.length, 1);

  const macPlan = core.buildDownloadPlan(release, { os: 'macos', arch: 'arm64' }, '', release.htmlUrl);
  assert.equal(macPlan.recommended?.name, 'LocalSend-1.16.0-macos-arm64.dmg');

  const androidPlan = core.buildDownloadPlan(release, { os: 'android', arch: 'arm64' }, '', release.htmlUrl);
  assert.equal(androidPlan.recommended?.name, 'LocalSend-1.16.0-android-arm64.apk');
});

test('Classifier accurately categorizes all 5 beginner difficulty tiers', () => {
  const baseRepo = {
    owner: 'demo',
    repo: 'app',
    fullName: 'demo/app',
    url: 'https://github.com/demo/app',
    avatarUrl: '',
    description: '',
    homepage: '',
    stars: 12000,
    forks: 500,
    language: 'TypeScript',
    license: 'MIT',
    topics: [],
    isArchived: false,
    lastUpdated: new Date().toISOString(),
    hasReleasesLink: false,
    latestReleaseTag: '',
    latestReleaseUrl: '',
    readmeText: '',
    readmeSections: [],
    galleryImages: [],
    fileNames: [],
    detectedLanguage: 'en',
  };

  // 1. Ready App
  const readyRes = core.classifyRepo(baseRepo, {
    tagName: 'v1.0',
    name: 'v1.0',
    publishedAt: '',
    htmlUrl: '',
    body: '',
    assets: [{ name: 'App-Setup.exe', downloadUrl: '', size: 1000, downloadCount: 100 }],
  });
  assert.equal(readyRes.tier, 'ready_app');
  assert.equal(readyRes.licenseFriendly, 'free_commercial');
  assert.equal(readyRes.health, 'active');

  // 2. Guide List
  const guideRes = core.classifyRepo(
    { ...baseRepo, repo: 'awesome-resources', description: 'A curated list of free tools', language: '', topics: ['awesome'] },
    null
  );
  assert.equal(guideRes.tier, 'guide_list');

  // 3. Web App
  const webRes = core.classifyRepo(
    { ...baseRepo, repo: 'excalidraw', description: 'Online hand-drawn whiteboard web app', homepage: 'https://excalidraw.com', topics: ['web-app'] },
    null
  );
  assert.equal(webRes.tier, 'web_app');

  // 4. Developer Library
  const libRes = core.classifyRepo(
    { ...baseRepo, repo: 'fast-json-sdk', description: 'Fast TypeScript library and npm package for parsing JSON', homepage: 'https://www.npmjs.com/package/fast-json', topics: ['library', 'sdk'] },
    null
  );
  assert.equal(libRes.tier, 'dev_library');

  // 5. Needs Setup
  const setupRes = core.classifyRepo(
    { ...baseRepo, repo: 'local-ai-bot', description: 'Self-hosted AI desktop assistant', fileNames: ['Dockerfile', 'requirements.txt'], readmeText: 'Run docker compose up to start' },
    null
  );
  assert.equal(setupRes.tier, 'needs_setup');
});

test('GitHub URL page kind detector and multilingual search query builder work accurately', () => {
  assert.deepEqual(core.detectGitHubPageKind('https://github.com/localsend/localsend'), {
    kind: 'repo',
    owner: 'localsend',
    repo: 'localsend',
  });
  assert.equal(core.detectGitHubPageKind('https://github.com/trending').kind, 'trending');
  assert.equal(core.detectGitHubPageKind('https://github.com/search?q=pdf').kind, 'search');
  assert.equal(core.detectGitHubPageKind('https://github.com/').kind, 'home');
  assert.equal(core.detectGitHubPageKind('https://github.com/settings/profile').kind, 'other');

  const qZh = core.buildQuickRuleSearchQuery('免费录屏软件', true);
  assert.ok(qZh.includes('screen recorder'), `Expected screen recorder in: ${qZh}`);
  assert.ok(qZh.includes('stars:>100'), `Expected stars qualifier in: ${qZh}`);
});

test('Curated catalog has >= 30 unique apps across all 6 categories and all 6 locales', () => {
  assert.ok(core.CURATED_APPS.length >= 30, `Expected >= 30 curated apps, got ${core.CURATED_APPS.length}`);

  const seenNames = new Set();
  const categories = new Set();
  const localeCodes = core.LOCALE_LIST.map((l) => l.code);

  for (const app of core.CURATED_APPS) {
    const key = app.fullName.toLowerCase();
    assert.ok(!seenNames.has(key), `Duplicate curated app: ${app.fullName}`);
    seenNames.add(key);
    assert.ok(app.owner && app.repo && app.fullName === `${app.owner}/${app.repo}`, `Invalid fullName: ${app.fullName}`);
    categories.add(app.category);
    for (const code of localeCodes) {
      assert.ok(app.titles[code]?.trim(), `Missing title for ${app.fullName} in ${code}`);
      assert.ok(app.summaries[code]?.trim(), `Missing summary for ${app.fullName} in ${code}`);
    }
  }

  for (const expectedCat of ['productivity', 'ai', 'media', 'privacy', 'games', 'guides']) {
    assert.ok(categories.has(expectedCat), `Missing category: ${expectedCat}`);
  }

  assert.ok(core.ALTERNATIVE_SHORTCUTS.length >= 4, 'Expected at least 4 alternative shortcuts');
  for (const alt of core.ALTERNATIVE_SHORTCUTS) {
    assert.ok(alt.query?.trim(), 'Alternative shortcut missing query');
    for (const code of localeCodes) {
      assert.ok(alt.label[code]?.trim(), `Missing alt label for ${alt.query} in ${code}`);
    }
  }
});

test('Fresh rising query builder and surprise themes are valid', () => {
  const q = core.buildFreshRisingQuery(30);
  assert.match(q, /^created:>\d{4}-\d{2}-\d{2} stars:>120$/);

  const dateStr = q.match(/created:>(\d{4}-\d{2}-\d{2})/)?.[1];
  assert.ok(dateStr, 'Date should be present in fresh query');
  const diffDays = (Date.now() - Date.parse(dateStr)) / (1000 * 60 * 60 * 24);
  assert.ok(diffDays >= 28 && diffDays <= 32, `Expected ~30 days ago, got ${diffDays}`);

  assert.ok(core.SURPRISE_THEMES.length >= 8, `Expected >= 8 surprise themes, got ${core.SURPRISE_THEMES.length}`);
  const uniqueThemes = new Set(core.SURPRISE_THEMES);
  assert.equal(uniqueThemes.size, core.SURPRISE_THEMES.length, 'Surprise themes should be distinct');
});

test('Download mirror rewrites only GitHub URLs and normalizes prefixes', () => {
  const relUrl = 'https://github.com/localsend/localsend/releases/download/v1.16.0/LocalSend-1.16.0-windows-x86_64.exe';
  assert.equal(core.applyDownloadMirror(relUrl, 'direct'), relUrl);
  assert.equal(core.applyDownloadMirror(relUrl, 'ghfast'), `https://ghfast.top/${relUrl}`);
  assert.equal(core.applyDownloadMirror(relUrl, 'ghproxy_com'), `https://gh-proxy.com/${relUrl}`);
  assert.equal(
    core.applyDownloadMirror(relUrl, 'custom', 'https://my-mirror.example.com'),
    `https://my-mirror.example.com/${relUrl}`
  );
  assert.equal(
    core.applyDownloadMirror(relUrl, 'custom', 'https://my-mirror.example.com///'),
    `https://my-mirror.example.com/${relUrl}`
  );
  assert.equal(core.applyDownloadMirror('https://example.com/file.exe', 'ghfast'), 'https://example.com/file.exe');
  assert.ok(core.DOWNLOAD_MIRRORS.length >= 4);
});

test('All category and surprise GitHub queries avoid invalid parentheses and OR topic syntax', () => {
  const expectedCats = ['all', 'productivity', 'ai', 'media', 'privacy', 'games', 'guides'];
  for (const cat of expectedCats) {
    const list = core.CATEGORY_LIVE_QUERIES[cat];
    assert.ok(Array.isArray(list) && list.length >= 4, `Category ${cat} should have >= 4 rotated queries`);
    for (const q of list) {
      assert.ok(!/[()]/.test(q), `Invalid parentheses in CATEGORY_LIVE_QUERIES.${cat}: ${q}`);
      assert.ok(!/\bOR\s+topic:/i.test(q), `Invalid OR topic: in CATEGORY_LIVE_QUERIES.${cat}: ${q}`);
    }
  }
  for (const q of core.SURPRISE_THEMES) {
    assert.ok(!/[()]/.test(q), `Invalid parentheses in SURPRISE_THEMES: ${q}`);
    assert.ok(!/\bOR\s+topic:/i.test(q), `Invalid OR topic: in SURPRISE_THEMES: ${q}`);
  }
});

// Cleanup temporary test bundle on exit
process.on('exit', () => {
  try {
    fs.rmSync(tmpTestBundle, { force: true });
  } catch {
    // ignore
  }
});
const env = {os:'windows',arch:'x64'};
const plan = (names,device=env,props={}) => core.buildDownloadPlan({
  ...props, assets:names.map(name=>({name,size:1200,downloadCount:100000,downloadUrl:'https://github.com/a/b/releases/download/v1/'+name}))
},device,'','');

test('Never promote incompatible files even when no other choice exists',()=>{
  for (const name of ['App-ARM64-setup.exe','App-win32.exe','App-ia32.msi','App-linux-x64.zip','App-win-armv7.zip','App-AMD64.dmg','App-x64.zip','App-linux.exe.sha256','app-windows-x64.tar.gz.asc'])
    assert.equal(plan([name]).recommended,null,name);
});
test('Unknown CPUs and OS do not imply x64 or Apple Silicon',()=>{
  assert.equal(plan(['App-x64.exe'],{os:'windows',arch:'unknown'}).recommended,null);
  assert.equal(plan(['Tool.exe'],{os:'unknown',arch:'x64'}).recommended,null);
  assert.equal(plan(['App-universal.dmg'],{os:'macos',arch:'unknown'}).recommended.name,'App-universal.dmg');
});
test('Pre-releases require manual selection, and no file is lost after six rows',()=>{
  const all = Array.from({length:11},(_,i)=>'App-'+i+'-windows-x64.exe');
  const result=plan(all,env,{prerelease:true});
  assert.equal(result.recommended,null);
  assert.equal(result.sameOsAlternatives.length,11);
  assert.equal(plan(all,{os:'macos',arch:'arm64'}).otherPlatforms.windows.length,11);
});
test('Do not offer debug symbols, source code, CLI patches or manifests as primary downloads',()=>{
  for (const name of ['test-debug-win64.zip','test-windows-source.zip','test-symbols-win.zip','test-win-x64.yml','app-win64-cli.zip','app-win-delta.exe','test-win-x64.blockmap','app-win64.pdb.zip'])
    assert.equal(plan([name]).recommended,null,name);
});
test('Intel, Apple Silicon, Android, and explicit x86-64 targets',()=>{
  for(const [os,arch,name] of [['macos','arm64','App-M4.dmg'],['macos','x64','App-intel.dmg'],['android','arm64','App-arm64-v8a.apk'],['linux','x64','App-x86-64.AppImage']])
    assert.equal(plan([name],{os,arch}).recommended?.targetArch,arch);
});
test('Proxy routing rejects non-HTTPS prefixes, signed links and non-release assets',()=>{
  const u='https://github.com/a/b/releases/download/v1/App.exe';
  for(const prefix of ['http://mirror.test','https://user:pass@mirror.test','javascript:alert(1)','https://mirror.test?x=']) assert.equal(core.applyDownloadMirror(u,'custom',prefix),u);
  for(const x of [u+'?sig=abc',u+'#hash','https://github.com/a/b/issues/1','https://objects.githubusercontent.com/tmp']) assert.equal(core.applyDownloadMirror(x,'ghfast'),x);
});
test('Only local Ollama endpoints are allowed',()=>{
  assert.equal(core.localModelUrl('http://localhost:11434/'),'http://localhost:11434/v1/chat/completions');
  for(const url of ['https://example.org','http://localhost.example.org','http://user@localhost:11434','http://localhost/route'])assert.equal(core.localModelUrl(url),null);
});
test('MV3 permission boundaries match service configuration',()=>{
  const m=JSON.parse(fs.readFileSync('dist/manifest.json','utf8'));
  assert.equal(m.version,'0.2.0');
  assert.deepEqual(m.permissions,['storage']);
  assert.deepEqual(m.host_permissions,['https://github.com/*','https://api.github.com/*']);
  assert.deepEqual(m.optional_host_permissions.sort(),[...core.translationOrigins,...Object.values(core.modelOrigins)].sort());
  assert.equal(core.getDefaultSettings().webTranslation,false);
  assert.equal(core.getDefaultSettings().downloadMirror,'direct');
});
test('Unknown, private or mismatched repository metadata blocks external processing',()=>{
  let meta={};
  globalThis.document={head:{querySelector:key=>({content:key.includes('public')?meta.public:meta.name})}};
  globalThis.location=new URL('https://github.com/Me/App');
  try {
    assert.equal(core.allowExternalText(),false);
    meta={public:'false',name:'Me/App'}; assert.equal(core.allowExternalText(),false);
    meta={public:'true',name:'Me/Other'};assert.equal(core.allowExternalText(),false);
    meta.name='me/app';assert.equal(core.allowExternalText(),true);
  } finally {delete globalThis.document;delete globalThis.location;}
});
test('Legacy proxy migration, queued writes and provider credential reset',async()=>{
  const data={muggle_settings_v1:{locale:'zh-CN',downloadMirror:'ghfast',byok:{enabled:true,provider:'gemini',apiKey:'fake-test-only'}}};
  globalThis.chrome={storage:{local:{get:async()=>structuredClone(data),set:async v=>Object.assign(data,v)}}};
  try{
    const old=await core.loadSettings();
    assert.equal(old.downloadMirror,'direct');
    await Promise.all([core.saveSettings({webTranslation:true}),core.saveSettings({locale:'es'})]);
    let now=await core.saveSettings({byok:{...old.byok,provider:'groq'}});
    assert.equal(now.webTranslation,true);assert.equal(now.locale,'es');
    assert.equal(now.byok.apiKey,'');assert.equal(now.byok.enabled,false);
  }finally{delete globalThis.chrome;}
});
test('A manual update check bypasses stale release cache and refreshes it',async()=>{
  const data={};let version='v1';
  globalThis.chrome={storage:{local:{get:async()=>data,set:async v=>Object.assign(data,v)}},runtime:{sendMessage:async()=>({ok:true,data:{tag_name:version}})}};
  try{
    const get=async force=>(await core.fetchLatestRelease('a','b',force)).release.tagName;
    assert.equal(await get(false),'v1');version='v2';assert.equal(await get(false),'v1');
    assert.equal(await get(true),'v2');assert.equal(await get(false),'v2');
  }finally{delete globalThis.chrome;}
});

