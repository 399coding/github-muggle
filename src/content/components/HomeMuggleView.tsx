import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  Cpu,
  Film,
  Flame,
  FolderOpen,
  Gamepad2,
  Globe,
  Music,
  PackageCheck,
  Search,
  Shield,
  Shuffle,
  Smartphone,
  Sparkles,
  Star,
  TrendingUp,
  Wrench,
  Zap,
} from 'lucide-react';
import type { LocaleCode } from '../../types';
import { formatCompactNumber, getDict } from '../../i18n';
import { CURATED_APPS, type CuratedApp, type CuratedCategory } from '../../core/curatedData';
import { buildGitHubSearchUrl, buildMuggleRepoUrl, buildQuickRuleSearchQuery } from '../../core/searchHelper';
import { translateQueryToEnglish } from '../../core/aiEngine';

interface HomeMuggleViewProps {
  locale: LocaleCode;
  aiConfigured?: boolean;
  onOpenHub: (tab?: string) => void;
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

export const HomeMuggleView: React.FC<HomeMuggleViewProps> = ({ locale, aiConfigured, onOpenHub }) => {
  const t = getDict(locale);
  const [query, setQuery] = useState('');
  const [preferReady, setPreferReady] = useState(true);
  const [searching, setSearching] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<CuratedCategory>('all');
  const [shuffleSeed, setShuffleSeed] = useState(0);

  const categories: Array<{ id: CuratedCategory; label: string; icon: React.ReactNode }> = [
    { id: 'all', label: t.hubCatAll, icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'productivity', label: t.hubCatProductivity, icon: <Wrench className="w-3.5 h-3.5" /> },
    { id: 'ai', label: t.hubCatAI, icon: <Cpu className="w-3.5 h-3.5" /> },
    { id: 'media', label: t.hubCatMedia, icon: <Film className="w-3.5 h-3.5" /> },
    { id: 'music', label: t.hubCatMusic, icon: <Music className="w-3.5 h-3.5" /> },
    { id: 'reading', label: t.hubCatReading, icon: <BookOpen className="w-3.5 h-3.5" /> },
    { id: 'mobile', label: t.hubCatMobile, icon: <Smartphone className="w-3.5 h-3.5" /> },
    { id: 'webtools', label: t.hubCatWebTools, icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'privacy', label: t.hubCatPrivacy, icon: <Shield className="w-3.5 h-3.5" /> },
    { id: 'games', label: t.hubCatGames, icon: <Gamepad2 className="w-3.5 h-3.5" /> },
    { id: 'guides', label: t.hubCatGuides, icon: <FolderOpen className="w-3.5 h-3.5" /> },
  ];

  const waterfallApps = useMemo(() => {
    void shuffleSeed;
    const pool =
      selectedCategory === 'all'
        ? CURATED_APPS
        : CURATED_APPS.filter((a) => a.category === selectedCategory);
    return shuffleApps(pool).slice(0, 12);
  }, [shuffleSeed, selectedCategory]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = query.trim();
    if (!clean || searching) return;
    if (aiConfigured) {
      onOpenHub(`ask:${encodeURIComponent(clean)}`);
      return;
    }
    setSearching(true);
    try {
      const ruleQ = buildQuickRuleSearchQuery(clean, preferReady);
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
                className="inline-flex items-center justify-center gap-1.5 px-6 py-3.5 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm cursor-pointer border-0 shadow-lg transition-colors shrink-0"
              >
                {aiConfigured && <Sparkles className="w-4 h-4" />}
                <span>{searching ? t.translating : aiConfigured ? t.hubAskAiBtn : t.popupSearchBtn}</span>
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
                onClick={() => onOpenHub('discover')}
                className="inline-flex items-center gap-1.5 text-white hover:text-amber-200 font-semibold cursor-pointer bg-white/15 hover:bg-white/25 px-3.5 py-1.5 rounded-xl border-0 transition-colors"
              >
                <Compass className="w-4 h-4" />
                <span>{t.openHub}</span>
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* 4-Card Quick Rankings Entry Strip */}
      <div className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <TrendingUp className="w-5 h-5 text-indigo-500" />
          <span>{t.homeQuickRankings}</span>
        </h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onOpenHub('trending')}
            className="text-left group p-4 rounded-2xl bg-white dark:bg-slate-800/90 hover:bg-rose-50/70 dark:hover:bg-rose-950/30 border border-slate-200/80 dark:border-slate-700/80 hover:border-rose-300 shadow-sm cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="w-8 h-8 rounded-xl bg-rose-100 dark:bg-rose-950/70 text-rose-600 dark:text-rose-300 flex items-center justify-center shrink-0">
                <TrendingUp className="w-4 h-4" />
              </span>
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-rose-500 group-hover:translate-x-0.5 transition-all" />
            </div>
            <div className="mt-2.5 font-extrabold text-sm text-slate-900 dark:text-white">{t.hubModeTrending}</div>
          </button>

          <button
            type="button"
            onClick={() => onOpenHub('fresh')}
            className="text-left group p-4 rounded-2xl bg-white dark:bg-slate-800/90 hover:bg-orange-50/70 dark:hover:bg-orange-950/30 border border-slate-200/80 dark:border-slate-700/80 hover:border-orange-300 shadow-sm cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="w-8 h-8 rounded-xl bg-orange-100 dark:bg-orange-950/70 text-orange-600 dark:text-orange-300 flex items-center justify-center shrink-0">
                <Flame className="w-4 h-4" />
              </span>
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-orange-500 group-hover:translate-x-0.5 transition-all" />
            </div>
            <div className="mt-2.5 font-extrabold text-sm text-slate-900 dark:text-white">{t.hubModeFresh}</div>
          </button>

          <button
            type="button"
            onClick={() => onOpenHub('ready')}
            className="text-left group p-4 rounded-2xl bg-white dark:bg-slate-800/90 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/30 border border-slate-200/80 dark:border-slate-700/80 hover:border-emerald-300 shadow-sm cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="w-8 h-8 rounded-xl bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                <PackageCheck className="w-4 h-4" />
              </span>
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all" />
            </div>
            <div className="mt-2.5 font-extrabold text-sm text-slate-900 dark:text-white">{t.hubModeReady}</div>
          </button>

          <button
            type="button"
            onClick={() => onOpenHub('alternatives')}
            className="text-left group p-4 rounded-2xl bg-white dark:bg-slate-800/90 hover:bg-amber-50/70 dark:hover:bg-amber-950/30 border border-slate-200/80 dark:border-slate-700/80 hover:border-amber-300 shadow-sm cursor-pointer transition-all"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Zap className="w-4 h-4" />
              </span>
              <ArrowRight className="w-4 h-4 text-slate-300 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all" />
            </div>
            <div className="mt-2.5 font-extrabold text-sm text-slate-900 dark:text-white">{t.hubModeAlternatives}</div>
          </button>
        </div>
      </div>

      {/* Curated Masonry Waterfall with Inline Category Filter & Shuffle */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-indigo-500" />
            <span>{t.homeQuickCategories}</span>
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
              onClick={() => onOpenHub(selectedCategory === 'all' ? 'discover' : `cat:${selectedCategory}`)}
              className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer bg-transparent border-0 px-2"
            >
              <span>{t.openHub}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 10-Category Filter Bar */}
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border transition-all ${
                selectedCategory === cat.id
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-indigo-300'
              }`}
            >
              {cat.icon}
              <span>{cat.label}</span>
            </button>
          ))}
        </div>

        <div className="columns-1 sm:columns-2 lg:columns-3 gap-4">
          {waterfallApps.map((app) => (
            <HomeWaterfallCard key={`${shuffleSeed}-${selectedCategory}-${app.fullName}`} app={app} locale={locale} />
          ))}
        </div>

        {selectedCategory !== 'all' && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => onOpenHub(`cat:${selectedCategory}`)}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold cursor-pointer transition-colors"
            >
              <span>{t.homeMoreInCategory}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
