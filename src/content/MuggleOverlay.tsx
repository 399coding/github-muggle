import React, { useEffect, useState } from 'react';
import { Compass, Globe, Languages, Moon, Sparkles, Sun, Wand2, X } from 'lucide-react';
import type { AppSettings, DownloadMirrorId, GitHubPageKind, LocaleCode, RepoSnapshot, SearchResultCard } from '../types';
import { getDict, LOCALE_LIST } from '../i18n';
import { allowExternalText, safeSendRuntimeMessage } from '../core/services';
import { loadSettings, saveSettings } from '../core/storage';
import { detectGitHubPageKind, scrapeListFromDOM, scrapeRepoFromDOM } from '../core/parser';
import { RepoMuggleView } from './components/RepoMuggleView';
import { SearchListView } from './components/SearchListView';
import { HomeMuggleView } from './components/HomeMuggleView';

interface MuggleOverlayProps {
  initialActive: boolean;
}

export const MuggleOverlay: React.FC<MuggleOverlayProps> = ({ initialActive }) => {
  const SESSION_KEY = 'github_muggle_active';
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [active, setActive] = useState(() => {
    if (initialActive) return true;
    try {
      return window.sessionStorage.getItem(SESSION_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [pageUrl, setPageUrl] = useState(window.location.href);
  const [pageKind, setPageKind] = useState<GitHubPageKind>('other');
  const [repoSnapshot, setRepoSnapshot] = useState<RepoSnapshot | null>(null);
  const [listItems, setListItems] = useState<SearchResultCard[]>([]);
  const [isDark, setIsDark] = useState(false);
  const [translateAllSignal, setTranslateAllSignal] = useState(0);

  const setActivePersist = (nextOrUpdater: boolean | ((prev: boolean) => boolean)) => {
    setActive((prev) => {
      const next = typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
      try {
        if (next) window.sessionStorage.setItem(SESSION_KEY, '1');
        else window.sessionStorage.removeItem(SESSION_KEY);
      } catch {
        // Ignore sessionStorage restrictions
      }
      return next;
    });
  };

  // Load settings on mount & listen for storage changes across tabs/popup
  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s);
      const urlHasFlag = new URLSearchParams(window.location.search).get('muggle') === '1';
      if (urlHasFlag || s.autoTransform) {
        setActivePersist(true);
      }
    });

    const onStorageChange = (changes: Record<string, unknown>) => {
      if (!changes.muggle_settings_v1) return;
      loadSettings().then(setSettings);
    };
    if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
      try {
        chrome.storage.onChanged.addListener(onStorageChange);
      } catch {
        return;
      }
      return () => {
        try {
          chrome.storage.onChanged.removeListener(onStorageChange);
        } catch {
          // Ignore invalidated extension context after reload
        }
      };
    }
  }, []);

  // Global keyboard shortcuts: Alt + M toggles Muggle View; Escape closes when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.composedPath()[0] as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select' || !!target?.isContentEditable;

      if (!isTyping && !e.repeat && e.altKey && e.code === 'KeyM') {
        e.preventDefault();
        setActivePersist((prev) => !prev);
        return;
      }

      if (e.key === 'Escape' && !isTyping && active) {
        setActivePersist(false);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active]);

  // Resolve dark mode
  useEffect(() => {
    if (!settings) return;
    if (settings.theme === 'dark') {
      setIsDark(true);
    } else if (settings.theme === 'light') {
      setIsDark(false);
    } else {
      const ghColorMode = document.documentElement.getAttribute('data-color-mode');
      if (ghColorMode === 'dark') setIsDark(true);
      else if (ghColorMode === 'light') setIsDark(false);
      else setIsDark(window.matchMedia('(prefers-color-scheme: dark)').matches);
    }
  }, [settings?.theme]);

  // Listen to messages from Popup / Background
  useEffect(() => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.onMessage) return;

    const handler = (
      msg: { type?: string; active?: boolean },
      _sender: chrome.runtime.MessageSender,
      sendResponse: (resp: unknown) => void
    ) => {
      if (msg?.type === 'MUGGLE_ACTIVATE') {
        setActivePersist(true);
        sendResponse({ ok: true, active: true });
        return true;
      }
      if (msg?.type === 'MUGGLE_DEACTIVATE') {
        setActivePersist(false);
        sendResponse({ ok: true, active: false });
        return true;
      }
      if (msg?.type === 'MUGGLE_TOGGLE') {
        setActivePersist((prev) => {
          const next = typeof msg.active === 'boolean' ? msg.active : !prev;
          sendResponse({ ok: true, active: next });
          return next;
        });
        return true;
      }
      if (msg?.type === 'MUGGLE_GET_STATE') {
        sendResponse({ ok: true, active, url: window.location.href });
        return true;
      }
      return false;
    };

    try {
      chrome.runtime.onMessage.addListener(handler);
    } catch {
      return;
    }
    return () => {
      try {
        chrome.runtime.onMessage.removeListener(handler);
      } catch {
        // Ignore invalidated extension context after reload
      }
    };
  }, [active]);

  // Track GitHub SPA navigation (Turbo Drive / popstate)
  useEffect(() => {
    let lastHref = window.location.href;
    const syncUrl = () => {
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        setPageUrl(lastHref);
        if (new URLSearchParams(window.location.search).get('muggle') === '1') {
          setActivePersist(true);
        }
      }
    };

    document.addEventListener('turbo:load', syncUrl);
    document.addEventListener('turbo:render', syncUrl);
    window.addEventListener('popstate', syncUrl);
    const timer = window.setInterval(syncUrl, 700);

    return () => {
      document.removeEventListener('turbo:load', syncUrl);
      document.removeEventListener('turbo:render', syncUrl);
      window.removeEventListener('popstate', syncUrl);
      window.clearInterval(timer);
    };
  }, []);

  // Parse DOM whenever active or URL changes
  useEffect(() => {
    if (!active) return;

    const parseNow = () => {
      const info = detectGitHubPageKind(window.location.href);
      setPageKind(info.kind);
      if (info.kind === 'repo' && info.owner && info.repo) {
        setRepoSnapshot(scrapeRepoFromDOM(info.owner, info.repo));
        setListItems([]);
      } else if (info.kind === 'search' || info.kind === 'trending') {
        setRepoSnapshot(null);
        setListItems(scrapeListFromDOM(info.kind));
      } else {
        setRepoSnapshot(null);
        setListItems([]);
      }
    };

    parseNow();
    // Re-parse once shortly after in case GitHub Turbo finished rendering README late
    const t1 = window.setTimeout(parseNow, 550);
    return () => window.clearTimeout(t1);
  }, [active, pageUrl]);

  // Lock background page scroll cleanly while overlay is active
  useEffect(() => {
    if (active) {
      const prev = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      return () => {
        document.documentElement.style.overflow = prev;
      };
    }
  }, [active]);

  if (!settings) return null;

  const locale = settings.locale;
  const t = getDict(locale);

  const handleLocaleChange = async (newLocale: LocaleCode) => {
    const next = await saveSettings({ locale: newLocale });
    setSettings(next);
  };

  const handleToggleTheme = async () => {
    const nextTheme = isDark ? 'light' : 'dark';
    const next = await saveSettings({ theme: nextTheme });
    setSettings(next);
  };

  const handleMirrorChange = async (mirror: DownloadMirrorId) => {
    const next = await saveSettings({ downloadMirror: mirror });
    setSettings(next);
  };

  const aiConfigured =
    settings.byok.enabled && (settings.byok.provider === 'ollama' || !!settings.byok.apiKey.trim());

  const handleOpenHub = (tab?: string) => {
    safeSendRuntimeMessage({ type: 'MUGGLE_OPEN_HUB', tab });
  };

  // Inactive state: render an unobtrusive floating magic button (if user enabled it)
  if (!active) {
    if (!settings.showFloatingButton) return null;
    const isRepoUrl = detectGitHubPageKind(pageUrl).kind === 'repo';
    return (
      <div className={isDark ? 'dark' : ''}>
        <button
          type="button"
          onClick={() => setActivePersist(true)}
          title={`${t.floatingTip} (Alt + M)`}
          style={{ position: 'fixed', bottom: '24px', right: '24px', zIndex: 2147483640 }}
          className="group inline-flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-sm shadow-xl shadow-indigo-600/35 border border-white/20 cursor-pointer transition-all hover:scale-105 active:scale-95"
        >
          <Wand2 className="w-4 h-4 text-amber-300 group-hover:rotate-12 transition-transform" />
          <span>{isRepoUrl ? t.floatingRepoTip : t.brandName}</span>
        </button>
      </div>
    );
  }

  return (
    <div className={isDark ? 'dark' : ''}>
      <div
        style={{ position: 'fixed', inset: 0, zIndex: 2147483640 }}
        className="bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-slate-100 overflow-y-auto muggle-scroll"
      >
        {/* TOP MODE BAR */}
        <header className="sticky top-0 z-30 backdrop-blur-md bg-white/85 dark:bg-slate-900/85 border-b border-slate-200/80 dark:border-slate-800">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
            {/* Left Brand + Mode Pill */}
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => handleOpenHub()}
                className="flex items-center gap-2 font-extrabold text-sm sm:text-base text-slate-900 dark:text-white cursor-pointer bg-transparent border-0 p-0"
              >
                <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-sm shrink-0">
                  <Sparkles className="w-4 h-4 text-amber-300" />
                </span>
                <span className="hidden lg:inline truncate">{t.brandName}</span>
              </button>

              <span className="hidden md:inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                {t.muggleModeOn}
              </span>
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-2 shrink-0">
              {/* One-click Translate All */}
              {(pageKind === 'repo' || ((pageKind === 'search' || pageKind === 'trending') && listItems.length > 0)) && (
                <button
                  type="button"
                  aria-label={t.hubOneClickTranslateAll}
                  onClick={() => setTranslateAllSignal((n) => n + 1)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer border-0 shadow-sm transition-colors"
                >
                  <Languages className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.hubOneClickTranslateAll}</span>
                </button>
              )}

              {/* Prominent AI Entry Point */}
              <button
                type="button"
                onClick={() => handleOpenHub('ai')}
                aria-label={aiConfigured ? t.topBarAiReady : t.topBarAiSetup}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border-0 shadow-sm transition-all ${
                  aiConfigured
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-200 dark:ring-emerald-800'
                    : 'bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-700 hover:to-fuchsia-700 text-white'
                }`}
              >
                <Sparkles className={`w-3.5 h-3.5 ${aiConfigured ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-300'}`} />
                <span className="hidden sm:inline">{aiConfigured ? t.topBarAiReady : t.topBarAiSetup}</span>
              </button>

              {/* Language Switcher */}
              <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                <Globe className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <select
                  value={locale}
                  onChange={(e) => handleLocaleChange(e.target.value as LocaleCode)}
                  className="bg-transparent text-xs font-semibold text-slate-700 dark:text-slate-200 border-0 focus:outline-none cursor-pointer"
                >
                  {LOCALE_LIST.map((l) => (
                    <option key={l.code} value={l.code} className="bg-white dark:bg-slate-800 text-slate-900 dark:text-white">
                      {l.nativeName}
                    </option>
                  ))}
                </select>
              </div>

              {/* Explore Hub Button */}
              <button
                type="button"
                onClick={() => handleOpenHub()}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold cursor-pointer border border-indigo-200/70 dark:border-indigo-800/70 transition-colors"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>{t.openHub}</span>
              </button>

              {/* Theme Toggle */}
              <button
                type="button"
                onClick={handleToggleTheme}
                className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer border-0 transition-colors"
                title={t.settingsTheme}
              >
                {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4" />}
              </button>

              {/* Exit to Original GitHub */}
              <button
                type="button"
                onClick={() => setActivePersist(false)}
                aria-label={t.originalGitHub} title={t.shortcutHint}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-bold cursor-pointer border-0 transition-opacity"
              >
                <X className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{t.originalGitHub}</span>
              </button>
            </div>
          </div>
        </header>

        {/* MAIN PAGE CONTENT BY GITHUB ROUTE */}
        <div className="pb-16">
          {pageKind === 'repo' && repoSnapshot ? (
            <RepoMuggleView
                key={[repoSnapshot.fullName,locale,settings.webTranslation,settings.byok.provider,settings.byok.enabled].join("|")}
              initialSnapshot={repoSnapshot}
              locale={locale}
              bilingualMode={settings.bilingualMode}
              onExitMuggle={() => setActivePersist(false)}
              translateAllSignal={translateAllSignal}
              downloadMirror={allowExternalText() ? settings.downloadMirror : 'direct'}
              customMirrorUrl={settings.customMirrorUrl}
              onChangeMirror={handleMirrorChange}
              aiConfigured={aiConfigured}
              autoAiSummary={settings.autoAiSummary}
              aiProvider={settings.byok.provider}
            />
          ) : (pageKind === 'search' || pageKind === 'trending') && listItems.length > 0 ? (
            <SearchListView
              kind={pageKind}
              items={listItems}
              locale={locale}
              bilingualMode={settings.bilingualMode}
              translateAllSignal={translateAllSignal}
            />
          ) : (
            <HomeMuggleView
              locale={locale}
              aiConfigured={aiConfigured}
              onOpenHub={(tab) => handleOpenHub(tab)}
            />
          )}
        </div>
      </div>
    </div>
  );
};
