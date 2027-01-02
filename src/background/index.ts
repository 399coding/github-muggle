import { callBYOKChatJson, callBYOKLLM, callBYOKLLMDetail, testBYOKLLM, translateWithBYOKLLM } from './model';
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

let googleBlockedUntil = 0;

async function translateViaGoogleGtx(text: string, targetLang: string): Promise<string | null> {
  if (Date.now() < googleBlockedUntil) return null;
  const chunks = splitChunks(text, 1200);
  const out: string[] = [];

  for (const chunk of chunks) {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
      targetLang
    )}&dt=t&q=${encodeURIComponent(chunk)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    try {
      const res = await fetch(url, { signal: controller.signal, credentials: 'omit', redirect: 'error' });
      clearTimeout(timer);
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
      googleBlockedUntil = 0;
      const piece = data[0].map((seg: unknown[]) => (Array.isArray(seg) ? String(seg[0] || '') : '')).join('');
      out.push(piece);
    } catch {
      clearTimeout(timer);
      googleBlockedUntil = Date.now() + 3 * 60_000;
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
  const timer = setTimeout(() => controller.abort(), 3500);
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
  const settings = await currentSettings();
  const enabled = settings?.webTranslation ?? true;
  if (!enabled || !(await chrome.permissions.contains({ origins: translationOrigins }))) return { ok: false };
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

async function handleVerifyGitHubToken(): Promise<{
  ok: boolean;
  limit?: number;
  remaining?: number;
  authenticated?: boolean;
  invalid?: boolean;
  error?: string;
}> {
  try {
    const token = (await currentSettings())?.githubToken?.trim() || '';
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch('https://api.github.com/rate_limit', {
      headers,
      signal: AbortSignal.timeout(10000),
      credentials: 'omit',
      redirect: 'error',
    });
    if (res.status === 401) {
      return { ok: false, invalid: true };
    }
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    const core = data?.resources?.core || data?.rate;
    const limit = typeof core?.limit === 'number' ? core.limit : undefined;
    const remaining = typeof core?.remaining === 'number' ? core.remaining : undefined;
    return { ok: true, limit, remaining, authenticated: !!token };
  } catch {
    return { ok: false, error: 'Network error' };
  }
}

async function handleFetchReadmeDoc(
  owner: string,
  repo: string,
  filePath: string,
  ref?: string
): Promise<{ ok: boolean; html?: string; rateLimited?: boolean; error?: string }> {
  try {
    if (!/^[\w.-]+$/.test(owner) || !/^[\w.-]+$/.test(repo)) {
      return { ok: false, error: 'Invalid repository' };
    }
    const cleanPath = String(filePath || '').replace(/^\.\//, '');
    if (
      !cleanPath ||
      cleanPath.startsWith('/') ||
      cleanPath.includes('..') ||
      !/^[A-Za-z0-9._\-\/]+\.(?:md|markdown)$/i.test(cleanPath)
    ) {
      return { ok: false, error: 'Invalid document path' };
    }
    let query = '';
    if (ref) {
      if (!/^[\w.\/-]+$/.test(ref) || ref.includes('..')) {
        return { ok: false, error: 'Invalid ref' };
      }
      query = `?ref=${encodeURIComponent(ref)}`;
    }
    const encodedPath = cleanPath.split('/').map(encodeURIComponent).join('/');
    const url = `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}${query}`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github.html+json',
    };
    const token = (await currentSettings())?.githubToken?.trim();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(10000),
      credentials: 'omit',
      redirect: 'error',
    });
    if (res.status === 403 || res.status === 429) {
      return { ok: false, rateLimited: true };
    }
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const html = (await res.text()).slice(0, 500_000);
    return { ok: true, html };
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

chrome.runtime?.onInstalled?.addListener(() => {
  chrome.storage.local
    .get('muggle_settings_v1')
    .then((res) => {
      const saved = res?.muggle_settings_v1 as AppSettings | undefined;
      if (saved && saved.webTranslation === false && !saved.webTranslationUserSet) {
        return chrome.storage.local.set({
          muggle_settings_v1: { ...saved, webTranslation: true },
        });
      }
    })
    .catch(() => undefined);
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'MUGGLE_SUMMARY') {
    currentSettings().then(s => s?.byok?.enabled && message.provider === s.byok.provider
      ? callBYOKLLM(String(message.prompt || '').slice(0, 6000), s.byok) : null)
      .then(sendResponse).catch(() => sendResponse(null));
    return true;
  }

  if (message.type === 'MUGGLE_SUMMARY_DETAIL') {
    currentSettings()
      .then((s) =>
        s?.byok?.enabled && message.provider === s.byok.provider
          ? callBYOKLLMDetail(String(message.prompt || '').slice(0, 6000), s.byok)
          : { ok: false, error: 'Not enabled' }
      )
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: 'Request failed' }));
    return true;
  }

  if (message.type === 'MUGGLE_AI_TRANSLATE') {
    currentSettings()
      .then((s) =>
        s?.byok?.enabled && message.provider === s.byok.provider
          ? translateWithBYOKLLM(
              String(message.text || '').slice(0, 3500),
              String(message.targetLangName || 'Chinese'),
              s.byok
            )
          : { ok: false, error: 'Not enabled' }
      )
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: 'Request failed' }));
    return true;
  }

  if (message.type === 'MUGGLE_AI_CHAT') {
    currentSettings()
      .then((s) =>
        s?.byok?.enabled && message.provider === s.byok.provider
          ? callBYOKChatJson(
              String(message.systemPrompt || '').slice(0, 2000),
              String(message.userPrompt || '').slice(0, 8000),
              s.byok,
              Boolean(message.enableWebSearch)
            )
          : { ok: false, error: 'Not enabled' }
      )
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: 'Request failed' }));
    return true;
  }

  if (message.type === 'MUGGLE_TEST_AI') {
    currentSettings()
      .then((s) =>
        s?.byok?.enabled && message.provider === s.byok.provider
          ? testBYOKLLM(s.byok)
          : { ok: false, error: 'Not enabled' }
      )
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: 'Request failed' }));
    return true;
  }

  if (message.type === 'MUGGLE_VERIFY_GITHUB_TOKEN') {
    handleVerifyGitHubToken()
      .then(sendResponse)
      .catch(() => sendResponse({ ok: false, error: 'Request failed' }));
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

  if (message.type === 'MUGGLE_FETCH_README_DOC') {
    handleFetchReadmeDoc(
      String(message.owner || ''),
      String(message.repo || ''),
      String(message.path || ''),
      message.ref ? String(message.ref) : undefined
    )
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
