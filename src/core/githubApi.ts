import type { IssueItem, ReleaseInfo, SearchResultCard } from '../types';
import { getCached, setCached } from './storage';
import { cleanRepoDescription, isSpamOrDeprecatedRepo } from './searchHelper';

interface BgResponse<T> {
  ok: boolean;
  data?: T;
  rateLimited?: boolean;
  error?: string;
}

async function fetchGitHubJson<T>(url: string, cacheKey?: string, ttlMs = 1000 * 60 * 60 * 3): Promise<{
  data: T | null;
  rateLimited: boolean;
}> {
  if (cacheKey) {
    const cached = await getCached<T>(cacheKey);
    if (cached !== null) return { data: cached, rateLimited: false };
  }

  // Prefer background service worker when inside content script to avoid page CSP/CORS issues
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: 'MUGGLE_FETCH_GITHUB',
        url,
      })) as BgResponse<T>;
      if (resp?.ok && resp.data !== undefined) {
        if (cacheKey) await setCached(cacheKey, resp.data, ttlMs);
        return { data: resp.data, rateLimited: false };
      }
      return { data: null, rateLimited: !!resp?.rateLimited };
    } catch {
      // The extension worker enforces provider and credential boundaries.
      return { data: null, rateLimited: false };
    }
  }

  return { data: null, rateLimited: false };
}

interface RawRelease {
  draft?: boolean;
  prerelease?: boolean;
  tag_name?: string;
  name?: string;
  published_at?: string;
  html_url?: string;
  body?: string;
  assets?: Array<{
    name: string;
    browser_download_url: string;
    size: number;
    download_count: number;
    content_type?: string;
  }>;
}

export async function fetchLatestRelease(owner: string, repo: string, refresh = false): Promise<{
  release: ReleaseInfo | null;
  rateLimited: boolean;
}> {
  const key = `rel2_${owner}/${repo}`.toLowerCase();
  const { data, rateLimited } = await fetchGitHubJson<RawRelease>(
    `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
    refresh ? undefined : key,
    1000 * 60 * 60 * 4
  );

  if (!data) {
    // Try releases list (some repos only have pre-releases)
    if (!rateLimited) {
      const listRes = await fetchGitHubJson<RawRelease[]>(
        `https://api.github.com/repos/${owner}/${repo}/releases?per_page=1`,
        refresh ? undefined : key + "_any",
        1000 * 60 * 60 * 4
      );
      if (listRes.data?.[0] && !listRes.data[0].draft) {
        return { release: mapRelease(listRes.data[0]), rateLimited: false };
      }
      return { release: null, rateLimited: listRes.rateLimited };
    }
    return { release: null, rateLimited };
  }

  if (refresh) await setCached(key, data, 4 * 3600000);
  return { release: mapRelease(data), rateLimited: false };
}

function mapRelease(raw: RawRelease): ReleaseInfo {
  return {
    prerelease: !!raw.prerelease || !!raw.draft,
    tagName: raw.tag_name || '',
    name: raw.name || raw.tag_name || '',
    publishedAt: raw.published_at || '',
    htmlUrl: raw.html_url || '',
    body: raw.body || '',
    assets: (raw.assets || []).map((a) => ({
      name: a.name,
      downloadUrl: a.browser_download_url,
      size: a.size || 0,
      downloadCount: a.download_count || 0,
      contentType: a.content_type,
    })),
  };
}

interface RawRepoMeta {
  full_name?: string;
  private?: boolean;
  visibility?: string;
  description?: string;
  homepage?: string;
  stargazers_count?: number;
  forks_count?: number;
  language?: string;
  license?: { spdx_id?: string; name?: string } | null;
  topics?: string[];
  archived?: boolean;
  pushed_at?: string;
  owner?: { avatar_url?: string };
}

export async function fetchRepoMetaEnrichment(owner: string, repo: string): Promise<{
  meta: RawRepoMeta | null;
  rateLimited: boolean;
}> {
  const key = `meta2_${owner}/${repo}`.toLowerCase();
  const { data, rateLimited } = await fetchGitHubJson<RawRepoMeta>(
    `https://api.github.com/repos/${owner}/${repo}`,
    key,
    1000 * 60 * 60 * 6
  );
  return { meta: data, rateLimited };
}

interface RawIssue {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  comments: number;
  reactions?: { total_count?: number };
  created_at: string;
  labels?: Array<{ name?: string }>;
  body?: string;
  pull_request?: unknown;
}

