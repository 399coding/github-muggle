import React, { useEffect, useState } from 'react';
import {
  Bookmark,
  Compass,
  ExternalLink,
  Flame,
  Globe,
  PackageCheck,
  Search,
  Settings,
  Sparkles,
  TrendingUp,
  Wand2,
  RotateCcw,
  Zap,
} from 'lucide-react';
import type { AIStatus, AppSettings, LocaleCode } from '../types';
import { getDict, LOCALE_LIST } from '../i18n';
import { loadBookmarks, loadSettings, saveSettings } from '../core/storage';
import { safeSendRuntimeMessage } from '../core/services';
import { probeChromeAIStatus, translateQueryToEnglish } from '../core/aiEngine';
import { buildGitHubSearchUrl, buildQuickRuleSearchQuery } from '../core/searchHelper';

export const Popup: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [tabId, setTabId] = useState<number | null>(null);
  const [isOnGitHub, setIsOnGitHub] = useState(false);
  const [muggleActive, setMuggleActive] = useState(false);
  const [query, setQuery] = useState('');
  const [preferReady, setPreferReady] = useState(true);
  const [searching, setSearching] = useState(false);
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [bookmarkCount, setBookmarkCount] = useState(0);

  useEffect(() => {
    loadSettings().then((s) => {
      setSettings(s);
      probeChromeAIStatus(s.locale).then(setAiStatus);
    });
    loadBookmarks().then((list) => setBookmarkCount(list.length));

    if (typeof chrome !== 'undefined' && chrome.tabs?.query) {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const current = tabs?.[0];
        if (!current?.id || !current.url) return;
        setTabId(current.id);
        const onGh = /^https:\/\/github\.com(\/|$)/i.test(current.url);
        setIsOnGitHub(onGh);
        if (onGh) {
          chrome.tabs.sendMessage(current.id, { type: 'MUGGLE_GET_STATE' }, (resp) => {
            if (chrome.runtime.lastError) return;
            if (resp?.ok) setMuggleActive(!!resp.active);
          });
        }
      });
    }
  }, []);

  if (!settings) {
    return <div className="w-[360px] h-[380px] bg-slate-50" />;
  }

  const locale = settings.locale;
  const t = getDict(locale);

  const handleToggleMuggle = async () => {
    if (!tabId) return;
    const nextType = muggleActive ? 'MUGGLE_DEACTIVATE' : 'MUGGLE_ACTIVATE';
    try {
      await chrome.tabs.sendMessage(tabId, { type: nextType });
      setMuggleActive(!muggleActive);
      if (!muggleActive) {
        window.close();
      }
    } catch {
      // If content script wasn't injected on a fresh install before page reload, reload with ?muggle=1
      chrome.tabs.get(tabId, (tab) => {
        if (!tab?.url) return;
        const u = new URL(tab.url);
        u.searchParams.set('muggle', '1');
        chrome.tabs.update(tabId, { url: u.toString() });
        window.close();
      });
    }
  };

  const handleLocaleChange = async (newLocale: LocaleCode) => {
    const next = await saveSettings({ locale: newLocale });
    setSettings(next);
    probeChromeAIStatus(newLocale).then(setAiStatus);
  };

  const handleAutoToggle = async (checked: boolean) => {
    const next = await saveSettings({ autoTransform: checked });
    setSettings(next);
  };

  const handleQuickSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean || searching) return;
    if (aiConfigured) {
      openHub(`ask:${encodeURIComponent(clean)}`);
      return;
    }
    setSearching(true);
    try {
      const ruleQ = buildQuickRuleSearchQuery(clean, preferReady);
      const englishQ = await translateQueryToEnglish(ruleQ);
      const url = buildGitHubSearchUrl(englishQ || ruleQ, true);
      chrome.tabs.create({ url });
      window.close();
    } finally {
      setSearching(false);
    }
  };

  const openHub = (section?: string) => {
    safeSendRuntimeMessage({ type: 'MUGGLE_OPEN_HUB', tab: section });
    window.close();
  };

  const launchGitHubMuggle = () => {
    chrome.tabs.create({ url: 'https://github.com/trending?muggle=1' });
    window.close();
  };

  const aiConfigured =
    settings.byok.enabled && (settings.byok.provider === 'ollama' || !!settings.byok.apiKey.trim());

  const hasLocalChromeAI =
    aiStatus &&
    (aiStatus.translatorState === 'available' ||
      aiStatus.translatorState === 'downloadable' ||
      aiStatus.promptState === 'available' ||
      aiStatus.promptState === 'downloadable');

  return (
    <div className="w-[380px] bg-slate-50 text-slate-900 select-none">
      {/* TOP HEADER */}
      <div className="bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 text-white px-4 pt-4 pb-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center shadow-inner shrink-0">
              <Sparkles className="w-5 h-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h1 className="font-extrabold text-base leading-tight truncate">{t.brandName}</h1>
              <p className="text-[11px] text-indigo-100 truncate">{t.brandTagline}</p>
            </div>
          </div>

          <div className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/15 backdrop-blur border border-white/20 shrink-0">
            <Globe className="w-3.5 h-3.5 text-amber-200" />
            <select
              value={locale}
              onChange={(e) => handleLocaleChange(e.target.value as LocaleCode)}
              className="bg-transparent text-xs font-semibold text-white border-0 focus:outline-none cursor-pointer"
            >
              {LOCALE_LIST.map((l) => (
                <option key={l.code} value={l.code} className="text-slate-900 bg-white">
                  {l.nativeName}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* PRIMARY CONTEXT ACTION */}
        <div className="mt-4 rounded-2xl bg-white/10 backdrop-blur-sm border border-white/20 p-3.5 space-y-3">
          <div className="text-xs text-indigo-100 leading-relaxed">
            <div className="font-bold text-white text-sm">
              {isOnGitHub ? t.popupOnGitHub : t.popupNotGitHub}
            </div>
            <div className="mt-0.5">
              {isOnGitHub
                ? muggleActive
                  ? t.popupActiveHint
                  : t.popupInactiveHint
                : t.hubSubtitle}
            </div>
          </div>

          {isOnGitHub ? (
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={handleToggleMuggle}
                className={`w-full py-2.5 px-4 rounded-xl font-bold text-sm flex items-center justify-center gap-2 cursor-pointer border-0 shadow-lg transition-all active:scale-[0.98] ${
                  muggleActive
                    ? 'bg-white text-slate-900 hover:bg-slate-100'
                    : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                }`}
              >
                {muggleActive ? (
                  <>
                    <RotateCcw className="w-4 h-4" />
                    <span>{t.popupTurnOff}</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>{t.castSpell}</span>
                  </>
                )}
              </button>
              <div className="text-center text-[11px] text-indigo-100/90 font-medium">
                {t.shortcutHint}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => openHub('classic')}
                className="py-2.5 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer border-0 shadow transition-colors"
              >
                <Compass className="w-4 h-4" />
                <span>{t.hubModeClassic}</span>
              </button>
              <button
                type="button"
                onClick={launchGitHubMuggle}
                className="py-2.5 px-3 rounded-xl bg-white/20 hover:bg-white/30 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer border border-white/25 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>GitHub</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* BODY: QUICK PLAIN-LANGUAGE SEARCH */}
      <div className="p-4 space-y-4">
        <form onSubmit={handleQuickSearch} className="space-y-2.5">
          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.popupQuickSearchPlaceholder}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-slate-200 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-200 text-xs text-slate-900 placeholder-slate-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !query.trim()}
              className="px-3.5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-xs cursor-pointer border-0 shrink-0 transition-colors"
            >
              {searching ? '...' : aiConfigured ? t.hubAskAiBtn : t.popupSearchBtn}
            </button>
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={preferReady}
              onChange={(e) => setPreferReady(e.target.checked)}
              className="accent-indigo-600 rounded"
            />
            <span>{t.popupReadyOnly}</span>
          </label>
        </form>

        {/* QUICK PREFERENCE */}
        <div className="rounded-xl bg-white border border-slate-200/80 p-3 space-y-2.5">
          <label className="flex items-center justify-between gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <span>{t.autoTransformLabel}</span>
            <input
              type="checkbox"
              checked={settings.autoTransform}
              onChange={(e) => handleAutoToggle(e.target.checked)}
              className="accent-indigo-600 w-4 h-4 rounded"
            />
          </label>

          <button
            type="button"
            onClick={() => openHub('ai')}
            className="w-full pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] bg-transparent border-x-0 border-b-0 cursor-pointer hover:opacity-85 transition-opacity"
          >
            <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
              <Zap className={`w-3.5 h-3.5 ${aiConfigured || hasLocalChromeAI ? 'text-emerald-500' : 'text-violet-500'}`} />
              <span>
                {aiConfigured
                  ? t.topBarAiReady
                  : hasLocalChromeAI
                  ? t.aiStatusLabel + ' · Chrome'
                  : settings.webTranslation
                  ? t.aiSource_free_translate
                  : t.aiSource_local_rules}
              </span>
            </span>
            <span
              className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${
                aiConfigured
                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                  : 'bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white'
              }`}
            >
              {aiConfigured ? t.aiSwitchBtn : t.topBarAiSetup}
            </span>
          </button>
        </div>

        {/* QUICK RANKINGS SHORTCUTS */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-slate-500 px-0.5">{t.popupQuickRankings}</div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => openHub('trending')}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-xs cursor-pointer border border-rose-200/70 transition-colors"
            >
              <TrendingUp className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.hubModeTrending}</span>
            </button>
            <button
              type="button"
              onClick={() => openHub('fresh')}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-orange-50 hover:bg-orange-100 text-orange-700 font-bold text-xs cursor-pointer border border-orange-200/70 transition-colors"
            >
              <Flame className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.hubModeFresh}</span>
            </button>
            <button
              type="button"
              onClick={() => openHub('ready')}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-xs cursor-pointer border border-emerald-200/70 transition-colors"
            >
              <PackageCheck className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t.hubModeReady}</span>
            </button>
            <button
              type="button"
              onClick={() => openHub('alternatives')}
              className="flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 font-bold text-xs cursor-pointer border border-amber-200/80 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-amber-500" />
              <span className="truncate">{t.hubModeAlternatives}</span>
            </button>
          </div>
        </div>

        {/* POPULAR CATEGORIES PILLS */}
        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-slate-500 px-0.5">{t.popupQuickCategories}</div>
          <div className="flex flex-wrap gap-1.5">
            {([
              { id: 'ai', label: t.hubCatAI },
              { id: 'productivity', label: t.hubCatProductivity },
              { id: 'media', label: t.hubCatMedia },
              { id: 'music', label: t.hubCatMusic },
              { id: 'reading', label: t.hubCatReading },
              { id: 'webtools', label: t.hubCatWebTools },
            ] as const).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => openHub(`cat:${cat.id}`)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 border border-slate-200 hover:border-indigo-300 text-[11px] font-semibold cursor-pointer transition-colors"
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* BOTTOM 3-COLUMN UTILITY ROW */}
        <div className="grid grid-cols-3 gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={() => openHub('discover')}
            className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-[11px] cursor-pointer border border-indigo-200/70 transition-colors"
          >
            <Compass className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.hubTabDiscover}</span>
          </button>
          <button
            type="button"
            onClick={() => openHub('bookmarks')}
            className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer border border-slate-200 transition-colors"
          >
            <Bookmark className="w-3.5 h-3.5 shrink-0 text-indigo-500" />
            <span className="truncate">{bookmarkCount}</span>
          </button>
          <button
            type="button"
            onClick={() => openHub('settings')}
            className="flex items-center justify-center gap-1 py-2 px-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer border border-slate-200 transition-colors"
          >
            <Settings className="w-3.5 h-3.5 shrink-0 text-slate-500" />
            <span className="truncate">{t.hubTabSettings}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
