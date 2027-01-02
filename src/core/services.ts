import type { BYOKConfig } from '../types';

export const translationOrigins = ['https://translate.googleapis.com/*', 'https://api.mymemory.translated.net/*'];
export const modelOrigins: Record<BYOKConfig['provider'], string> = {
  siliconflow: 'https://api.siliconflow.cn/*',
  zhipu: 'https://open.bigmodel.cn/*',
  deepseek: 'https://api.deepseek.com/*',
  gemini: 'https://generativelanguage.googleapis.com/*',
  groq: 'https://api.groq.com/*',
  openrouter: 'https://openrouter.ai/*',
  ollama: 'http://localhost/*',
};

export function localModelUrl(raw: string): string | null {
  try {
    const url = new URL(raw || 'http://localhost:11434');
    if (url.protocol !== 'http:' || url.hostname !== 'localhost' || url.username ||
        url.password || url.search || url.hash || url.pathname !== '/') return null;
    return url.origin + '/v1/chat/completions';
  } catch { return null; }
}

const verifiedPublicRepos = new Set<string>();

export function markVerifiedPublicRepo(fullName: string): void {
  const clean = (fullName || '').trim().toLowerCase();
  if (/^[\w.-]+\/[\w.-]+$/.test(clean)) {
    verifiedPublicRepos.add(clean);
  }
}

export function resetVerifiedPublicRepos(): void {
  verifiedPublicRepos.clear();
}

// A missing or stale GitHub visibility tag is not proof of a public project.
export function allowExternalText(): boolean {
  if (typeof document === 'undefined') return false;
  if (location.protocol === 'chrome-extension:') return true;
  if (location.origin !== 'https://github.com') return false;

  const segments = location.pathname.split('/').filter(Boolean);
  if (segments.length >= 1 && ['search', 'trending', 'explore'].includes(segments[0].toLowerCase())) {
    return true;
  }

  if (segments.length < 2) return false;
  const nwoFromPath = `${segments[0]}/${segments[1]}`.toLowerCase();

  const meta = (key: string) =>
    document.head?.querySelector<HTMLMetaElement>(
      'meta[name="octolytics-dimension-repository_' + key + '"]'
    )?.content;

  const metaNwo = meta('nwo')?.toLowerCase();
  const metaPublic = meta('public');
  if (metaNwo && metaNwo === nwoFromPath) {
    if (metaPublic === 'true') return true;
    if (metaPublic === 'false') return false;
  }

  if (verifiedPublicRepos.has(nwoFromPath)) {
    return true;
  }

  // Fallback for modern GitHub DOM / Turbo navigations where octolytics meta tags may be absent or stale
  if (typeof document.querySelector === 'function') {
    const header = document.querySelector('#repository-container-header');
    if (header && !header.querySelector('.octicon-lock')) {
      const repoLinks = Array.from(header.querySelectorAll('a[href]'));
      const matchesRepo = repoLinks.some((a) => {
        const raw = (a.getAttribute('href') || '').trim();
        let pathPart = raw;
        if (/^https?:\/\//i.test(raw)) {
          try {
            const u = new URL(raw);
            if (u.hostname !== 'github.com') return false;
            pathPart = u.pathname;
          } catch {
            return false;
          }
        }
        const href = pathPart.split(/[?#]/)[0].replace(/\/+$/, '').toLowerCase();
        return href === `/${nwoFromPath}`;
      });
      if (matchesRepo) {
        const labels = Array.from(header.querySelectorAll('.Label, .Label--secondary, [class*="Label"]'));
        const hasPrivateLabel = labels.some((el) => {
          const txt = (el.textContent || '').trim().toLowerCase();
          return txt === 'private' || txt === 'internal' || txt === '私有';
        });
        if (hasPrivateLabel) return false;
        const isPublic = labels.some((el) => {
          const txt = (el.textContent || '').trim().toLowerCase();
          return txt === 'public' || txt === 'public template' || txt === 'public archive' || txt === '公开';
        });
        if (isPublic) return true;
      }
    }
  }

  return false;
}

export function safeSendRuntimeMessage(message: unknown): boolean {
  if (typeof chrome === 'undefined' || !chrome.runtime?.id || !chrome.runtime?.sendMessage) {
    return false;
  }
  try {
    const res = chrome.runtime.sendMessage(message) as Promise<unknown> | undefined;
    if (res && typeof res.catch === 'function') {
      res.catch(() => undefined);
    }
    return true;
  } catch {
    return false;
  }
}

