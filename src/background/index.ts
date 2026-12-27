import { callBYOKLLM } from './model';
import { translationOrigins } from '../core/services';
import type { AppSettings } from '../types';

async function currentSettings(): Promise<AppSettings | undefined> {
  return (await chrome.storage.local.get('muggle_settings_v1')).muggle_settings_v1;
}

// Manifest V3 Background Service Worker for GitHub Muggle
// Handles cross-origin free translation fallback, GitHub public API fetches, and Hub tab routing.

function splitChunks(text: string, maxLen = 1200): string[] {
  if (text.length <= maxLen) return [text];
  const chunks: string[] = [];
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i += maxLen) chunks.push(chars.slice(i, i + maxLen).join(''));
  return chunks;
}

async function translateViaGoogleGtx(text: string, targetLang: string): Promise<string | null> {
  const chunks = splitChunks(text, 1200);
  const out: string[] = [];

  for (const chunk of chunks) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
      targetLang
    )}&dt=t&q=${encodeURIComponent(chunk)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(url, { signal: controller.signal, credentials: 'omit', redirect: 'error' });
      clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
      const piece = data[0].map((seg: unknown[]) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('');
      out.push(piece);
    } catch {
      clearTimeout(timer);
      return null;
    }
  }

  return out.join('').trim() || null;
}

async function translateViaMyMemory(text: string, targetLang: string): Promise<string | null> {
  if (new TextEncoder().encode(text).length > 480) return null;
  const trimmed = text; // MyMemory free query limit ~500 chars
  const pair = `en|${targetLang}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(trimmed)}&langpair=${encodeURIComponent(
    pair
  )}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { signal: controller.signal, credentials: 'omit', redirect: 'error' });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    const translated = data?.responseData?.translatedText;
    if (typeof translated === 'string' && translated.trim() && !/MYMEMORY WARNING/i.test(translated)) {
      return translated.trim();
    }
    return null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function handleFreeTranslate(text: string, targetLang: string): Promise<{ ok: boolean; translated?: string }> {
  if (!(await currentSettings())?.webTranslation || !(await chrome.permissions.contains({origins: translationOrigins}))) return {ok:false};
  const gtx = await translateViaGoogleGtx(text, targetLang);
  if (gtx) return { ok: true, translated: gtx };

  const mm = await translateViaMyMemory(text, targetLang);
  if (mm) return { ok: true, translated: mm };

  return { ok: false };
}

async function handleGitHubFetch(
  url: string
): Promise<{ ok: boolean; data?: unknown; rateLimited?: boolean; error?: string }> {
  try {
    const parsed = new URL(url);
    if (parsed.origin !== 'https://api.github.com' || parsed.username || parsed.password ||
        !/^\/(?:search\/repositories|repos\/[\w.-]+\/[\w.-]+(?:\/releases(?:\/latest)?|\/issues)?)$/.test(parsed.pathname)) {
      return { ok: false, error: 'Blocked non-GitHub host' };
    }
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
    };
    const token = (await currentSettings())?.githubToken?.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(10000), credentials: 'omit', redirect: 'error' });
    if (res.status === 403 || res.status === 429) {
      return { ok: false, rateLimited: true };
    }
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

async function openOrFocusHub(tabParam?: string): Promise<void> {
  const baseUrl = chrome.runtime.getURL('hub.html');
  const fullUrl = tabParam ? `${baseUrl}#${tabParam}` : baseUrl;
  const existing = (await chrome.tabs.query({})).filter(tab => tab.url?.split('#')[0] === baseUrl);
  if (existing.length > 0 && existing[0].id !== undefined) {
    await chrome.tabs.update(existing[0].id, { active: true, url: fullUrl });
    if (existing[0].windowId !== undefined) {
      await chrome.windows.update(existing[0].windowId, { focused: true });
    }
  } else {
    await chrome.tabs.create({ url: fullUrl });
  }
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'MUGGLE_SUMMARY') {
    currentSettings().then(s => s?.byok?.enabled && message.provider === s.byok.provider
      ? callBYOKLLM(String(message.prompt || '').slice(0, 6000), s.byok) : null)
      .then(sendResponse).catch(() => sendResponse(null));
    return true;
  }

  if (message.type === 'MUGGLE_FREE_TRANSLATE') {
    handleFreeTranslate(String(message.text || ''), String(message.targetLang || 'zh-CN'))
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'MUGGLE_FETCH_GITHUB') {
    handleGitHubFetch(String(message.url || ''))
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'MUGGLE_OPEN_HUB') {
    openOrFocusHub(message.tab ? String(message.tab) : undefined)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }

  if (message.type === 'MUGGLE_OPEN_URL') {
    const url = String(message.url || '');
    if (url.startsWith('https://')) {
      chrome.tabs
        .create({ url })
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
      return true;
    }
  }

  return false;
});
