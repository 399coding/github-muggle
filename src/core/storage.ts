import type { AppSettings, BookmarkItem } from '../types';
import { detectBrowserLocale } from '../i18n';

const SETTINGS_KEY = 'muggle_settings_v1';
const BOOKMARKS_KEY = 'muggle_bookmarks_v1';
const CACHE_PREFIX = 'muggle_cache_';
const MAX_CACHE_ENTRIES = 120;

export function getDefaultSettings(): AppSettings {
  const locale = detectBrowserLocale();
  return {
    locale,
    autoTransform: false,
    showFloatingButton: true,
    bilingualMode: true,
    theme: 'auto',
    webTranslation: false,
    downloadMirror: 'direct',
    customMirrorUrl: '',
    githubToken: '',
    byok: {
      enabled: false,
      provider: 'gemini',
      apiKey: '',
      model: 'gemini-2.5-flash',
      ollamaUrl: 'http://localhost:11434',
    },
  };
}

function hasChromeStorage(): boolean {
  return typeof chrome !== 'undefined' && !!chrome.storage?.local;
}

export async function loadSettings(): Promise<AppSettings> {
  const defaults = getDefaultSettings();
  if (!hasChromeStorage()) return defaults;
  try {
    const res = await chrome.storage.local.get(SETTINGS_KEY);
    const saved = res[SETTINGS_KEY] as Partial<AppSettings> | undefined;
    if (!saved) return defaults;
    return {
      ...defaults,
      ...saved,
      // Earlier Chinese installs auto-selected a proxy. Require a fresh choice.
      ...(saved.webTranslation === undefined ? {downloadMirror: 'direct' as const} : {}),
      byok: {
        ...defaults.byok,
        ...(saved.byok || {}),
        ...(saved.webTranslation === undefined ? {enabled:false} : {}),
      },
    };
  } catch {
    return defaults;
  }
}

let pendingWrite: Promise<unknown> = Promise.resolve();

export function saveSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const op = pendingWrite.then(() => persistSettings(partial));
  pendingWrite = op.catch(() => undefined);
  return op;
}

async function persistSettings(partial: Partial<AppSettings>): Promise<AppSettings> {
  const current = await loadSettings();
  const next: AppSettings = {
    ...current,
    ...partial,
    byok: {
      ...current.byok,
      ...(partial.byok || {}),
    },
  };
  if (next.byok.provider !== current.byok.provider) {
    next.byok.apiKey = '';
    next.byok.enabled = false;
  }
  if (hasChromeStorage()) {
    await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  }
  return next;
}

export async function loadBookmarks(): Promise<BookmarkItem[]> {
  if (!hasChromeStorage()) return [];
  try {
    const res = await chrome.storage.local.get(BOOKMARKS_KEY);
    return Array.isArray(res[BOOKMARKS_KEY]) ? res[BOOKMARKS_KEY] : [];
  } catch {
    return [];
  }
}

export async function saveBookmarks(items: BookmarkItem[]): Promise<void> {
  if (!hasChromeStorage()) return;
  await chrome.storage.local.set({ [BOOKMARKS_KEY]: items });
}

export async function toggleBookmark(item: Omit<BookmarkItem, 'savedAt'>): Promise<{ saved: boolean; list: BookmarkItem[] }> {
  const list = await loadBookmarks();
  const idx = list.findIndex((b) => b.fullName.toLowerCase() === item.fullName.toLowerCase());
  if (idx >= 0) {
    list.splice(idx, 1);
    await saveBookmarks(list);
    return { saved: false, list };
  }
  const next: BookmarkItem[] = [{ ...item, savedAt: Date.now() }, ...list];
  await saveBookmarks(next);
  return { saved: true, list: next };
}

interface CacheEnvelope<T> {
  value: T;
  expiresAt: number;
  createdAt: number;
}

export async function getCached<T>(key: string): Promise<T | null> {
  if (!hasChromeStorage()) return null;
  const fullKey = CACHE_PREFIX + key;
  try {
    const res = await chrome.storage.local.get(fullKey);
    const entry = res[fullKey] as CacheEnvelope<T> | undefined;
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      await chrome.storage.local.remove(fullKey);
      return null;
    }
    return entry.value;
  } catch {
    return null;
  }
}

export async function setCached<T>(key: string, value: T, ttlMs = 1000 * 60 * 60 * 6): Promise<void> {
  if (!hasChromeStorage()) return;
  const fullKey = CACHE_PREFIX + key;
  const entry: CacheEnvelope<T> = {
    value,
    createdAt: Date.now(),
    expiresAt: Date.now() + ttlMs,
  };
  try {
    await chrome.storage.local.set({ [fullKey]: entry });
    // Opportunistic lightweight cleanup
    if (Math.random() < 0.08) {
      await pruneCache();
    }
  } catch {
    // Ignore quota errors
  }
}

async function pruneCache(): Promise<void> {
  if (!hasChromeStorage()) return;
  const all = await chrome.storage.local.get(null);
  const cacheEntries: Array<{ key: string; createdAt: number; expiresAt: number }> = [];
  const now = Date.now();
  const toRemove: string[] = [];

  for (const [k, v] of Object.entries(all)) {
    if (!k.startsWith(CACHE_PREFIX)) continue;
    const env = v as CacheEnvelope<unknown>;
    if (!env || now > env.expiresAt) {
      toRemove.push(k);
    } else {
      cacheEntries.push({ key: k, createdAt: env.createdAt || 0, expiresAt: env.expiresAt });
    }
  }

  if (cacheEntries.length > MAX_CACHE_ENTRIES) {
    cacheEntries.sort((a, b) => a.createdAt - b.createdAt);
    const overflow = cacheEntries.length - MAX_CACHE_ENTRIES;
    for (let i = 0; i < overflow; i++) {
      toRemove.push(cacheEntries[i].key);
    }
  }

  if (toRemove.length > 0) {
    await chrome.storage.local.remove(toRemove);
  }
}
