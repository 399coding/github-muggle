import type { GitHubPageKind, ReadmeSection, RepoSnapshot, SearchResultCard } from '../types';

const RESERVED_ROOT_SEGMENTS = new Set([
  '',
  'explore',
  'topics',
  'trending',
  'collections',
  'events',
  'sponsors',
  'marketplace',
  'pricing',
  'features',
  'enterprise',
  'team',
  'security',
  'solutions',
  'resources',
  'search',
  'settings',
  'notifications',
  'issues',
  'pulls',
  'codespaces',
  'copilot',
  'login',
  'signup',
  'join',
  'logout',
  'orgs',
  'organizations',
  'apps',
  'about',
  'contact',
  'site',
  'customer-stories',
  'readme',
  'new',
  'stars',
  'dashboard',
  'feed',
]);

const NON_REPO_SUBPAGES = new Set(['stars', 'repositories', 'projects', 'packages', 'followers', 'following']);

export function detectGitHubPageKind(urlStr: string): {
  kind: GitHubPageKind;
  owner?: string;
  repo?: string;
} {
  try {
    const url = new URL(urlStr);
    if (url.hostname !== 'github.com') return { kind: 'other' };
    const segments = url.pathname.split('/').filter(Boolean);

    if (segments.length === 0 || segments[0] === 'dashboard' || segments[0] === 'feed') {
      return { kind: 'home' };
    }
    if (segments[0] === 'search') {
      return { kind: 'search' };
    }
    if (segments[0] === 'trending' || (segments[0] === 'explore' && segments.length <= 1)) {
      return { kind: 'trending' };
    }
    if (segments.length >= 2 && !RESERVED_ROOT_SEGMENTS.has(segments[0].toLowerCase())) {
      const second = segments[1].toLowerCase();
      if (!NON_REPO_SUBPAGES.has(second)) {
        // Support root repo page or sub-views (issues, releases, tree, etc.)
        return { kind: 'repo', owner: segments[0], repo: segments[1] };
      }
    }
    return { kind: 'other' };
  } catch {
    return { kind: 'other' };
  }
}

export function detectTextLanguageSimple(text: string): string {
  const sample = (text || '').slice(0, 1500);
  if (!sample.trim()) return 'en';

  const cjkHan = (sample.match(/[\u4e00-\u9fff]/g) || []).length;
  const jpKana = (sample.match(/[\u3040-\u30ff]/g) || []).length;
  const krHangul = (sample.match(/[\uac00-\ud7af]/g) || []).length;
  const cyrillic = (sample.match(/[\u0400-\u04ff]/g) || []).length;
  const latin = (sample.match(/[a-zA-Z]/g) || []).length;

  if (jpKana > 12) return 'ja';
  if (krHangul > 12) return 'ko';
  if (cjkHan > 20 && cjkHan >= latin * 0.18) return 'zh';
  if (cyrillic > 25) return 'ru';
  return 'en';
}

function parseHumanNumber(raw: string): number {
  const text = (raw || '').trim().replace(/,/g, '').toLowerCase();
  if (!text) return 0;
  const match = text.match(/([\d.]+)\s*([km])?/);
  if (!match) return 0;
  const val = parseFloat(match[1]);
  if (match[2] === 'm') return Math.round(val * 1_000_000);
  if (match[2] === 'k') return Math.round(val * 1_000);
  return Math.round(val);
}

const BADGE_URL_RE =
  /(shields\.io|img\.shields|badgen\.net|badge\.fury|codecov\.io|coveralls\.io|travis-ci|circleci\.com|github\.com\/.*\/workflows\/.*badge|github\.com\/.*\/actions\/workflows|david-dm\.org|snyk\.io|sonarcloud\.io|star-history|contrib\.rocks|opencollective\.com|buymeacoffee|ko-fi|patreon|paypal|sponsors|visitor-badge|komarev\.com|hits\.seeyoufarm|vercel\.com\/button|netlify\.com\/img\/deploy|codesandbox\.io\/static\/img\/play|gitpod\.io\/button|colab\.research\.google\.com\/assets\/colab-badge|huggingface\.co\/datasets\/huggingface\/badges)/i;

function isLikelyScreenshot(img: HTMLImageElement): boolean {
  const src = img.getAttribute('src') || img.src || '';
  if (!src || src.startsWith('data:')) return false;
  if (BADGE_URL_RE.test(src)) return false;
  if (/\.svg(\?|$)/i.test(src) && !/screenshot|preview|demo|banner/i.test(src)) return false;

  const alt = (img.getAttribute('alt') || '').toLowerCase();
  if (/(badge|license|build|status|stars|forks|version|downloads|sponsor|donate|discord|twitter|ci\b)/i.test(alt)) {
    return false;
  }

  // Check explicit width/height attributes or natural dimensions
  const attrW = parseInt(img.getAttribute('width') || '0', 10);
  const attrH = parseInt(img.getAttribute('height') || '0', 10);
  if ((attrW > 0 && attrW < 140) || (attrH > 0 && attrH < 80)) return false;
  if (img.naturalWidth > 0 && (img.naturalWidth < 180 || img.naturalHeight < 90)) return false;
  // Filter super flat wide strips (usually custom badges)
  if (img.naturalWidth > 0 && img.naturalHeight > 0 && img.naturalWidth / img.naturalHeight > 5.5) {
    return false;
  }
  return true;
}