export async function fetchLocalizedReadmeHtml(
  owner: string,
  repo: string,
  filePath: string,
  ref?: string
): Promise<{ html: string | null; rateLimited: boolean }> {
  const key = `readme_html_${owner}/${repo}/${ref || 'head'}/${filePath}`.toLowerCase();
  const cached = await getCached<string>(key);
  if (cached) return { html: cached, rateLimited: false };

  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: 'MUGGLE_FETCH_README_DOC',
        owner,
        repo,
        path: filePath,
        ref,
      })) as { ok?: boolean; html?: string; rateLimited?: boolean };
      if (resp?.ok && resp.html) {
        await setCached(key, resp.html, 1000 * 60 * 60 * 6);
        return { html: resp.html, rateLimited: false };
      }
      return { html: null, rateLimited: !!resp?.rateLimited };
    } catch {
      return { html: null, rateLimited: false };
    }
  }
  return { html: null, rateLimited: false };
}

export async function fetchTopIssuesQA(owner: string, repo: string): Promise<{
  issues: IssueItem[];
  rateLimited: boolean;
}> {
  const key = `qa2_${owner}/${repo}`.toLowerCase();
  const { data, rateLimited } = await fetchGitHubJson<RawIssue[]>(
    `https://api.github.com/repos/${owner}/${repo}/issues?state=all&sort=comments&direction=desc&per_page=12`,
    key,
    1000 * 60 * 60 * 2
  );

  if (!data) return { issues: [], rateLimited };

  const issues: IssueItem[] = data
    .filter((item) => !item.pull_request)
    .slice(0, 8)
    .map((item) => ({
      number: item.number,
      title: item.title,
      url: item.html_url,
      state: item.state,
      comments: item.comments || 0,
      reactions: item.reactions?.total_count || 0,
      createdAt: item.created_at,
      labels: (item.labels || []).map((l) => l.name || '').filter(Boolean).slice(0, 3),
      bodyPreview: (item.body || '').replace(/```[\s\S]*?```/g, '[code]').replace(/\s+/g, ' ').trim().slice(0, 220),
    }));

  return { issues, rateLimited: false };
}

interface RawSearchResponse {
  items?: Array<{
    private?: boolean;
    archived?: boolean;
    full_name: string;
    name: string;
    owner?: { login: string };
    html_url: string;
    description?: string;
    stargazers_count?: number;
    language?: string;
    pushed_at?: string;
    created_at?: string;
    topics?: string[];
    homepage?: string;
  }>;
}

export async function searchGitHubRepos(query: string, page = 1): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  const clean = query.trim();
  if (!clean) return { items: [], rateLimited: false };
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(clean)}&sort=stars&order=desc&per_page=18&page=${page}`;
  const key = `search2_${clean.toLowerCase()}_p${page}`;
  const { data, rateLimited } = await fetchGitHubJson<RawSearchResponse>(url, key, 1000 * 60 * 20);
  if (!data?.items) return { items: [], rateLimited };

  const nonPrivate = data.items.filter((r) => !r.private);
  const cleanItems = nonPrivate.filter(
    (r) => !isSpamOrDeprecatedRepo({ description: r.description, archived: r.archived, topics: r.topics })
  );
  const chosen = cleanItems.length > 0 ? cleanItems : nonPrivate;
  return {
    rateLimited: false,
    items: chosen.map((r) => mapRawItem(r, false)),
  };
}

export async function fetchReposByFullNames(fullNames: string[], maxCount = 4): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  const seen = new Set<string>();
  const targets: Array<{ owner: string; repo: string }> = [];
  for (const raw of fullNames) {
    const clean = (raw || '').trim();
    if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean)) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const [owner, repo] = clean.split('/');
    targets.push({ owner, repo });
    if (targets.length >= maxCount) break;
  }
  if (targets.length === 0) return { items: [], rateLimited: false };

  let anyRateLimited = false;
  const results = await Promise.all(
    targets.map(async ({ owner, repo }) => {
      const { meta, rateLimited } = await fetchRepoMetaEnrichment(owner, repo);
      if (rateLimited) anyRateLimited = true;
      if (!meta || meta.private || !meta.full_name) return null;
      if (isSpamOrDeprecatedRepo({ description: meta.description, archived: meta.archived, topics: meta.topics })) {
        return null;
      }
      const parts = meta.full_name.split('/');
      const card: SearchResultCard = {
        fullName: meta.full_name,
        owner: parts[0] || owner,
        repo: parts[1] || repo,
        url: `https://github.com/${meta.full_name}`,
        description: cleanRepoDescription(meta.description || '', 260),
        stars: meta.stargazers_count || 0,
        language: meta.language || '',
        updatedAt: meta.pushed_at || '',
        topics: meta.topics || [],
        homepage: meta.homepage || '',
        isFresh: false,
      };
      return card;
    })
  );

  return {
    items: results.filter((x): x is SearchResultCard => x !== null),
    rateLimited: anyRateLimited,
  };
}

