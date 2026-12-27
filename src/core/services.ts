import type { BYOKConfig } from '../types';

export const translationOrigins = ['https://translate.googleapis.com/*', 'https://api.mymemory.translated.net/*'];
export const modelOrigins: Record<BYOKConfig['provider'], string> = {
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

// A missing or stale GitHub visibility tag is not proof of a public project.
export function allowExternalText(): boolean {
  if (typeof document === 'undefined') return false;
  if (location.protocol === 'chrome-extension:') return true;
  const meta = (key: string) => document.head.querySelector<HTMLMetaElement>(
    'meta[name="octolytics-dimension-repository_' + key + '"]'
  )?.content;
  return location.origin === 'https://github.com' && meta('public') === 'true' &&
    meta('nwo')?.toLowerCase() === location.pathname.split('/').slice(1,3).join('/').toLowerCase();
}

