import type { GitHubPageKind, LocaleCode, ReadmeSection, ReadmeVariant, RepoSnapshot, SearchResultCard } from '../types';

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
  if (cjkHan >= 4 && jpKana === 0 && krHangul === 0 && cjkHan >= latin * 0.35) return 'zh';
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

const BOILERPLATE_SENTENCE_RE =
  /\b(disclaimer|no affiliation|not affiliated|trademark|limitation of liability|provided\s+["']?as is["']?|without warranty|copyright\s*©|all rights reserved|mit license|apache license|gnu general public)\b/i;

export function extractQuickSummarySnippets(sections: ReadmeSection[]): {
  highlights: string[];
  howToStart: string;
} {
  if (!sections || sections.length === 0) {
    return { highlights: [], howToStart: '' };
  }

  const ordered = [
    ...sections.filter((s) => s.category === 'features'),
    ...sections.filter((s) => s.category === 'intro'),
    ...sections.filter((s) => s.category !== 'features' && s.category !== 'intro'),
  ];

  const seen = new Set<string>();
  const cleanHighlights: string[] = [];
  const fallbackHighlights: string[] = [];

  for (const sec of ordered) {
    const parts = (sec.text || '')
      .split(/[\n•]|(?<=[.!?。！？])\s+/)
      .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter((s) => s.length >= 16 && s.length <= 160);

    for (const sentence of parts) {
      const key = sentence.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      if (fallbackHighlights.length < 3) {
        fallbackHighlights.push(sentence);
      }
      if (!BOILERPLATE_SENTENCE_RE.test(sentence) && cleanHighlights.length < 3) {
        cleanHighlights.push(sentence);
      }
    }
    if (cleanHighlights.length >= 3) break;
  }

  const installSec = sections.find((s) => s.category === 'install' || s.category === 'usage');
  const howToStart = installSec?.text.slice(0, 220).trim() || '';

  return {
    highlights: cleanHighlights.length > 0 ? cleanHighlights : fallbackHighlights,
    howToStart,
  };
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

const NON_README_DOC_RE = /(?:^|\/)(license|changelog|contributing|code_of_conduct|security|privacy|notice|authors)([._-].*)?\.(?:md|markdown)$/i;
const SAFE_DOC_PATH_RE = /^[A-Za-z0-9._\-\/]+\.(?:md|markdown)$/i;

const LOCALE_NATIVE_LABEL: Record<LocaleCode, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ja: '日本語',
  ko: '한국어',
  es: 'Español',
};

function inferReadmeLocale(filePath: string, linkText: string): LocaleCode | null {
  const text = (linkText || '').trim();
  const base = filePath.split('/').pop() || filePath;

  if (/繁體|繁体|正體|zh[-_]?tw|zh[-_]?hk|zh[-_]?hant/i.test(text)) return 'zh-TW';
  if (/简体|簡體|中文|汉语|漢語|zh[-_]?cn|zh[-_]?hans/i.test(text)) return 'zh-CN';
  if (/日本語|にほんご|japanese/i.test(text)) return 'ja';
  if (/한국어|조선말|korean/i.test(text)) return 'ko';
  if (/español|spanish|castellano/i.test(text)) return 'es';
  if (/^english$|\benglish\b/i.test(text)) return 'en';

  if (/(?:^|[-_.\/])(zh[-_]?tw|zh[-_]?hk|zh[-_]?hant|cht|tc)(?:[-_.]|\.(?:md|markdown)$)/i.test(filePath)) return 'zh-TW';
  if (/(?:^|[-_.\/])(zh[-_]?cn|zh[-_]?hans|zh|cn|chs|sc)(?:[-_.]|\.(?:md|markdown)$)/i.test(filePath)) return 'zh-CN';
  if (/(?:^|[-_.\/])(ja|jp|ja[-_]?jp)(?:[-_.]|\.(?:md|markdown)$)/i.test(filePath)) return 'ja';
  if (/(?:^|[-_.\/])(ko|kr|ko[-_]?kr)(?:[-_.]|\.(?:md|markdown)$)/i.test(filePath)) return 'ko';
  if (/(?:^|[-_.\/])(es|es[-_]?es)(?:[-_.]|\.(?:md|markdown)$)/i.test(filePath)) return 'es';
  if (/(?:^|[-_.\/])(en|en[-_]?us)(?:[-_.]|\.(?:md|markdown)$)/i.test(base)) return 'en';

  return null;
}

function parseSameRepoDocHref(
  rawHref: string,
  owner: string,
  repo: string
): { path: string; ref?: string } | null {
  const href = (rawHref || '').trim();
  if (!href || href.startsWith('#') || /^(mailto:|javascript:|data:)/i.test(href)) return null;

  const ownerL = owner.toLowerCase();
  const repoL = repo.toLowerCase();

  const validatePath = (p: string): string | null => {
    let decoded = p;
    try {
      decoded = decodeURIComponent(p);
    } catch {
      return null;
    }
    const clean = decoded.replace(/^\.\//, '').replace(/^\/+/, '').split(/[?#]/)[0];
    if (!clean || clean.includes('..') || clean.includes('\\')) return null;
    if (!SAFE_DOC_PATH_RE.test(clean)) return null;
    return clean;
  };

  if (/^https?:\/\//i.test(href)) {
    try {
      const u = new URL(href);
      if (u.hostname !== 'github.com') return null;
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts.length < 5) return null;
      if (parts[0].toLowerCase() !== ownerL || parts[1].toLowerCase() !== repoL) return null;
      if (parts[2] !== 'blob' && parts[2] !== 'raw') return null;
      const ref = decodeURIComponent(parts[3]);
      if (!/^[\w.\/-]+$/.test(ref) || ref.includes('..')) return null;
      const path = validatePath(parts.slice(4).join('/'));
      return path ? { path, ref } : null;
    } catch {
      return null;
    }
  }

  if (href.startsWith('/')) {
    const parts = href.split(/[?#]/)[0].split('/').filter(Boolean);
    if (parts.length >= 5 && parts[0].toLowerCase() === ownerL && parts[1].toLowerCase() === repoL && (parts[2] === 'blob' || parts[2] === 'raw')) {
      try {
        const ref = decodeURIComponent(parts[3]);
        if (!/^[\w.\/-]+$/.test(ref) || ref.includes('..')) return null;
        const path = validatePath(parts.slice(4).join('/'));
        return path ? { path, ref } : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  // Relative repo path like ./README_zh-CN.md or docs/README.ja.md
  const path = validatePath(href);
  return path ? { path } : null;
}

export function detectReadmeVariants(
  owner: string,
  repo: string,
  links: Array<{ href: string; text: string }>,
  fileNames: string[]
): ReadmeVariant[] {
  const candidates: Array<ReadmeVariant & { hasReadmeName: boolean; depth: number }> = [];

  const consider = (path: string, linkText: string, ref?: string) => {
    const base = path.split('/').pop() || path;
    const hasReadmeName = /readme/i.test(base);
    if (!hasReadmeName && NON_README_DOC_RE.test(path)) return;

    const locale = inferReadmeLocale(path, linkText);
    if (!locale) return;
    if (!hasReadmeName && !linkText.trim()) return;

    const cleanLabel = linkText.replace(/\s+/g, ' ').trim();
    const label =
      cleanLabel && cleanLabel.length <= 20 && !/^https?:/i.test(cleanLabel) && !cleanLabel.includes('/')
        ? cleanLabel
        : LOCALE_NATIVE_LABEL[locale];

    candidates.push({
      locale,
      label,
      path,
      ref,
      hasReadmeName,
      depth: path.split('/').length,
    });
  };

  for (const link of links) {
    const parsed = parseSameRepoDocHref(link.href, owner, repo);
    if (!parsed) continue;
    consider(parsed.path, link.text, parsed.ref);
  }

  for (const fname of fileNames) {
    if (!/^readme[-_.].*\.(?:md|markdown)$/i.test(fname)) continue;
    const clean = fname.trim();
    if (!SAFE_DOC_PATH_RE.test(clean) || clean.includes('..')) continue;
    consider(clean, '');
  }

  // Deduplicate by locale, preferring filenames containing "readme" and shallower paths
  const byLocale = new Map<LocaleCode, (typeof candidates)[number]>();
  for (const c of candidates) {
    const prev = byLocale.get(c.locale);
    if (!prev) {
      byLocale.set(c.locale, c);
      continue;
    }
    const better =
      (c.hasReadmeName && !prev.hasReadmeName) ||
      (c.hasReadmeName === prev.hasReadmeName && c.depth < prev.depth);
    if (better) byLocale.set(c.locale, c);
  }

  return Array.from(byLocale.values()).map(({ locale, label, path, ref }) => ({
    locale,
    label,
    path,
    ...(ref ? { ref } : {}),
  }));
}

export function parseReadmeHtmlToSections(html: string): {
  text: string;
  sections: ReadmeSection[];
  images: string[];
} {
  if (!html || typeof DOMParser === 'undefined') {
    return { text: '', sections: [], images: [] };
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const article = doc.querySelector('article.markdown-body') || doc.querySelector('article') || doc.body;
  return extractReadmeSections(article);
}

const LANG_SWITCHER_LINE_RE =
  /(?:\|\s*(?:english|简体|簡體|繁體|繁体|中文|日本語|한국어|español))|(?:(?:english|简体|簡體|繁體|繁体|中文|日本語|한국어|español)\s*\|)/i;
const PLATFORM_ONLY_LINE_RE =
  /^(?:macos|windows|linux|android|ios|web|desktop|release|license|version|stars|downloads|ci|build|\s|\/|\||,|·|[-–—])+$/i;

export function extractLocalizedOneLiner(sections: ReadmeSection[], targetLocale: LocaleCode): string {
  if (!sections || sections.length === 0) return '';

  const ordered = [
    ...sections.filter((s) => s.category === 'intro'),
    ...sections.filter((s) => s.category !== 'intro'),
  ];

  const matchLocale = (sentence: string): boolean => {
    const d = detectTextLanguageSimple(sentence);
    if (targetLocale === 'zh-CN' || targetLocale === 'zh-TW') return /[\u4e00-\u9fff]{4,}/.test(sentence);
    if (targetLocale === 'ja') return d === 'ja' || /[\u3040-\u30ff]{2,}/.test(sentence);
    if (targetLocale === 'ko') return d === 'ko' || /[\uac00-\ud7af]{2,}/.test(sentence);
    if (targetLocale === 'en') return d === 'en';
    if (targetLocale === 'es') return d === 'en' || d === 'es';
    return false;
  };

  let fallback = '';
  for (const sec of ordered) {
    const lines = (sec.text || '')
      .split(/[\n•]|(?<=[.!?。！？])\s+/)
      .map((s) => s.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter((s) => s.length >= 12 && s.length <= 180);

    for (const s of lines) {
      if (LANG_SWITCHER_LINE_RE.test(s)) continue;
      if (PLATFORM_ONLY_LINE_RE.test(s)) continue;
      if (BOILERPLATE_SENTENCE_RE.test(s)) continue;
      if (!fallback) fallback = s;
      if (matchLocale(s)) return s;
    }
  }
  return fallback;
}

const SAFE_HTML_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr', 'div', 'span', 'section', 'article', 'blockquote',
  'pre', 'code', 'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'a', 'img', 'picture', 'source',
  'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins', 'mark', 'sub', 'sup', 'kbd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'details', 'summary', 'figure', 'figcaption', 'video',
]);

const DROP_HTML_SELECTOR =
  'script, style, iframe, object, embed, form, input, button, textarea, select, link, meta, base, svg, template, noscript, a.anchor, a.octicon-link';

export function sanitizeDocUrl(
  rawUrl: string,
  owner: string,
  repo: string,
  kind: 'link' | 'media'
): string | null {
  const url = (rawUrl || '').trim();
  if (!url) return null;
  if (/^(javascript:|vbscript:|data:)/i.test(url)) return null;

  if (url.startsWith('#')) {
    return kind === 'link' ? url : null;
  }

  if (/^https?:\/\//i.test(url)) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  }

  if (url.startsWith('//')) {
    try {
      return new URL('https:' + url).toString();
    } catch {
      return null;
    }
  }

  if (url.startsWith('/')) {
    if (url.includes('..')) return null;
    return `https://github.com${url}`;
  }

  const clean = url.replace(/^\.\//, '');
  if (!clean || clean.includes('..') || clean.includes('\\')) return null;
  const safeOwner = encodeURIComponent(owner);
  const safeRepo = encodeURIComponent(repo);
  return kind === 'media'
    ? `https://github.com/${safeOwner}/${safeRepo}/raw/HEAD/${clean}`
    : `https://github.com/${safeOwner}/${safeRepo}/blob/HEAD/${clean}`;
}

export function sanitizeReadmeHtml(rawHtml: string, owner: string, repo: string): string {
  if (!rawHtml || typeof DOMParser === 'undefined') return '';
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  const root = doc.querySelector('article.markdown-body') || doc.querySelector('article') || doc.body;

  for (const el of Array.from(root.querySelectorAll(DROP_HTML_SELECTOR))) {
    el.remove();
  }

  const allElements = Array.from(root.querySelectorAll('*'));
  for (const el of allElements) {
    if (!el.isConnected) continue;
    const tag = el.tagName.toLowerCase();

    if (!SAFE_HTML_TAGS.has(tag)) {
      const parent = el.parentNode;
      if (parent) {
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
      }
      continue;
    }

    const attrs = Array.from(el.attributes);
    for (const attr of attrs) {
      const name = attr.name.toLowerCase();
      const val = attr.value;
      el.removeAttribute(attr.name);

      if (tag === 'a' && name === 'href') {
        const safe = sanitizeDocUrl(val, owner, repo, 'link');
        if (safe) {
          el.setAttribute('href', safe);
          el.setAttribute('target', '_blank');
          el.setAttribute('rel', 'noopener noreferrer');
        }
      } else if (tag === 'img') {
        if (name === 'src') {
          const safe = sanitizeDocUrl(val, owner, repo, 'media');
          if (safe) el.setAttribute('src', safe);
        } else if (name === 'alt' || name === 'title') {
          el.setAttribute(name, val);
        } else if ((name === 'width' || name === 'height') && /^\d{1,4}$/.test(val.trim())) {
          el.setAttribute(name, val.trim());
        }
      } else if (tag === 'source' && name === 'src') {
        const safe = sanitizeDocUrl(val, owner, repo, 'media');
        if (safe) el.setAttribute('src', safe);
      } else if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan') && /^\d{1,3}$/.test(val.trim())) {
        el.setAttribute(name, val.trim());
      } else if ((tag === 'td' || tag === 'th' || tag === 'div' || tag === 'p' || /^h[1-6]$/.test(tag)) && name === 'align' && /^(left|center|right)$/i.test(val.trim())) {
        el.setAttribute('align', val.trim().toLowerCase());
      } else if (tag === 'details' && name === 'open') {
        el.setAttribute('open', '');
      } else if (tag === 'video') {
        if (name === 'src' || name === 'poster') {
          const safe = sanitizeDocUrl(val, owner, repo, 'media');
          if (safe) el.setAttribute(name, safe);
        } else if (name === 'controls' || name === 'muted' || name === 'playsinline') {
          el.setAttribute(name, '');
        }
      }
    }

    if (tag === 'img') {
      if (!el.getAttribute('src')) {
        el.remove();
      } else {
        el.setAttribute('loading', 'lazy');
      }
    }
  }

  return root.innerHTML;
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
  const readmeLinks = readmeArticle
    ? Array.from(readmeArticle.querySelectorAll('a[href]')).map((a) => ({
        href: a.getAttribute('href') || '',
        text: (a.textContent || '').trim(),
      }))
    : [];
  const readmeVariants = detectReadmeVariants(owner, repo, readmeLinks, fileNames);
  const readmeHtml = readmeArticle ? sanitizeReadmeHtml(readmeArticle.innerHTML, owner, repo) : '';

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
    readmeHtml,
    readmeSections,
    readmeVariants,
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
