import React, { useMemo, useState } from 'react';
import { ArrowRight, Compass, Search, Shuffle, Sparkles, Star } from 'lucide-react';
import type { LocaleCode } from '../../types';
import { formatCompactNumber, getDict } from '../../i18n';
import { CURATED_APPS, type CuratedApp } from '../../core/curatedData';
import { buildGitHubSearchUrl, buildMuggleRepoUrl, buildQuickRuleSearchQuery } from '../../core/searchHelper';
import { translateQueryToEnglish } from '../../core/aiEngine';

interface HomeMuggleViewProps {
  locale: LocaleCode;
  onOpenHub: () => void;
}

function shuffleApps(list: CuratedApp[]): CuratedApp[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const HomeWaterfallCard: React.FC<{ app: CuratedApp; locale: LocaleCode }> = ({ app, locale }) => {
  const t = getDict(locale);
  const [imgBroken, setImgBroken] = useState(false);

  return (
    <a
      href={buildMuggleRepoUrl(app.fullName)}
      className="break-inside-avoid mb-4 inline-block w-full group rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-800/90 hover:border-indigo-400 dark:hover:border-indigo-500 shadow-sm hover:shadow-card transition-all overflow-hidden no-underline"
    >
      {!imgBroken ? (
        <div className="w-full overflow-hidden bg-slate-100 dark:bg-slate-900 border-b border-slate-100 dark:border-slate-700/70">
          <img
            src={`https://opengraph.githubassets.com/1/${app.owner}/${app.repo}`}
            alt={app.repo}
            loading="lazy"
            onError={() => setImgBroken(true)}
            className="w-full h-auto block object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
        </div>
      ) : (
        <div className="h-1.5 w-full bg-gradient-to-r from-indigo-500 via-violet-500 to-amber-400" />
      )}

      <div className="p-4 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={`https://github.com/${app.owner}.png?size=64`}
              alt={app.owner}
              loading="lazy"
              className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100"
            />
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 truncate">
              {app.platforms.slice(0, 2).join(' · ')}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400 shrink-0">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            {formatCompactNumber(app.starsApprox, locale)}
          </span>
        </div>

        {app.alternativeTo && (
          <div className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60">
            {t.hubAltToPrefix} {app.alternativeTo}
          </div>
        )}

        <h3 className="font-bold text-sm sm:text-base text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 leading-snug">
          {app.titles[locale] || app.titles.en}
        </h3>

        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {app.summaries[locale] || app.summaries.en}
        </p>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-700/70 flex items-center justify-between text-xs">
          <span className="font-mono text-[10px] text-slate-400 truncate">{app.owner}</span>
          <span className="font-semibold text-indigo-600 dark:text-indigo-400 inline-flex items-center gap-1 shrink-0">
            <span>{t.hubOpenInMuggle}</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </span>
        </div>
      </div>
    </a>
  );
};

export const HomeMuggleView: React.FC<HomeMuggleViewProps> = ({ locale, onOpenHub }) => {
  const t = getDict(locale);
  const [query, setQuery] = useState('');
  const [preferReady, setPreferReady] = useState(true);
  const [searching, setSearching] = useState(false);
  const [shuffleSeed, setShuffleSeed] = useState(0);

  const waterfallApps = useMemo(() => {
    void shuffleSeed;
    return shuffleApps(CURATED_APPS).slice(0, 12);
  }, [shuffleSeed]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || searching) return;
    setSearching(true);
    try {
      const ruleQ = buildQuickRuleSearchQuery(query, preferReady);
      const translated = await translateQueryToEnglish(ruleQ);
      const finalQ = translated || ruleQ;
      window.location.href = buildGitHubSearchUrl(finalQ, true);
    } finally {
      setSearching(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 space-y-10">
      {/* Hero Welcome + Plain-Language Search */}
      <div className="rounded-3xl bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 text-white p-8 sm:p-10 shadow-xl relative overflow-hidden">
        <div className="relative z-10 max-w-2xl space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 backdrop-blur text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span>{t.brandName} · {t.brandTagline}</span>
          </div>

          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">
            {t.homeWelcomeTitle}
          </h1>
          <p className="text-indigo-100 text-sm sm:text-base leading-relaxed">
            {t.homeWelcomeDesc}
          </p>

          <form onSubmit={handleSearch} className="pt-2 space-y-3">
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t.popupQuickSearchPlaceholder}
                  className="w-full pl-11 pr-4 py-3.5 rounded-2xl bg-white text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-4 focus:ring-white/30 shadow-lg border-0"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm cursor-pointer border-0 shadow-lg transition-colors shrink-0"
              >
                {searching ? t.translating : t.popupSearchBtn}
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-indigo-100">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={preferReady}
                  onChange={(e) => setPreferReady(e.target.checked)}
                  className="accent-amber-400 rounded"
                />
                <span>{t.popupReadyOnly}</span>
              </label>

              <button
                type="button"
                onClick={onOpenHub}
                className="inline-flex items-center gap-1.5 text-white hover:text-amber-200 font-semibold cursor-pointer bg-white/15 hover:bg-white/25 px-3.5 py-1.5 rounded-xl border-0 transition-colors"
              >
                <Compass className="w-4 h-4" />
                <span>{t.openHub}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Curated Masonry Waterfall with Shuffle */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-500" />
            <span>{t.hubModeStroll}</span>
          </h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShuffleSeed((s) => s + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer border-0 shadow-sm transition-all active:scale-95"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>{t.hubShuffleBtn}</span>
            </button>
            <button
              type="button"
              onClick={onOpenHub}
              className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer bg-transparent border-0 px-2"
            >
              <span>{t.openHub}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="columns-1 sm:columns-2 lg:columns-3 gap-4">
          {waterfallApps.map((app) => (
            <HomeWaterfallCard key={`${shuffleSeed}-${app.fullName}`} app={app} locale={locale} />
          ))}
        </div>
      </div>
    </div>
  );
};
