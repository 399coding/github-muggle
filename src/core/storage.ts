import type { AppSettings, BookmarkItem } from '../types';
import { detectBrowserLocale } from '../i18n';
import { getAIProviderMeta } from './aiProviders';

const SETTINGS_KEY = 'muggle_settings_v1';
const BOOKMARKS_KEY = 'muggle_bookmarks_v1';
const CACHE_PREFIX = 'muggle_cache_';
const MAX_CACHE_ENTRIES = 120;

export function getDefaultSettings(): AppSettings {
  const locale = detectBrowserLocale();
  const defaultProvider = locale === 'zh-CN' ? 'siliconflow' : 'gemini';
  return {
    locale,
    autoTransform: false,
    autoAiSummary: true,
    showFloatingButton: true,
    bilingualMode: true,
    theme: 'auto',
    webTranslation: true,
    downloadMirror: 'direct',
    customMirrorUrl: '',
    githubToken: '',
    byok: {
      enabled: false,
      provider: defaultProvider,
      apiKey: '',
      model: getAIProviderMeta(defaultProvider).defaultModel,
      ollamaUrl: 'http://localhost:11434',
      providerKeys: {},
      providerModels: {},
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
    const mergedByok = {
      ...defaults.byok,
      ...(saved.byok || {}),
      ...(saved.webTranslation === undefined ? { enabled: false } : {}),
    };
    const providerKeys = { ...(mergedByok.providerKeys || {}) };
    const providerModels = { ...(mergedByok.providerModels || {}) };
    if (mergedByok.apiKey?.trim() && !providerKeys[mergedByok.provider]) {
      providerKeys[mergedByok.provider] = mergedByok.apiKey;
    }
    if (mergedByok.model?.trim() && !providerModels[mergedByok.provider]) {
      providerModels[mergedByok.provider] = mergedByok.model;
    }
    return {
      ...defaults,
      ...saved,
      // Earlier Chinese installs auto-selected a proxy. Require a fresh choice.
      ...(saved.webTranslation === undefined ? { downloadMirror: 'direct' as const } : {}),
      byok: {
        ...mergedByok,
        providerKeys,
        providerModels,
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
  const providerKeys = {
    ...(current.byok.providerKeys || {}),
    ...(partial.byok?.providerKeys || {}),
  };
  const providerModels = {
    ...(current.byok.providerModels || {}),
    ...(partial.byok?.providerModels || {}),
  };

  // Ensure the previously active provider's key and model are safely persisted before switching
  if (current.byok.apiKey?.trim()) {
    providerKeys[current.byok.provider] = current.byok.apiKey;
  }
  if (current.byok.model?.trim()) {
    providerModels[current.byok.provider] = current.byok.model;
  }

  const next: AppSettings = {
    ...current,
    ...partial,
    byok: {
      ...current.byok,
      ...(partial.byok || {}),
      providerKeys,
      providerModels,
    },
  };

  if (next.byok.provider !== current.byok.provider) {
    // Strict isolation: only restore a key explicitly belonging to the target provider
    next.byok.apiKey = providerKeys[next.byok.provider] || '';
    next.byok.model =
      providerModels[next.byok.provider] || getAIProviderMeta(next.byok.provider).defaultModel;
    next.byok.enabled = false;
  } else {
    if (next.byok.apiKey?.trim()) {
      providerKeys[next.byok.provider] = next.byok.apiKey;
    } else if (partial.byok && 'apiKey' in partial.byok) {
      delete providerKeys[next.byok.provider];
    }
    if (next.byok.model?.trim()) {
      providerModels[next.byok.provider] = next.byok.model;
    }
  }
  next.byok.providerKeys = providerKeys;
  next.byok.providerModels = providerModels;

  if ('webTranslation' in partial) {
    next.webTranslationUserSet = true;
  }
  if (hasChromeStorage()) {
    try {
      await chrome.storage.local.set({ [SETTINGS_KEY]: next });
    } catch {
      // Ignore invalidated extension context after reload
    }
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
  try {
    await chrome.storage.local.set({ [BOOKMARKS_KEY]: items });
  } catch {
    // Ignore invalidated extension context after reload
  }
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
  try {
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
  } catch {
    // Ignore invalidated extension context or quota errors
  }
}
