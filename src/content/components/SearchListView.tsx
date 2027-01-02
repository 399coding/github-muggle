import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Filter, Languages, Star, Sparkles } from 'lucide-react';
import type { LocaleCode, SearchResultCard } from '../../types';
import { formatCompactNumber, getDict } from '../../i18n';
import { buildMuggleRepoUrl } from '../../core/searchHelper';
import { translateText } from '../../core/aiEngine';

interface SearchListViewProps {
  kind: 'search' | 'trending';
  items: SearchResultCard[];
  locale: LocaleCode;
  bilingualMode: boolean;
  translateAllSignal?: number;
}

const DEV_LIB_HINT_RE = /\b(sdk|library|framework|runtime|compiler|orm|driver|crate|npm|middleware|binding|linter)\b/i;

export const SearchListView: React.FC<SearchListViewProps> = ({
  kind,
  items,
  locale,
  bilingualMode,
  translateAllSignal = 0,
}) => {
  const t = getDict(locale);
  const [hideDevLibs, setHideDevLibs] = useState(kind === 'trending');
  const [translations, setTranslations] = useState<Record<string, string>>({});
  const [translating, setTranslating] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);
  const runIdRef = React.useRef(0);

  const visibleItems = useMemo(() => {
    if (!hideDevLibs) return items;
    const filtered = items.filter((item) => !DEV_LIB_HINT_RE.test(`${item.repo} ${item.description}`));
    return filtered.length > 0 ? filtered : items;
  }, [items, hideDevLibs]);

  const runTranslateCards = async (targetItems: SearchResultCard[], targetLocale: LocaleCode, isAuto: boolean) => {
    const targets = targetItems.slice(0, 15).filter((item) => !!item.description);
    if (targets.length === 0) return;

    const runId = ++runIdRef.current;
    setTranslating(true);
    setShowOriginal(false);
    let consecutiveUnavailable = 0;

    try {
      for (const item of targets) {
        if (runIdRef.current !== runId) return;
        const res = await translateText(item.description, targetLocale);
        if (runIdRef.current !== runId) return;

        if (res.skippedSameLang) {
          consecutiveUnavailable = 0;
          continue;
        }
        if (res.source === 'local-rules') {
          consecutiveUnavailable += 1;
          if (isAuto && consecutiveUnavailable >= 2) break;
          continue;
        }
        consecutiveUnavailable = 0;
        if (res.translated && res.translated !== item.description) {
          setTranslations((prev) => ({ ...prev, [item.fullName]: res.translated }));
        }
      }
    } finally {
      if (runIdRef.current === runId) {
        setTranslating(false);
      }
    }
  };

  const handleTranslateCards = async () => {
    if (translating) return;
    await runTranslateCards(visibleItems, locale, false);
  };

  useEffect(() => {
    setTranslations({});
    setShowOriginal(false);
    void runTranslateCards(items, locale, true);
    return () => {
      runIdRef.current += 1;
    };
  }, [items, locale]);

  useEffect(() => {
    if (translateAllSignal > 0) {
      setShowOriginal(false);
      void handleTranslateCards();
    }
  }, [translateAllSignal]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 text-xs font-semibold mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{t.brandName}</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight">
            {kind === 'trending' ? t.trendingViewTitle : t.searchViewTitle}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{t.searchViewSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-2 rounded-xl cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hideDevLibs}
              onChange={(e) => setHideDevLibs(e.target.checked)}
              className="accent-indigo-600 rounded"
            />
            <Filter className="w-3.5 h-3.5 text-indigo-500" />
            <span>{t.trendingHideDevLibs}</span>
          </label>

          {Object.keys(translations).length > 0 && !translating ? (
            <button
              type="button"
              onClick={() => setShowOriginal((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer shadow-sm transition-colors"
            >
              <Languages className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>{showOriginal ? t.showTranslatedBtn : t.showOriginalBtn}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleTranslateCards}
              disabled={translating}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer border-0 shadow-sm transition-colors"
            >
              <Languages className="w-4 h-4" />
              <span>{translating ? t.translating : t.translatePageBtn}</span>
            </button>
          )}
        </div>
      </div>

      {/* Cards Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {visibleItems.map((item) => {
          const translatedDesc = !showOriginal ? translations[item.fullName] : undefined;
          return (
            <a
              key={item.fullName}
              href={buildMuggleRepoUrl(item.fullName)}
              className="group rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-800/90 hover:border-indigo-400 dark:hover:border-indigo-500 p-5 shadow-sm hover:shadow-card transition-all flex flex-col justify-between gap-4 no-underline"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={`https://github.com/${item.owner}.png?size=80`}
                      alt={item.owner}
                      className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-base text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 truncate transition-colors">
                        {item.repo}
                      </div>
                      <div className="text-xs text-slate-400 truncate">by {item.owner}</div>
                    </div>
                  </div>

                  {item.stars > 0 && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-xs font-bold shrink-0">
                      <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                      {formatCompactNumber(item.stars, locale)}
                    </span>
                  )}
                </div>

                <p className="mt-3 text-sm text-slate-700 dark:text-slate-200 leading-relaxed line-clamp-3">
                  {translatedDesc || item.description || item.fullName}
                </p>

                {bilingualMode && translatedDesc && translatedDesc !== item.description && (
                  <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500 line-clamp-2">
                    {item.description}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-700/70 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  {item.topics.slice(0, 3).map((tp) => (
                    <span
                      key={tp}
                      className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                    >
                      {tp}
                    </span>
                  ))}
                  {item.topics.length === 0 && item.language && (
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                      {item.language}
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 group-hover:translate-x-0.5 transition-transform">
                  {t.hubOpenInMuggle}
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </a>
          );
        })}
      </div>
    </div>
  );
};