function categorizeHeading(heading: string): ReadmeSection['category'] {
  const h = heading.toLowerCase();
  if (/(install|download|getting started|quick start|setup|deployment|安装|下载|快速开始|部署|導入|설치|instalaci)/i.test(h)) {
    return 'install';
  }
  if (/(feature|highlight|why|what|capability|特点|特性|亮点|功能|機能|특징|caracter)/i.test(h)) {
    return 'features';
  }
  if (/(usage|how to use|guide|example|tutorial|使用|用法|教程|使い方|사용법|uso)/i.test(h)) {
    return 'usage';
  }
  return 'other';
}

function extractReadmeSections(article: Element | null): { text: string; sections: ReadmeSection[]; images: string[] } {
  if (!article) return { text: '', sections: [], images: [] };

  // Extract clean screenshots/GIFs
  const imgs = Array.from(article.querySelectorAll('img'));
  const seenSrc = new Set<string>();
  const images: string[] = [];
  for (const img of imgs) {
    const src = img.src || img.getAttribute('src') || '';
    if (!src || seenSrc.has(src)) continue;
    if (isLikelyScreenshot(img)) {
      seenSrc.add(src);
      images.push(src);
      if (images.length >= 10) break;
    }
  }

  // Extract structured sections by heading
  const sections: ReadmeSection[] = [];
  let currentHeading = 'Introduction';
  let currentLevel = 1;
  let currentCat: ReadmeSection['category'] = 'intro';
  let buffer: string[] = [];

  const flush = () => {
    const joined = buffer.join('\n').replace(/\n{3,}/g, '\n\n').trim();
    if (joined.length > 15) {
      sections.push({
        id: `sec-${sections.length}`,
        heading: currentHeading,
        level: currentLevel,
        text: joined.slice(0, 2600),
        category: currentCat,
      });
    }
    buffer = [];
  };

  const children = Array.from(article.children);
  for (const el of children) {
    const tag = el.tagName.toLowerCase();
    const headingEl = /^h[1-3]$/.test(tag) ? el : el.querySelector(':scope > h1, :scope > h2, :scope > h3');
    if (headingEl) {
      flush();
      const title = (headingEl.textContent || '').replace(/\s+/g, ' ').trim();
      currentHeading = title || 'Section';
      currentLevel = parseInt(headingEl.tagName.slice(1), 10) || 2;
      currentCat = sections.length === 0 && currentLevel === 1 ? 'intro' : categorizeHeading(currentHeading);
      continue;
    }

    // Skip giant raw code/badge clutter for cleaner beginner reading
    if (tag === 'pre') {
      const code = (el.textContent || '').trim();
      if (code.length > 0 && code.length < 240) {
        buffer.push('` ' + code.replace(/\s+/g, ' ') + ' `');
      }
      continue;
    }

    const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
    if (txt && txt.length > 2) {
      buffer.push(txt);
    }
  }
  flush();

  const fullText = sections.map((s) => `${s.heading}\n${s.text}`).join('\n\n').slice(0, 9000);
  return { text: fullText, sections: sections.slice(0, 14), images };
}