export async function fetchLiveHotApps(): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  // Fetch recently updated popular end-user tools/apps using valid single-topic syntax
  const thirtyDaysAgo = new Date(Date.now() - 1000 * 60 * 60 * 24 * 45).toISOString().slice(0, 10);
  const q = `pushed:>${thirtyDaysAgo} stars:>1500 topic:self-hosted`;
  return searchGitHubRepos(q);
}

export const CATEGORY_PRIMARY_TOPICS: Record<string, string[]> = {
  productivity: ['productivity', 'note-taking', 'launcher', 'electron-app'],
  ai: ['llm', 'ollama', 'ai', 'whisper'],
  media: ['video', 'audio', 'image-editor', 'video-editor'],
  music: ['music-player', 'music', 'media-player', 'spotify'],
  reading: ['note-taking', 'ebook', 'knowledge-base', 'rss-reader'],
  mobile: ['android-app', 'ios-app', 'flutter-app', 'android'],
  webtools: ['web-app', 'webapp', 'self-hosted', 'pwa'],
  privacy: ['privacy', 'self-hosted', 'password-manager', 'pdf'],
  games: ['game', 'open-source-game', 'emulator', 'rpg'],
  guides: ['awesome', 'awesome-list', 'tutorial', 'books'],
};

// GitHub Repository Search API does NOT support parentheses () or OR with topic: qualifiers.
// Each category rotates across clean, valid single-topic queries so every page returns real results.
export const CATEGORY_LIVE_QUERIES: Record<string, string[]> = {
  all: [
    'stars:>3000 topic:desktop-app',
    'stars:>3000 topic:self-hosted',
    'stars:>5000 topic:awesome',
    'stars:>2000 topic:gui',
    'stars:>2000 topic:app',
  ],
  productivity: [
    'stars:>1000 topic:productivity',
    'stars:>1000 topic:note-taking',
    'stars:>800 topic:markdown',
    'stars:>800 topic:launcher',
    'stars:>800 topic:electron-app',
  ],
  ai: [
    'stars:>2000 topic:llm',
    'stars:>1000 topic:ollama',
    'stars:>1000 topic:ai',
    'stars:>1000 topic:stable-diffusion',
    'stars:>1000 topic:whisper',
  ],
  media: [
    'stars:>800 topic:video',
    'stars:>800 topic:audio',
    'stars:>800 topic:image-editor',
    'stars:>800 topic:media-player',
    'stars:>800 topic:music',
  ],
  music: [
    'stars:>800 topic:music-player',
    'stars:>800 topic:music',
    'stars:>800 topic:media-player',
    'stars:>500 topic:spotify',
    'stars:>500 topic:podcast',
  ],
  reading: [
    'stars:>800 topic:note-taking',
    'stars:>500 topic:ebook',
    'stars:>500 topic:knowledge-base',
    'stars:>500 topic:rss-reader',
    'stars:>500 topic:epub',
  ],
  mobile: [
    'stars:>1000 topic:android-app',
    'stars:>1000 topic:ios-app',
    'stars:>1000 topic:flutter-app',
    'stars:>800 topic:android',
    'stars:>800 topic:mobile-app',
  ],
  webtools: [
    'stars:>1000 topic:web-app',
    'stars:>1000 topic:webapp',
    'stars:>800 topic:self-hosted',
    'stars:>800 topic:pwa',
    'stars:>800 topic:whiteboard',
  ],
  privacy: [
    'stars:>800 topic:privacy',
    'stars:>800 topic:self-hosted',
    'stars:>800 topic:security',
    'stars:>500 topic:password-manager',
    'stars:>500 topic:pdf',
  ],
  games: [
    'stars:>500 topic:game',
    'stars:>500 topic:open-source-game',
    'stars:>500 topic:emulator',
    'stars:>500 topic:rpg',
    'stars:>500 topic:minecraft',
  ],
  guides: [
    'stars:>5000 topic:awesome',
    'stars:>3000 topic:awesome-list',
    'stars:>2000 topic:tutorial',
    'stars:>2000 topic:books',
    'stars:>2000 topic:roadmap',
  ],
};

