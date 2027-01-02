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

test('Curated catalog has >= 48 unique apps across all 10 categories and all 6 locales', () => {
  assert.ok(core.CURATED_APPS.length >= 48, `Expected >= 48 curated apps, got ${core.CURATED_APPS.length}`);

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

  for (const expectedCat of ['productivity', 'ai', 'media', 'music', 'reading', 'mobile', 'webtools', 'privacy', 'games', 'guides']) {
    assert.ok(categories.has(expectedCat), `Missing category: ${expectedCat}`);
  }

  assert.ok(core.ALTERNATIVE_SHORTCUTS.length >= 10, 'Expected at least 10 alternative shortcuts');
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
  const expectedCats = ['all', 'productivity', 'ai', 'media', 'music', 'reading', 'mobile', 'webtools', 'privacy', 'games', 'guides'];
  const validate = (label, q) => {
    assert.ok(!/[()]/.test(q), `Invalid parentheses in ${label}: ${q}`);
    assert.ok(!/\bOR\s+topic:/i.test(q), `Invalid OR topic: in ${label}: ${q}`);
  };
  for (const cat of expectedCats) {
    const list = core.CATEGORY_LIVE_QUERIES[cat];
    assert.ok(Array.isArray(list) && list.length >= 4, `Category ${cat} should have >= 4 rotated queries`);
    for (const q of list) validate(`CATEGORY_LIVE_QUERIES.${cat}`, q);
  }
  assert.ok(Array.isArray(core.READY_APP_QUERIES) && core.READY_APP_QUERIES.length >= 4);
  for (const q of core.READY_APP_QUERIES) validate('READY_APP_QUERIES', q);
  for (const q of core.SURPRISE_THEMES) validate('SURPRISE_THEMES', q);

  validate('buildHotTrendingQuery(all, 1)', core.buildHotTrendingQuery('all', 1));
  validate('buildHotTrendingQuery(music, 2)', core.buildHotTrendingQuery('music', 2));
  for (const d of [7, 30, 90]) {
    validate(`buildFreshRisingQuery(${d}, ai)`, core.buildFreshRisingQuery(d, 'ai'));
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
  assert.equal(m.version,'0.3.0');
  assert.deepEqual(m.permissions,['storage']);
  assert.deepEqual(m.host_permissions,['https://github.com/*','https://api.github.com/*', ...core.translationOrigins]);
  assert.deepEqual(m.optional_host_permissions.sort(),Object.values(core.modelOrigins).sort());
  assert.equal(core.getDefaultSettings().webTranslation,true);
  assert.equal(core.getDefaultSettings().downloadMirror,'direct');
});
test('Explicit webTranslation toggle sets webTranslationUserSet flag',async()=>{
  const data={};
  globalThis.chrome={storage:{local:{get:async()=>structuredClone(data),set:async v=>Object.assign(data,v)}}};
  try{
    assert.equal((await core.loadSettings()).webTranslation,true);
    const updated=await core.saveSettings({webTranslation:false});
    assert.equal(updated.webTranslation,false);
    assert.equal(updated.webTranslationUserSet,true);
  }finally{delete globalThis.chrome;}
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

test('extractQuickSummarySnippets filters legal boilerplate, prioritizes features, caps howToStart, and falls back', () => {
  const mixed = core.extractQuickSummarySnippets([
    {
      id: 'sec-0',
      heading: 'Introduction',
      level: 1,
      category: 'intro',
      text: [
        'Important Disclaimer No Affiliation with Google LLC or YouTube Music.',
        'Trademarks belong to their respective owners worldwide.',
        'Limitation of Liability: this application is provided "AS IS" without warranty.',
        'Native desktop music player with ad blocking and themes.',
      ].join(' '),
    },
    {
      id: 'sec-1',
      heading: 'Features',
      level: 2,
      category: 'features',
      text: [
        '- Built-in ad blocker for uninterrupted listening.',
        '- Synced lyrics overlay with customizable fonts.',
        '- Native desktop media keys and tray integration.',
        '- Extra feature sentence that should be capped.',
      ].join('\n'),
    },
    {
      id: 'sec-2',
      heading: 'Installation',
      level: 2,
      category: 'install',
      text: 'Download the latest installer from the Releases page and run it. '.repeat(6),
    },
  ]);

  assert.equal(mixed.highlights.length, 3);
  assert.ok(mixed.highlights[0].includes('Built-in ad blocker'));
  assert.ok(mixed.highlights[1].includes('Synced lyrics overlay'));
  assert.ok(mixed.highlights[2].includes('Native desktop media keys'));
  assert.ok(!mixed.highlights.some((h) => /disclaimer|trademark|liability/i.test(h)));
  assert.ok(mixed.howToStart.length > 0 && mixed.howToStart.length <= 220);

  const boilerplateOnly = core.extractQuickSummarySnippets([
    {
      id: 'sec-0',
      heading: 'Disclaimer',
      level: 1,
      category: 'intro',
      text: [
        'This project is not affiliated with any trademark holder.',
        'The software is provided "AS IS" without warranty of any kind.',
      ].join('\n'),
    },
  ]);
  assert.equal(boilerplateOnly.highlights.length, 2);
  assert.ok(boilerplateOnly.highlights[0].includes('not affiliated'));
  assert.equal(boilerplateOnly.howToStart, '');
});

test('AI_PROVIDERS catalog matches modelOrigins and covers all 6 locales', () => {
  const originKeys = Object.keys(core.modelOrigins).sort();
  const providerIds = core.AI_PROVIDERS.map((p) => p.id).sort();
  assert.deepEqual(providerIds, originKeys);

  const localeCodes = core.LOCALE_LIST.map((l) => l.code);
  for (const p of core.AI_PROVIDERS) {
    assert.equal(p.origin, core.modelOrigins[p.id], `Origin mismatch for ${p.id}`);
    assert.ok(
      p.endpoint.startsWith('https://') || p.endpoint.startsWith('http://localhost:'),
      `Invalid endpoint for ${p.id}: ${p.endpoint}`
    );
    assert.ok(p.presetModels.length >= 1, `Missing presetModels for ${p.id}`);
    assert.ok(p.keyUrl.startsWith('https://'), `Invalid keyUrl for ${p.id}`);
    assert.ok(
      !/\/(usercenter\/apikeys|account\/ak)\b/.test(p.keyUrl),
      `Deprecated fragile keyUrl for ${p.id}: ${p.keyUrl}`
    );
    for (const code of localeCodes) {
      assert.ok(p.name[code]?.trim(), `Missing name for ${p.id} in ${code}`);
      assert.ok(p.badge[code]?.trim(), `Missing badge for ${p.id} in ${code}`);
      assert.ok(p.guide[code]?.trim(), `Missing guide for ${p.id} in ${code}`);
    }
  }
  assert.equal(core.getAIProviderMeta('siliconflow').id, 'siliconflow');
  assert.equal(core.getAIProviderMeta('zhipu').defaultModel, 'glm-4.7-flash');
  assert.equal(core.getAIProviderMeta('openrouter').defaultModel, 'openrouter/free');
});

test('GITHUB_TOKEN_CREATE_URL creates a public read-only token with empty scopes', () => {
  const u = new URL(core.GITHUB_TOKEN_CREATE_URL);
  assert.equal(u.origin, 'https://github.com');
  assert.equal(u.pathname, '/settings/tokens/new');
  assert.equal(u.searchParams.get('scopes'), '');
  assert.ok((u.searchParams.get('description') || '').includes('GitHub Muggle'));
});

test('parseJsonInsight strips DeepSeek <think> blocks and markdown fences and parses all 6 fields', () => {
  const raw = `<think>Let me organize the JSON structure {draft: true} carefully.</think>
\`\`\`json
{
  "oneLiner": "A free desktop music player with ad blocking.",
  "plainAnalogy": "Like a clean, ad-free radio app for your computer.",
  "whoIsItFor": "People who listen to YouTube Music on desktop every day.",
  "highlights": ["Blocks ads", "Synced lyrics", "Tray controls"],
  "howToStart": "Download the installer from Releases and double click.",
  "caveats": "Requires an internet connection to stream music."
}
\`\`\``;
  const parsed = core.parseJsonInsight(raw, 'byok-llm');
  assert.ok(parsed);
  assert.equal(parsed.oneLiner, 'A free desktop music player with ad blocking.');
  assert.equal(parsed.plainAnalogy, 'Like a clean, ad-free radio app for your computer.');
  assert.equal(parsed.whoIsItFor, 'People who listen to YouTube Music on desktop every day.');
  assert.deepEqual(parsed.highlights, ['Blocks ads', 'Synced lyrics', 'Tray controls']);
  assert.equal(parsed.howToStart, 'Download the installer from Releases and double click.');
  assert.equal(parsed.caveats, 'Requires an internet connection to stream music.');
  assert.equal(parsed.source, 'byok-llm');

  // Prose surrounding fenced JSON
  const surrounded = core.parseJsonInsight(
    'Sure! Here is the plain summary:\n```json\n{"oneLiner":"A local screenshot editor.","highlights":["Fast"],"howToStart":"Download and run."}\n```\nHope this helps!',
    'byok-llm'
  );
  assert.equal(surrounded?.oneLiner, 'A local screenshot editor.');
  assert.deepEqual(surrounded?.highlights, ['Fast']);

  // Graceful plain-text fallback when model skips JSON format
  const prose = core.parseJsonInsight(
    'This is a super simple free tool for recording your screen.\n- Works on Windows and Mac\n- No watermark at all',
    'byok-llm'
  );
  assert.ok(prose);
  assert.equal(prose.oneLiner, 'This is a super simple free tool for recording your screen.');
  assert.deepEqual(prose.highlights, ['Works on Windows and Mac', 'No watermark at all']);
});

test('detectReadmeVariants extracts official localized READMEs and rejects unsafe/non-README links', () => {
  const variants = core.detectReadmeVariants(
    'ayangweb',
    'BongoCat',
    [
      { href: 'https://github.com/ayangweb/BongoCat/blob/master/README.md', text: 'English' },
      { href: 'https://github.com/ayangweb/BongoCat/blob/master/README.zh-CN.md', text: '简体中文' },
      { href: 'https://github.com/ayangweb/BongoCat/blob/master/docs/README.ja.md', text: '日本語' },
      { href: './README_zh-TW.md', text: '繁體中文' },
      // Should be rejected
      { href: 'https://github.com/other/repo/blob/main/README_ko.md', text: '한국어' },
      { href: 'https://evil.example.com/README_es.md', text: 'Español' },
      { href: 'https://github.com/ayangweb/BongoCat/blob/master/LICENSE.md', text: 'English' },
      { href: '../../etc/README_es.md', text: 'Español' },
    ],
    ['README.md', 'README.ko.md', 'LICENSE.md']
  );

  const byLocale = Object.fromEntries(variants.map((v) => [v.locale, v]));
  assert.equal(byLocale.en?.path, 'README.md');
  assert.equal(byLocale.en?.ref, 'master');
  assert.equal(byLocale['zh-CN']?.path, 'README.zh-CN.md');
  assert.equal(byLocale['zh-CN']?.label, '简体中文');
  assert.equal(byLocale.ja?.path, 'docs/README.ja.md');
  assert.equal(byLocale['zh-TW']?.path, 'README_zh-TW.md');
  assert.equal(byLocale.ko?.path, 'README.ko.md');
  assert.equal(byLocale.es, undefined);
});

test('allowExternalText supports modern Public header fallback and public listing pages', () => {
  const makeDoc = ({ meta = {}, header = null } = {}) => ({
    head: { querySelector: (key) => (meta.public || meta.name ? { content: key.includes('public') ? meta.public : meta.name } : null) },
    querySelector: (sel) => (sel === '#repository-container-header' ? header : null),
  });
  const makeHeader = ({ locked = false, href = '/me/app', label = 'Public' } = {}) => ({
    querySelector: (sel) => (sel === '.octicon-lock' && locked ? {} : null),
    querySelectorAll: (sel) => {
      if (sel === 'a[href]') return [{ getAttribute: () => href }];
      if (sel.includes('.Label')) return [{ textContent: label }];
      return [];
    },
  });

  try {
    // Public search/trending pages
    globalThis.document = makeDoc();
    globalThis.location = new URL('https://github.com/search?q=pdf');
    assert.equal(core.allowExternalText(), true);
    globalThis.location = new URL('https://github.com/trending');
    assert.equal(core.allowExternalText(), true);

    // Repo page without octolytics meta, with explicit Public header
    globalThis.location = new URL('https://github.com/Me/App');
    globalThis.document = makeDoc({ header: makeHeader({ locked: false, href: '/Me/App', label: 'Public' }) });
    assert.equal(core.allowExternalText(), true);

    // Private header or lock icon must block
    globalThis.document = makeDoc({ header: makeHeader({ locked: false, href: '/Me/App', label: 'Private' }) });
    assert.equal(core.allowExternalText(), false);
    globalThis.document = makeDoc({ header: makeHeader({ locked: true, href: '/Me/App', label: 'Public' }) });
    assert.equal(core.allowExternalText(), false);

    // Stale octolytics meta pointing to another repo + matching Public header allows
    globalThis.document = makeDoc({
      meta: { public: 'true', name: 'Other/Repo' },
      header: makeHeader({ locked: false, href: '/Me/App', label: 'Public' }),
    });
    assert.equal(core.allowExternalText(), true);

    // Private octolytics meta for THIS repo always blocks even if DOM looks odd
    globalThis.document = makeDoc({
      meta: { public: 'false', name: 'Me/App' },
      header: makeHeader({ locked: false, href: '/Me/App', label: 'Public' }),
    });
    assert.equal(core.allowExternalText(), false);

    // API-verified public repo works when octolytics meta & DOM header are missing,
    // while explicit octolytics public='false' for THIS repo still overrides and blocks.
    core.resetVerifiedPublicRepos();
    core.markVerifiedPublicRepo('Me/App');
    globalThis.document = makeDoc();
    assert.equal(core.allowExternalText(), true);
    globalThis.document = makeDoc({ meta: { public: 'false', name: 'Me/App' } });
    assert.equal(core.allowExternalText(), false);
  } finally {
    core.resetVerifiedPublicRepos();
    delete globalThis.document;
    delete globalThis.location;
  }
});

test('sanitizeDocUrl rejects unsafe schemes/traversal and resolves relative GitHub URLs', () => {
  assert.equal(core.sanitizeDocUrl('javascript:alert(1)', 'a', 'b', 'link'), null);
  assert.equal(core.sanitizeDocUrl('data:text/html,<script>1</script>', 'a', 'b', 'media'), null);
  assert.equal(core.sanitizeDocUrl('../../etc/passwd', 'a', 'b', 'link'), null);
  assert.equal(core.sanitizeDocUrl('#features', 'a', 'b', 'link'), '#features');
  assert.equal(
    core.sanitizeDocUrl('./docs/demo.png', 'ayangweb', 'BongoCat', 'media'),
    'https://github.com/ayangweb/BongoCat/raw/HEAD/docs/demo.png'
  );
  assert.equal(
    core.sanitizeDocUrl('docs/guide.md', 'ayangweb', 'BongoCat', 'link'),
    'https://github.com/ayangweb/BongoCat/blob/HEAD/docs/guide.md'
  );
  assert.equal(
    core.sanitizeDocUrl('https://example.com/pic.png', 'a', 'b', 'media'),
    'https://example.com/pic.png'
  );
});

test('extractLocalizedOneLiner skips language switchers and OS lines to return real localized intro', () => {
  const oneLiner = core.extractLocalizedOneLiner(
    [
      {
        id: 'sec-0',
        heading: 'Introduction',
        level: 1,
        category: 'intro',
        text: [
          'English | 简体中文 | 日本語',
          'macOS Windows',
          'BongoCat 是一款面向 Windows 和 macOS 的桌面陪伴应用。',
          '一只 Live2D 小猫住在你的屏幕上。',
        ].join('\n'),
      },
    ],
    'zh-CN'
  );
  assert.equal(oneLiner, 'BongoCat 是一款面向 Windows 和 macOS 的桌面陪伴应用。');
});

test('translateManyTexts batches uncached cards and hits individual cache on repeat', async () => {
  const store = {};
  let sendCount = 0;
  globalThis.chrome = {
    storage: {
      local: {
        get: async (k) => (k === null ? structuredClone(store) : { [k]: store[k] }),
        set: async (obj) => Object.assign(store, obj),
        remove: async (k) => { delete store[k]; },
      },
    },
    runtime: {
      sendMessage: async (msg) => {
        if (msg.type === 'MUGGLE_FREE_TRANSLATE') {
          sendCount += 1;
          const lines = msg.text.split('\n').map((l) => `ZH:${l}`);
          return { ok: true, translated: lines.join('\n') };
        }
        return { ok: false };
      },
    },
  };
  globalThis.document = { head: { querySelector: () => null } };
  globalThis.location = new URL('chrome-extension://test/hub.html');
  store.muggle_settings_v1 = { webTranslation: true, byok: { enabled: false, provider: 'zhipu', apiKey: '', model: 'glm-4.7-flash', ollamaUrl: '' } };

  try {
    const items = [
      { key: 'a/one', text: 'Fast screen recorder for Windows' },
      { key: 'b/two', text: 'Free music player with no ads' },
      { key: 'c/zh', text: '这是一个本来就是中文的开源软件介绍' },
    ];
    const first = await core.translateManyTexts(items, 'zh-CN');
    assert.equal(sendCount, 1);
    assert.equal(first['a/one'], 'ZH:Fast screen recorder for Windows');
    assert.equal(first['b/two'], 'ZH:Free music player with no ads');
    assert.equal(first['c/zh'], undefined);

    // Repeat call hits individual per-item cache with zero network requests
    const second = await core.translateManyTexts(items, 'zh-CN');
    assert.equal(sendCount, 1);
    assert.equal(second['a/one'], 'ZH:Fast screen recorder for Windows');
    assert.equal(second['b/two'], 'ZH:Free music player with no ads');
  } finally {
    delete globalThis.chrome;
    delete globalThis.document;
    delete globalThis.location;
  }
});

test('Invalidated extension context never throws from safeSendRuntimeMessage, saveSettings, or saveBookmarks', async () => {
  const err = () => { throw new Error('Extension context invalidated.'); };
  globalThis.chrome = {
    runtime: { id: 'ext-id', sendMessage: err },
    storage: { local: { get: async () => ({}), set: async () => { err(); } } },
  };
  try {
    assert.equal(core.safeSendRuntimeMessage({ type: 'MUGGLE_OPEN_HUB' }), false);
    // Missing runtime.id should also short-circuit cleanly
    globalThis.chrome.runtime.id = '';
    assert.equal(core.safeSendRuntimeMessage({ type: 'MUGGLE_OPEN_HUB' }), false);
    // saveSettings and saveBookmarks swallow invalidated context errors
    const saved = await core.saveSettings({ locale: 'zh-CN' });
    assert.equal(saved.locale, 'zh-CN');
    await core.saveBookmarks([]);
  } finally {
    delete globalThis.chrome;
  }
});

test('sanitizeAiGitHubQuery and parseAiSearchPlan produce clean GitHub queries and valid repos', () => {
  assert.equal(
    core.sanitizeAiGitHubQuery('(topic:browser OR topic:chromium) stars:>500'),
    'topic:browser stars:>500'
  );
  const plan = core.parseAiSearchPlan(`<think>planning</think>
\`\`\`json
{
  "intentSummary": "开源浏览器",
  "queries": ["web browser stars:>1000", "(topic:browser OR topic:firefox) stars:>500"],
  "knownRepos": ["zen-browser/desktop", "https://github.com/brave/brave-browser", "not-valid-name"]
}
\`\`\``);
  assert.ok(plan);
  assert.equal(plan.intentSummary, '开源浏览器');
  assert.deepEqual(plan.queries, ['web browser stars:>1000', 'topic:browser stars:>500']);
  assert.deepEqual(plan.knownRepos, ['zen-browser/desktop', 'brave/brave-browser']);
});

test('parseAiSearchRecommendation strictly drops hallucinated repos outside live candidates', () => {
  const candidates = [
    {
      fullName: 'brave/brave-browser',
      owner: 'brave',
      repo: 'brave-browser',
      url: 'https://github.com/brave/brave-browser',
      description: 'Privacy browser',
      stars: 19000,
      language: 'TypeScript',
      updatedAt: '2026-12-01T00:00:00Z',
      topics: ['browser'],
    },
    {
      fullName: 'zen-browser/desktop',
      owner: 'zen-browser',
      repo: 'desktop',
      url: 'https://github.com/zen-browser/desktop',
      description: 'Calm Firefox-based browser',
      stars: 30000,
      language: 'C++',
      updatedAt: '2026-12-02T00:00:00Z',
      topics: ['browser'],
    },
  ];
  const raw = `<think>picking</think>
\`\`\`json
{
  "answer": "为你找到两款口碑极好的开源浏览器。",
  "picks": [
    { "fullName": "fake/hallucinated-browser", "badge": "不存在", "reason": "AI 瞎编的仓库" },
    { "fullName": "zen-browser/desktop", "badge": "颜值首选", "reason": "界面清爽现代", "bestFor": "喜欢分屏的用户" },
    { "fullName": "Brave/Brave-Browser", "badge": "隐私首选", "reason": "自带强力去广告", "bestFor": "注重隐私的人" }
  ],
  "followUps": ["有没有更轻量的？", "哪个支持 Chrome 插件？"]
}
\`\`\``;
  const parsed = core.parseAiSearchRecommendation(raw, candidates);
  assert.ok(parsed);
  assert.equal(parsed.picks.length, 2);
  assert.equal(parsed.picks[0].fullName, 'zen-browser/desktop');
  assert.equal(parsed.picks[1].fullName, 'brave/brave-browser');
  assert.equal(parsed.picks[0].bestFor, '喜欢分屏的用户');
  assert.equal(parsed.followUps.length, 2);
});

test('buildQuickRuleSearchQuery cleans conversational browser question cleanly', () => {
  const q = core.buildQuickRuleSearchQuery('有什么好用的浏览器', true);
  assert.ok(q.includes('web browser'), `Expected web browser in: ${q}`);
  assert.ok(q.includes('stars:>100'), `Expected stars:>100 in: ${q}`);
  assert.ok(!q.includes('有什么'), `Should strip filler in: ${q}`);
});

test('cleanRepoDescription and isSpamOrDeprecatedRepo catch SEO-spam gibberish and archived repos', () => {
  const spam = '个人收藏书籍列表 PDF下载 百度云 电子书下载 ==磁猫盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘盘';
  assert.equal(core.isSpamOrDeprecatedRepo({ description: spam }), true);
  assert.equal(core.cleanRepoDescription(spam, 180), '个人收藏书籍列表 PDF下载 百度云 电子书下载');

  assert.equal(core.isSpamOrDeprecatedRepo({ description: 'DEPRECATED - old browser game' }), true);
  assert.equal(core.isSpamOrDeprecatedRepo({ description: 'Modern app', archived: true }), true);

  const normal = 'A calm, privacy-focused open-source web browser built on Firefox with vertical tabs.';
  assert.equal(core.isSpamOrDeprecatedRepo({ description: normal }), false);
  assert.equal(core.cleanRepoDescription(normal, 180), normal);
});

test('Per-provider AI key vault preserves keys across switches without cross-provider leakage', async () => {
  const data = {};
  globalThis.chrome = {
    storage: { local: { get: async () => structuredClone(data), set: async (v) => Object.assign(data, v) } },
  };
  try {
    let s = await core.loadSettings();
    // Switch to zhipu first (matching Hub UI: click provider card, then enter key)
    s = await core.saveSettings({ byok: { ...s.byok, provider: 'zhipu' } });
    s = await core.saveSettings({
      byok: { ...s.byok, apiKey: 'zhipu-key-123', model: 'glm-4.7-flash', enabled: true },
    });
    assert.equal(s.byok.apiKey, 'zhipu-key-123');
    assert.equal(s.byok.providerKeys.zhipu, 'zhipu-key-123');

    // Switching to gemini must NOT leak zhipu key
    s = await core.saveSettings({ byok: { ...s.byok, provider: 'gemini' } });
    assert.equal(s.byok.provider, 'gemini');
    assert.equal(s.byok.apiKey, '');
    assert.equal(s.byok.enabled, false);

    // Save gemini key + custom model
    s = await core.saveSettings({
      byok: { ...s.byok, apiKey: 'AIza-gem-456', model: 'gemini-3.5-flash-lite' },
    });
    assert.equal(s.byok.providerKeys.gemini, 'AIza-gem-456');

    // Switching back to zhipu restores zhipu key and model
    s = await core.saveSettings({ byok: { ...s.byok, provider: 'zhipu' } });
    assert.equal(s.byok.apiKey, 'zhipu-key-123');
    assert.equal(s.byok.model, 'glm-4.7-flash');

    // Switching back to gemini restores gemini key and model
    s = await core.saveSettings({ byok: { ...s.byok, provider: 'gemini' } });
    assert.equal(s.byok.apiKey, 'AIza-gem-456');
    assert.equal(s.byok.model, 'gemini-3.5-flash-lite');

    // Explicitly clearing gemini key keeps it cleared after switching away & back
    s = await core.saveSettings({ byok: { ...s.byok, apiKey: '', enabled: false } });
    s = await core.saveSettings({ byok: { ...s.byok, provider: 'zhipu' } });
    assert.equal(s.byok.apiKey, 'zhipu-key-123');
    s = await core.saveSettings({ byok: { ...s.byok, provider: 'gemini' } });
    assert.equal(s.byok.apiKey, '');
  } finally {
    delete globalThis.chrome;
  }
});