export function scrapeRepoFromDOM(owner: string, repo: string): RepoSnapshot {
  const fullName = `${owner}/${repo}`;
  const url = `https://github.com/${fullName}`;

  // Description from About sidebar
  const aboutDesc =
    document.querySelector('.BorderGrid-cell p.f4.my-3')?.textContent?.trim() ||
    document.querySelector('meta[name="description"]')?.getAttribute('content')?.replace(/\s*-\s*GitHub.*$/i, '').trim() ||
    '';

  // Homepage link
  const homepageLink =
    (document.querySelector('.BorderGrid-cell a[role="link"][href^="http"]:not([href*="github.com"])') as HTMLAnchorElement | null)
      ?.href ||
    (document.querySelector('.Layout-sidebar a.text-bold[href^="http"]:not([href*="github.com"])') as HTMLAnchorElement | null)
      ?.href ||
    '';

  // Stars
  const starEl =
    document.querySelector('#repo-stars-counter-star') ||
    document.querySelector('a[href$="/stargazers"] strong') ||
    document.querySelector('a[href$="/stargazers"] .Counter');
  const stars = parseHumanNumber(starEl?.getAttribute('title') || starEl?.textContent || '0');

  // Forks
  const forkEl =
    document.querySelector('#repo-network-counter') ||
    document.querySelector('a[href$="/forks"] strong');
  const forks = parseHumanNumber(forkEl?.getAttribute('title') || forkEl?.textContent || '0');

  // Topics
  const topics = Array.from(document.querySelectorAll('a.topic-tag'))
    .map((el) => (el.textContent || '').trim())
    .filter(Boolean);

  // License
  const licenseLink = Array.from(document.querySelectorAll('.BorderGrid-cell a')).find((a) =>
    /license/i.test(a.textContent || '')
  );
  const license = (licenseLink?.textContent || '').replace(/license/i, '').trim();

  // Primary Language
  const langEl = document.querySelector('.BorderGrid-cell a[href*="search?l="] span.color-fg-default');
  const language = (langEl?.textContent || '').trim();

  // Archived banner
  const isArchived = !!document.querySelector('.flash-warn')?.textContent?.toLowerCase().includes('archived');

  // Last updated relative-time
  const timeEl = document.querySelector('relative-time');
  const lastUpdated = timeEl?.getAttribute('datetime') || '';

  // Releases sidebar link
  const releaseAnchor = document.querySelector(
    `.BorderGrid-cell a[href*="/${owner}/${repo}/releases"]`
  ) as HTMLAnchorElement | null;
  const releaseTagEl = document.querySelector(
    `.BorderGrid-cell a[href*="/${owner}/${repo}/releases/tag/"] span.css-truncate-target`
  );
  const latestReleaseTag = (releaseTagEl?.textContent || '').trim();
  const latestReleaseUrl = releaseAnchor?.href || `${url}/releases`;
  const hasReleasesLink = !!releaseAnchor && !/no releases published/i.test(document.body.innerText.slice(0, 12000));

  // Avatar
  const avatarUrl = `https://github.com/${owner}.png?size=128`;

  // Top-level filenames
  const fileNames = Array.from(
    document.querySelectorAll('[aria-labelledby="files"] a.Link--primary, table.Box-sc-g0xbh4-0 a.Link--primary, .react-directory-truncate a')
  )
    .map((el) => (el.textContent || '').trim())
    .filter(Boolean)
    .slice(0, 40);

  // README
  const readmeArticle =
    document.querySelector('#readme article.markdown-body') ||
    document.querySelector('article.markdown-body');
  const { text: readmeText, sections: readmeSections, images: galleryImages } = extractReadmeSections(readmeArticle);

  const detectedLanguage = detectTextLanguageSimple(`${aboutDesc}\n${readmeText}`);

  return {
    owner,
    repo,
    fullName,
    url,
    avatarUrl,
    description: aboutDesc,
    homepage: homepageLink,
    stars,
    forks,
    language,
    license,
    topics,
    isArchived,
    lastUpdated,
    hasReleasesLink: hasReleasesLink || !!latestReleaseTag,
    latestReleaseTag,
    latestReleaseUrl,
    readmeText,
    readmeSections,
    galleryImages,
    fileNames,
    detectedLanguage,
  };
}

export function scrapeListFromDOM(kind: 'search' | 'trending'): SearchResultCard[] {
  const results: SearchResultCard[] = [];

  if (kind === 'trending') {
    const rows = Array.from(document.querySelectorAll('article.Box-row'));
    for (const row of rows) {
      const link = row.querySelector('h2 a') as HTMLAnchorElement | null;
      if (!link) continue;
      const parts = link.getAttribute('href')?.split('/').filter(Boolean) || [];
      if (parts.length < 2) continue;
      const [owner, repo] = parts;
      const description = (row.querySelector('p')?.textContent || '').trim();
      const lang = (row.querySelector('[itemprop="programmingLanguage"]')?.textContent || '').trim();
      const starAnchor = row.querySelector('a[href$="/stargazers"]');
      const stars = parseHumanNumber(starAnchor?.textContent || '0');
      results.push({
        fullName: `${owner}/${repo}`,
        owner,
        repo,
        url: `https://github.com/${owner}/${repo}`,
        description,
        stars,
        language: lang,
        updatedAt: new Date().toISOString(),
        topics: [],
      });
    }
    return results;
  }

  // GitHub Search results page
  const searchItems = Array.from(
    document.querySelectorAll('[data-testid="results-list"] > div, .repo-list-item')
  );
  for (const item of searchItems) {
    const link = item.querySelector('a[href^="/"]') as HTMLAnchorElement | null;
    if (!link) continue;
    const href = link.getAttribute('href') || '';
    const parts = href.split('/').filter(Boolean);
    if (parts.length !== 2) continue;
    const [owner, repo] = parts;
    const descEl = item.querySelector('span[class*="Text"], p');
    const description = (descEl?.textContent || '').trim();
    const starEl = item.querySelector('a[href$="/stargazers"]');
    const stars = parseHumanNumber(starEl?.textContent || '0');
    const topics = Array.from(item.querySelectorAll('a[href*="topic:"], a.topic-tag')).map((el) =>
      (el.textContent || '').trim()
    );
    results.push({
      fullName: `${owner}/${repo}`,
      owner,
      repo,
      url: `https://github.com/${owner}/${repo}`,
      description,
      stars,
      language: '',
      updatedAt: '',
      topics,
    });
  }

  return results;
}