export const READY_APP_QUERIES: string[] = [
  'stars:>1000 topic:desktop-app',
  'stars:>1000 topic:tauri',
  'stars:>1000 topic:electron-app',
  'stars:>800 topic:macos-app',
  'stars:>1000 topic:android-app',
  'stars:>800 topic:windows-app',
];

const HOT_TRENDING_TOPICS: string[] = [
  'desktop-app',
  'self-hosted',
  'ai',
  'tauri',
  'productivity',
  'android-app',
];

export function buildHotTrendingQuery(category = 'all', page = 1): string {
  const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * 30).toISOString().slice(0, 10);
  if (category === 'all') {
    const topic = HOT_TRENDING_TOPICS[(Math.max(1, page) - 1) % HOT_TRENDING_TOPICS.length];
    return `pushed:>${since} stars:>1000 topic:${topic}`;
  }
  const pool = CATEGORY_PRIMARY_TOPICS[category] || HOT_TRENDING_TOPICS;
  const topic = pool[(Math.max(1, page) - 1) % pool.length];
  return `pushed:>${since} stars:>300 topic:${topic}`;
}

export async function fetchHotTrendingRepos(category = 'all', page = 1): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  const poolLen = category === 'all' ? HOT_TRENDING_TOPICS.length : (CATEGORY_PRIMARY_TOPICS[category]?.length || HOT_TRENDING_TOPICS.length);
  const ghPage = Math.floor((Math.max(1, page) - 1) / poolLen) + 1;
  const q = buildHotTrendingQuery(category, page);
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=20&page=${ghPage}`;
  const key = `hot_trending_${category}_p${page}`;
  const { data, rateLimited } = await fetchGitHubJson<RawSearchResponse>(url, key, 1000 * 60 * 60 * 2);
  if (!data?.items) return { items: [], rateLimited };

  const all = data.items.filter((r) => !r.private).map((r) => mapRawItem(r, false));
  const filtered = all.filter((item) => !PURE_DEV_LIB_RE.test(`${item.repo} ${item.description}`));
  return {
    rateLimited: false,
    items: (filtered.length >= 8 ? filtered : all).slice(0, 16),
  };
}

export async function fetchReadyAppsLiveRepos(category = 'all', page = 1): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  let q: string;
  let ghPage: number;
  if (category === 'all') {
    const idx = (Math.max(1, page) - 1) % READY_APP_QUERIES.length;
    ghPage = Math.floor((Math.max(1, page) - 1) / READY_APP_QUERIES.length) + 1;
    q = READY_APP_QUERIES[idx];
  } else {
    const pool = CATEGORY_PRIMARY_TOPICS[category] || ['desktop-app'];
    const idx = (Math.max(1, page) - 1) % pool.length;
    ghPage = Math.floor((Math.max(1, page) - 1) / pool.length) + 1;
    q = `stars:>400 topic:${pool[idx]} app`;
  }
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=20&page=${ghPage}`;
  const key = `ready_live_${category}_p${page}`;
  const { data, rateLimited } = await fetchGitHubJson<RawSearchResponse>(url, key, 1000 * 60 * 60 * 2);
  if (!data?.items) return { items: [], rateLimited };

  const all = data.items.filter((r) => !r.private).map((r) => mapRawItem(r, false));
  const filtered = all.filter((item) => !PURE_DEV_LIB_RE.test(`${item.repo} ${item.description}`));
  return {
    rateLimited: false,
    items: (filtered.length >= 8 ? filtered : all).slice(0, 16),
  };
}

export async function fetchCategoryLiveRepos(category: string, page = 1): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  const queries = CATEGORY_LIVE_QUERIES[category] || CATEGORY_LIVE_QUERIES.all;
  const qIdx = (page - 1) % queries.length;
  const ghPage = Math.floor((page - 1) / queries.length) + 1;
  const q = queries[qIdx];
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=20&page=${ghPage}`;
  const key = `cat2_${category}_p${page}`;
  const { data, rateLimited } = await fetchGitHubJson<RawSearchResponse>(url, key, 1000 * 60 * 60 * 2);
  if (!data?.items) return { items: [], rateLimited };

  return {
    rateLimited: false,
    items: data.items.filter(r => !r.private).map((r) => mapRawItem(r, false)),
  };
}

const PURE_DEV_LIB_RE = /\b(sdk|driver|compiler|orm|crate|npm[- ]package|linter|binding|middleware|runtime|framework|library)\b/i;

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function mapRawItem(r: NonNullable<RawSearchResponse['items']>[number], isFresh = false): SearchResultCard {
  return {
    fullName: r.full_name,
    owner: r.owner?.login || r.full_name.split('/')[0],
    repo: r.name,
    url: r.html_url,
    description: cleanRepoDescription(r.description || '', 260),
    stars: r.stargazers_count || 0,
    language: r.language || '',
    updatedAt: r.pushed_at || '',
    createdAt: r.created_at || '',
    topics: r.topics || [],
    homepage: r.homepage || '',
    isFresh,
  };
}

export function buildFreshRisingQuery(daysAgo = 30, category = 'all'): string {
  const since = new Date(Date.now() - 1000 * 60 * 60 * 24 * daysAgo).toISOString().slice(0, 10);
  if (category === 'all') {
    const minStars = daysAgo <= 7 ? 50 : daysAgo <= 30 ? 120 : 400;
    return `created:>${since} stars:>${minStars}`;
  }
  const minStars = daysAgo <= 7 ? 15 : daysAgo <= 30 ? 30 : 80;
  const topic = CATEGORY_PRIMARY_TOPICS[category]?.[0] || category;
  return `created:>${since} stars:>${minStars} topic:${topic}`;
}

export async function fetchFreshRisingRepos(page = 1, daysAgo = 30, category = 'all'): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  const q = buildFreshRisingQuery(daysAgo, category);
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=20&page=${page}`;
  const key = `fresh_rising_${daysAgo}d_${category}_p${page}`;
  const { data, rateLimited } = await fetchGitHubJson<RawSearchResponse>(url, key, 1000 * 60 * 60 * 2);
  if (!data?.items) return { items: [], rateLimited };

  const all = data.items.filter(r => !r.private).map((r) => mapRawItem(r, true));
  const filtered = all.filter((item) => !PURE_DEV_LIB_RE.test(`${item.repo} ${item.description}`));
  return {
    rateLimited: false,
    items: (filtered.length >= 8 ? filtered : all).slice(0, 16),
  };
}

export const SURPRISE_THEMES: string[] = [
  'stars:>800 topic:desktop-app',
  'stars:>1500 topic:ai',
  'stars:>600 topic:game',
  'stars:>1000 topic:self-hosted',
  'stars:>1000 topic:productivity',
  'stars:>800 topic:video',
  'stars:>600 topic:chrome-extension',
  'stars:>3000 topic:awesome',
  'stars:>800 topic:privacy',
  'stars:>800 topic:ollama',
  'stars:>600 topic:audio',
  'stars:>800 topic:note-taking',
  'stars:>500 topic:open-source-game',
  'stars:>800 topic:macos-app',
  'stars:>600 topic:music-player',
  'stars:>500 topic:ebook',
  'stars:>1000 topic:android-app',
  'stars:>1000 topic:web-app',
  'stars:>1000 topic:tauri',
];

export async function fetchSurpriseBatch(batchIndex: number): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  const themeIdx = Math.abs(batchIndex) % SURPRISE_THEMES.length;
  const page = (Math.floor(Math.abs(batchIndex) / SURPRISE_THEMES.length) % 3) + 1;
  const q = SURPRISE_THEMES[themeIdx];
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=24&page=${page}`;
  const key = `surprise2_t${themeIdx}_p${page}`;
  const { data, rateLimited } = await fetchGitHubJson<RawSearchResponse>(url, key, 1000 * 60 * 60 * 2);
  if (!data?.items) return { items: [], rateLimited };

  const mapped = data.items.filter(r => !r.private).map((r) => mapRawItem(r, false));
  return {
    rateLimited: false,
    items: shuffleArray(mapped).slice(0, 18),
  };
}

export async function fetchAlternativesLiveRepos(page = 1, category = 'all'): Promise<{
  items: SearchResultCard[];
  rateLimited: boolean;
}> {
  let q = 'stars:>800 "open source alternative"';
  let ghPage = page;
  if (category !== 'all') {
    const pool = (CATEGORY_PRIMARY_TOPICS[category] || [category]).slice(0, 2);
    const topic = pool[(Math.max(1, page) - 1) % pool.length];
    ghPage = Math.floor((Math.max(1, page) - 1) / pool.length) + 1;
    q = `stars:>300 "open source alternative" topic:${topic}`;
  }
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&order=desc&per_page=18&page=${ghPage}`;
  const key = `alt_live_${category}_p${page}`;
  const { data, rateLimited } = await fetchGitHubJson<RawSearchResponse>(url, key, 1000 * 60 * 60 * 2);
  if (!data?.items) return { items: [], rateLimited };

  return {
    rateLimited: false,
    items: data.items.filter(r => !r.private).map((r) => mapRawItem(r, false)),
  };
}
