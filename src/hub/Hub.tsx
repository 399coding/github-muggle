import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, WandSparkles, FolderOpen, Languages,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Compass,
  Cpu,
  Download,
  ExternalLink,
  Flame,
  Globe,
  Layers,
  RefreshCw,
  Search,
  Settings,
  Shuffle,
  Sparkles,
  Star,
  Trash2,
  Zap,
} from 'lucide-react';
import type { AIStatus, AppSettings, BookmarkItem, DownloadMirrorId, LocaleCode, SearchResultCard } from '../types';
import { formatCompactNumber, formatMsg, getDict, LOCALE_LIST } from '../i18n';
import { modelOrigins, translationOrigins, localModelUrl } from '../core/services';
import { DOWNLOAD_MIRRORS, normalizePrefix } from '../core/downloadMirror';
import { loadBookmarks, loadSettings, saveBookmarks, saveSettings, toggleBookmark } from '../core/storage';
import { ALTERNATIVE_SHORTCUTS, CURATED_APPS, type CuratedApp, type CuratedCategory } from '../core/curatedData';
import {
  fetchAlternativesLiveRepos,
  fetchCategoryLiveRepos,
  fetchFreshRisingRepos,
  fetchLatestRelease,
  fetchSurpriseBatch,
  searchGitHubRepos,
} from '../core/githubApi';
import { probeChromeAIStatus, translateQueryToEnglish, translateText } from '../core/aiEngine';
import { buildGitHubSearchUrl, buildMuggleRepoUrl, buildQuickRuleSearchQuery } from '../core/searchHelper';

type HubTab = 'discover' | 'search' | 'bookmarks' | 'settings';
type DiscoverMode = 'stroll' | 'fresh' | 'classic' | 'alternatives';
type PlatformFilter = 'all' | 'Windows' | 'macOS' | 'Linux' | 'Android' | 'iOS' | 'Web';

const PLATFORM_OPTIONS: PlatformFilter[] = ['all', 'Windows', 'macOS', 'Linux', 'Android', 'iOS', 'Web'];

const QUICK_SEARCH_CHIPS: Record<LocaleCode, string[]> = {
  'zh-CN': ['免费录屏软件', 'PDF编辑合并', '本地离线AI', '免费传文件', 'Photoshop替代', '开源小游戏'],
  'zh-TW': ['免費螢幕錄影', 'PDF合併工具', '離線免費AI', '跨平台傳檔', 'Photoshop替代', '開源小遊戲'],
  en: ['free screen recorder', 'PDF editor', 'offline AI chat', 'file transfer', 'Photoshop alternative', 'open source game'],
  ja: ['無料 画面録画', 'PDF 結合 編集', 'オフライン AI', 'ファイル共有', 'Photoshop 代替', '無料 ゲーム'],
  ko: ['무료 화면 녹화', 'PDF 편집', '오프라인 AI', '파일 전송', '포토샵 대체', '오픈소스 게임'],
  es: ['grabador de pantalla gratis', 'editor PDF', 'IA offline', 'enviar archivos', 'alternativa Photoshop', 'juegos gratis'],
};

const CURATED_FULL_NAMES = new Set(CURATED_APPS.map((a) => a.fullName.toLowerCase()));

function shuffleList<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function curatedToCard(app: CuratedApp, locale: LocaleCode): SearchResultCard {
  return {
    fullName: app.fullName,
    owner: app.owner,
    repo: app.repo,
    url: `https://github.com/${app.fullName}`,
    description: app.summaries[locale] || app.summaries.en,
    stars: app.starsApprox,
    language: '',
    updatedAt: '',
    topics: app.platforms,
    platforms: app.platforms,
    alternativeTo: app.alternativeTo,
    category: app.category,
    tierHint: app.tier,
    isCurated: true,
    isFresh: false,
  };
}

interface WaterfallCardProps {
  item: SearchResultCard;
  displayTitle?: string;
  displayDesc: string;
  originalDesc?: string;
  showBilingual?: boolean;
  locale: LocaleCode;
  saved: boolean;
  onToggleBookmark: (e: React.MouseEvent) => void;
}

const WaterfallCard: React.FC<WaterfallCardProps> = ({
  item,
  displayTitle,
  displayDesc,
  originalDesc,
  showBilingual,
  locale,
  saved,
  onToggleBookmark,
}) => {
  const t = getDict(locale);
  const [imgBroken, setImgBroken] = useState(false);

  return (
    <a
      href={buildMuggleRepoUrl(item.fullName)}
      target="_blank"
      rel="noopener noreferrer"
      className="break-inside-avoid mb-4 inline-block w-full group rounded-2xl bg-white border border-slate-200/90 hover:border-indigo-400 shadow-sm hover:shadow-card transition-all overflow-hidden no-underline"
    >
      {/* GitHub Social Preview Cover with graceful fallback */}
      {!imgBroken ? (
        <div className="w-full overflow-hidden bg-slate-100 border-b border-slate-100 relative">
          <img
            src={`https://opengraph.githubassets.com/1/${item.owner}/${item.repo}`}
            alt={item.repo}
            loading="lazy"
            onError={() => setImgBroken(true)}
            className="w-full h-auto block object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
          {item.isFresh && (
            <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-500 text-white shadow">
              <Flame className="w-3 h-3" />
              {t.hubFreshBadge}
            </span>
          )}
          {item.isCurated && !item.isFresh && (
            <span className="absolute top-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-600/90 text-white shadow">
              <Sparkles className="w-3 h-3 text-amber-300" />
              {t.hubCuratedBadge}
            </span>
          )}
        </div>
      ) : (
        <div
          className={`h-1 w-full ${
            item.isFresh
              ? 'bg-gradient-to-r from-rose-500 via-orange-400 to-amber-400'
              : item.isCurated
              ? 'bg-gradient-to-r from-indigo-600 via-violet-500 to-fuchsia-500'
              : 'bg-gradient-to-r from-slate-300 via-indigo-400 to-sky-400'
          }`}
        />
      )}

      <div className="p-4 space-y-2.5">
        {/* Owner avatar + Stars + Bookmark */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar owner={item.owner} />
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-400 truncate">{item.owner}</div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="inline-flex items-center gap-0.5 text-xs font-bold text-amber-600">
                  <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                  {item.isCurated ? '≈ ' : ''}{formatCompactNumber(item.stars, locale)}
                </span>
                {imgBroken && item.isFresh && (
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-rose-50 text-rose-600 border border-rose-200">
                    {t.hubFreshBadge}
                  </span>
                )}
                {imgBroken && item.isCurated && !item.isFresh && (
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-indigo-50 text-indigo-600 border border-indigo-200">
                    {t.hubCuratedBadge}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleBookmark}
            title={saved ? t.bookmarkSaved : t.bookmarkSave}
            className={`p-1.5 rounded-lg border cursor-pointer shrink-0 transition-colors ${
              saved
                ? 'bg-amber-50 border-amber-300 text-amber-600'
                : 'bg-slate-50 border-slate-200 text-slate-400 hover:text-indigo-600 hover:border-indigo-300'
            }`}
          >
            {saved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* Alternative badge */}
        {item.alternativeTo && (
          <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80">
            {t.hubAltToPrefix} {item.alternativeTo}
          </div>
        )}

        {/* Title */}
        <h3 className="font-bold text-sm text-slate-900 group-hover:text-indigo-600 leading-snug break-words">
          {displayTitle || item.repo}
        </h3>

        {/* Plain description */}
        <p className="text-[13px] text-slate-600 leading-relaxed break-words">
          {displayDesc || item.fullName}
        </p>

        {showBilingual && originalDesc && displayDesc !== originalDesc && (
          <p className="text-[11px] text-slate-400 leading-snug line-clamp-2 break-words">
            {originalDesc}
          </p>
        )}

        {/* Platforms / Topics chips */}
        {((item.platforms && item.platforms.length > 0) || item.topics.length > 0 || item.language) && (
          <div className="flex flex-wrap gap-1 pt-0.5">
            {(item.platforms || item.topics.slice(0, 3)).map((tag) => (
              <span
                key={tag}
                className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                  item.platforms
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                {tag}
              </span>
            ))}
            {!item.platforms && item.topics.length === 0 && item.language && (
              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 text-slate-600">
                {item.language}
              </span>
            )}
          </div>
        )}

        {/* Footer */}
        <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              window.open(`https://github.com/${item.fullName}/releases`, '_blank', 'noopener,noreferrer');
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 border border-slate-200/80 hover:border-emerald-200 text-[11px] font-semibold cursor-pointer transition-colors"
          >
            <Download className="w-3 h-3" />
            <span>{t.hubQuickDownloadLink}</span>
          </button>

          <span className="inline-flex items-center gap-1 font-bold text-indigo-600 shrink-0 text-[11px]">
            <span>{t.hubOpenInMuggle}</span>
            <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
          </span>
        </div>
      </div>
    </a>
  );
};

export const Hub: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [activeTab, setActiveTab] = useState<HubTab>('discover');
  const [discoverMode, setDiscoverMode] = useState<DiscoverMode>('stroll');
  const [category, setCategory] = useState<CuratedCategory>('all');
  const [platformFilter, setPlatformFilter] = useState<PlatformFilter>('all');

  const waterfallTopRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreLockRef = useRef(false);
  const appendMoreRef = useRef<() => void>(() => {});

  // Stroll / Surprise Me ("随便看看" + "整体换一批" + 无限下滑) state
  const [shuffleRound, setShuffleRound] = useState(0);
  const [strollBatchCursor, setStrollBatchCursor] = useState(0);
  const [strollItems, setStrollItems] = useState<SearchResultCard[]>([]);
  const [strollLoading, setStrollLoading] = useState(false);
  const [strollLoadingMore, setStrollLoadingMore] = useState(false);
  const [strollHasMore, setStrollHasMore] = useState(true);
  const [strollRateLimited, setStrollRateLimited] = useState(false);
  const [strollTranslated, setStrollTranslated] = useState<Record<string, string>>({});

  // Fresh & Rising ("新鲜爆火") state
  const [freshItems, setFreshItems] = useState<SearchResultCard[]>([]);
  const [freshPage, setFreshPage] = useState(1);
  const [freshLoading, setFreshLoading] = useState(false);
  const [freshLoadingMore, setFreshLoadingMore] = useState(false);
  const [freshHasMore, setFreshHasMore] = useState(true);
  const [freshRateLimited, setFreshRateLimited] = useState(false);
  const [freshTranslated, setFreshTranslated] = useState<Record<string, string>>({});

  // Classic category live feed state
  const [catLiveItems, setCatLiveItems] = useState<SearchResultCard[]>([]);
  const [catLivePage, setCatLivePage] = useState(1);
  const [catLiveLoading, setCatLiveLoading] = useState(false);
  const [catLiveLoadingMore, setCatLiveLoadingMore] = useState(false);
  const [catLiveHasMore, setCatLiveHasMore] = useState(true);
  const [catLiveRateLimited, setCatLiveRateLimited] = useState(false);
  const [catLiveTranslated, setCatLiveTranslated] = useState<Record<string, string>>({});

  // Alternatives live feed state
  const [altLiveItems, setAltLiveItems] = useState<SearchResultCard[]>([]);
  const [altLivePage, setAltLivePage] = useState(0);
  const [altLiveLoadingMore, setAltLiveLoadingMore] = useState(false);
  const [altLiveHasMore, setAltLiveHasMore] = useState(true);
  const [altLiveRateLimited, setAltLiveRateLimited] = useState(false);
  const [altLiveTranslated, setAltLiveTranslated] = useState<Record<string, string>>({});

  // Search tab state
  const [query, setQuery] = useState('');
  const [preferReady, setPreferReady] = useState(true);
  const [searchResults, setSearchResults] = useState<SearchResultCard[]>([]);
  const [searchPage, setSearchPage] = useState(1);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchLoadingMore, setSearchLoadingMore] = useState(false);
  const [searchHasMore, setSearchHasMore] = useState(true);
  const [searchRateLimited, setSearchRateLimited] = useState(false);
  const [searchTranslated, setSearchTranslated] = useState<Record<string, string>>({});
  const [lastEnglishQuery, setLastEnglishQuery] = useState('');

  // Bookmarks state
  const [bookmarks, setBookmarks] = useState<BookmarkItem[]>([]);
  const [checkFailed,setCheckFailed] = useState(false);
  const dirtyWrites = useRef(0);
  const [permissionError,setPermissionError] = useState('');
  const [checkingUpdates, setCheckingUpdates] = useState(false);

  // Settings / AI state
  const [aiStatus, setAiStatus] = useState<AIStatus | null>(null);
  const [savedToast, setSavedToast] = useState(false);

  useEffect(() => {
    const route = () => {
      const hash = location.hash.slice(1);
      if (['search','bookmarks','settings'].includes(hash)) setActiveTab(hash as HubTab);
      else {
        setActiveTab('discover');
        setDiscoverMode(['fresh','classic','alternatives'].includes(hash) ? hash as DiscoverMode : 'stroll');
      }
      window.scrollTo(0,0);
    };
    route();
    window.addEventListener('hashchange',route);
    const sync = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes.muggle_bookmarks_v1) loadBookmarks().then(setBookmarks);
      if (changes.muggle_settings_v1 && !dirtyWrites.current) loadSettings().then(setSettings);
    };
    chrome.storage.onChanged.addListener(sync);
    loadSettings().then((s) => {
      setSettings(s);
      probeChromeAIStatus(s.locale).then(setAiStatus);
    });
    loadBookmarks().then(setBookmarks);
    return () => {
      window.removeEventListener('hashchange',route);
      chrome.storage.onChanged.removeListener(sync);
    };
  }, []);
  useEffect(() => {
    if (!settings) return;
    document.documentElement.lang = settings.locale;
    const hash = activeTab === 'discover' && discoverMode !== 'stroll' ? discoverMode : activeTab;
    if (location.hash !== '#'+hash) history.replaceState(null,'','#'+hash);
  },[!!settings,settings?.locale,activeTab,discoverMode]);

  const locale: LocaleCode = settings?.locale || 'en';
  const t = getDict(locale);

  // Translate helper for live batches
  const translateBatch = async (
    items: SearchResultCard[],
    targetLocale: LocaleCode,
    setter: React.Dispatch<React.SetStateAction<Record<string, string>>>,
    isCancelled?: () => boolean,
    limit = 10
  ) => {
    const targets = items.filter((it) => !it.isCurated && !!it.description).slice(0, limit);
    if (targets.length === 0) return;
    const entries = await Promise.all(
      targets.map(async (item) => {
        const res = await translateText(item.description, targetLocale);
        return [item.fullName, res.translated] as const;
      })
    );
    if (isCancelled?.()) return;
    setter((prev) => {
      const next = { ...prev };
      for (const [k, v] of entries) {
        if (v) next[k] = v;
      }
      return next;
    });
  };

  // Mode 1: Stroll / Surprise Me ("随便看看" + "整体换一批")
  useEffect(() => {
    if (!settings || activeTab !== 'discover' || discoverMode !== 'stroll') return;
    let cancelled = false;

    const curatedPick = shuffleList(CURATED_APPS).slice(0, 8).map((a) => curatedToCard(a, locale));
    setStrollLoading(true);
    setStrollBatchCursor(shuffleRound);
    setStrollHasMore(true);
    setStrollRateLimited(false);
    // Immediately populate curated cards so the screen is never empty
    setStrollItems(curatedPick);

    fetchSurpriseBatch(shuffleRound).then(async ({ items, rateLimited }) => {
      if (cancelled) return;
      if (rateLimited || items.length === 0) {
        if (rateLimited) {
          setStrollRateLimited(true);
          setStrollHasMore(false);
        }
        // Graceful fallback: reshuffle a richer batch of curated apps
        setStrollItems(shuffleList(CURATED_APPS).slice(0, 16).map((a) => curatedToCard(a, locale)));
        setStrollLoading(false);
        return;
      }

      const curatedNames = new Set(curatedPick.map((c) => c.fullName.toLowerCase()));
      const liveUnique = items.filter((i) => !curatedNames.has(i.fullName.toLowerCase()));
      const mixed = shuffleList([...curatedPick, ...liveUnique]);
      setStrollItems(mixed);
      setStrollLoading(false);

      await translateBatch(liveUnique, locale, setStrollTranslated, () => cancelled, 10);
    });

    return () => {
      cancelled = true;
    };
  }, [settings?.locale, activeTab, discoverMode, shuffleRound]);

  // Mode 2: Fresh & Rising ("新鲜爆火")
  useEffect(() => {
    if (!settings || activeTab !== 'discover' || discoverMode !== 'fresh') return;
    let cancelled = false;
    setFreshLoading(true);
    setFreshRateLimited(false);
    setFreshHasMore(true);
    setFreshPage(1);

    fetchFreshRisingRepos(1).then(async ({ items, rateLimited }) => {
      if (cancelled) return;
      if (rateLimited) {
        setFreshRateLimited(true);
        setFreshHasMore(false);
        setFreshItems([]);
        setFreshLoading(false);
        return;
      }
      setFreshItems(items);
      if (items.length === 0) setFreshHasMore(false);
      setFreshLoading(false);
      await translateBatch(items, locale, setFreshTranslated, () => cancelled, 10);
    });

    return () => {
      cancelled = true;
    };
  }, [settings?.locale, activeTab, discoverMode]);

  // Mode 3: Classic Category Live Feed ("装机经典")
  useEffect(() => {
    if (!settings || activeTab !== 'discover' || discoverMode !== 'classic' || platformFilter !== 'all') return;
    setCatLiveItems([]);
    let cancelled = false;
    setCatLiveLoading(true);
    setCatLiveRateLimited(false);
    setCatLiveHasMore(true);
    setCatLivePage(1);

    fetchCategoryLiveRepos(category, 1).then(async ({ items, rateLimited }) => {
      if (cancelled) return;
      if (rateLimited) {
        setCatLiveRateLimited(true);
        setCatLiveHasMore(false);
        setCatLiveItems([]);
        setCatLiveLoading(false);
        return;
      }
      const deduped = items.filter((item) => !CURATED_FULL_NAMES.has(item.fullName.toLowerCase()));
      setCatLiveItems(deduped);
      setCatLiveLoading(false);
      await translateBatch(deduped, locale, setCatLiveTranslated, () => cancelled, 10);
    });

    return () => {
      cancelled = true;
    };
  }, [settings?.locale, activeTab, discoverMode, category, platformFilter]);

  const filteredCurated = useMemo(() => {
    return CURATED_APPS.filter((app) => {
      const catOk = category === 'all' || app.category === category;
      if (!catOk) return false;
      if (platformFilter === 'all') return true;
      return app.platforms.some((p) => p.toLowerCase() === platformFilter.toLowerCase());
    });
  }, [category, platformFilter]);

  const alternativeCuratedCards = useMemo(() => {
    return CURATED_APPS.filter((app) => {
      if (!app.alternativeTo) return false;
      if (platformFilter === 'all') return true;
      return app.platforms.some((p) => p.toLowerCase() === platformFilter.toLowerCase());
    }).map((a) => curatedToCard(a, locale));
  }, [platformFilter, locale]);

  const curatedTitleMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const app of CURATED_APPS) {
      map[app.fullName.toLowerCase()] = app.titles[locale] || app.titles.en;
    }
    return map;
  }, [locale]);

  const bookmarkedSet = useMemo(
    () => new Set(bookmarks.map((b) => b.fullName.toLowerCase())),
    [bookmarks]
  );

  // Reset scroll lock whenever tab, mode, category, or shuffle changes
  useEffect(() => {
    loadMoreLockRef.current = false;
  }, [activeTab, discoverMode, category, shuffleRound]);

  // Dual scroll trigger 1: IntersectionObserver with generous 600px rootMargin
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          appendMoreRef.current();
        }
      },
      { rootMargin: '600px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    !!settings,
    activeTab,
    discoverMode,
    category,
    strollLoading,
    freshLoading,
    catLiveLoading,
    searchLoading,
    strollHasMore,
    freshHasMore,
    catLiveHasMore,
    searchHasMore,
    altLiveHasMore,
    strollItems.length,
    freshItems.length,
    catLiveItems.length,
    searchResults.length,
    altLiveItems.length,
  ]);

  // Dual scroll trigger 2: throttled passive window scroll listener fallback
  useEffect(() => {
    if (!settings) return;
    let lastCheck = 0;
    const onScroll = () => {
      const now = Date.now();
      if (now - lastCheck < 150) return;
      lastCheck = now;
      const scrollBottom = window.innerHeight + window.scrollY;
      const docHeight = document.documentElement.scrollHeight;
      if (scrollBottom >= docHeight - 700) {
        appendMoreRef.current();
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [!!settings]);

  if (!settings) {
    return <div className="min-h-screen bg-slate-50" />;
  }

  const updateSettings = async (patch: Partial<AppSettings>) => {
    setSettings(prev => prev ? {...prev,...patch} : prev);
    dirtyWrites.current++;
    try { await saveSettings(patch); }
    finally { dirtyWrites.current--; }
    if (patch.locale) {
      probeChromeAIStatus(patch.locale).then(setAiStatus);
    }
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const authorize = async (on: boolean, origins: string[], patch: Partial<AppSettings>) => {
    setPermissionError('');
    try {
      if (on && !(await chrome.permissions.request({ origins }))) {
        setPermissionError(t.permissionDenied);
        return;
      }
      await updateSettings(patch);
      if (!on) await chrome.permissions.remove({ origins });
    } catch { setPermissionError(t.permissionDenied); }
  };

  const handleToggleCardBookmark = async (
    e: React.MouseEvent,
    item: SearchResultCard,
    displayDesc: string
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const res = await toggleBookmark({
      fullName: item.fullName,
      owner: item.owner,
      repo: item.repo,
      url: item.url,
      description: displayDesc,
      stars: item.stars,
      tier: item.tierHint,
    });
    setBookmarks(res.list);
  };

  const handleShuffleClick = () => {
    setActiveTab('discover');
    if (discoverMode !== 'stroll') {
      setDiscoverMode('stroll');
    }
    setShuffleRound((r) => r + 1);
    setTimeout(() => {
      waterfallTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleLoadMoreStroll = async () => {
    if (loadMoreLockRef.current || strollLoading || strollLoadingMore || !strollHasMore) return;
    if (strollItems.length >= 160) {
      setStrollHasMore(false);
      return;
    }
    loadMoreLockRef.current = true;
    const nextCursor = strollBatchCursor + 1;
    setStrollLoadingMore(true);
    try {
      const existing = new Set(strollItems.map((i) => i.fullName.toLowerCase()));
      const unseenCurated = shuffleList(
        CURATED_APPS.filter((a) => !existing.has(a.fullName.toLowerCase()))
      ).map((a) => curatedToCard(a, locale));

      const { items, rateLimited } = await fetchSurpriseBatch(nextCursor);
      setStrollBatchCursor(nextCursor);

      if (rateLimited || items.length === 0) {
        if (rateLimited) setStrollRateLimited(true);
        if (unseenCurated.length > 0) {
          const fallbackBatch = unseenCurated.slice(0, 10);
          setStrollItems((prev) => {
            const next = [...prev, ...fallbackBatch];
            if (next.length >= 160) setStrollHasMore(false);
            return next;
          });
        } else if (rateLimited || items.length === 0) {
          setStrollHasMore(false);
        }
        return;
      }

      const fresh = items.filter((it) => !existing.has(it.fullName.toLowerCase()));
      const batchToAdd = fresh.length > 0 ? fresh : unseenCurated.slice(0, 10);
      if (batchToAdd.length > 0) {
        setStrollItems((prev) => {
          const next = [...prev, ...batchToAdd];
          if (next.length >= 160) setStrollHasMore(false);
          return next;
        });
        // Fire-and-forget so slow translation never locks infinite scrolling
        void translateBatch(
          batchToAdd.filter((it) => !it.isCurated),
          locale,
          setStrollTranslated,
          undefined,
          8
        );
      } else {
        setStrollHasMore(false);
      }
    } finally {
      setStrollLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleLoadMoreFresh = async () => {
    if (loadMoreLockRef.current || freshLoading || freshLoadingMore || !freshHasMore || freshRateLimited) return;
    loadMoreLockRef.current = true;
    const nextPage = freshPage + 1;
    setFreshLoadingMore(true);
    try {
      const { items, rateLimited } = await fetchFreshRisingRepos(nextPage);
      if (rateLimited) {
        setFreshRateLimited(true);
        setFreshHasMore(false);
        return;
      }
      const existing = new Set(freshItems.map((i) => i.fullName.toLowerCase()));
      const fresh = items.filter((it) => !existing.has(it.fullName.toLowerCase()));
      setFreshPage(nextPage);
      if (fresh.length === 0 || nextPage >= 8) {
        setFreshHasMore(false);
      }
      if (fresh.length > 0) {
        setFreshItems((prev) => [...prev, ...fresh]);
        // Fire-and-forget translation
        void translateBatch(fresh, locale, setFreshTranslated, undefined, 8);
      }
    } finally {
      setFreshLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleLoadMoreCategory = async () => {
    if (loadMoreLockRef.current || catLiveLoading || catLiveLoadingMore || !catLiveHasMore || catLiveRateLimited) return;
    loadMoreLockRef.current = true;
    const nextPage = catLivePage + 1;
    setCatLiveLoadingMore(true);
    try {
      const { items, rateLimited } = await fetchCategoryLiveRepos(category, nextPage);
      if (rateLimited) {
        setCatLiveRateLimited(true);
        setCatLiveHasMore(false);
        return;
      }
      const existing = new Set([
        ...CURATED_FULL_NAMES,
        ...catLiveItems.map((i) => i.fullName.toLowerCase()),
      ]);
      const fresh = items.filter((it) => !existing.has(it.fullName.toLowerCase()));
      setCatLivePage(nextPage);
      if (nextPage >= 20) {
        setCatLiveHasMore(false);
      }
      if (fresh.length > 0) {
        setCatLiveItems((prev) => [...prev, ...fresh]);
        // Fire-and-forget translation
        void translateBatch(fresh, locale, setCatLiveTranslated, undefined, 8);
      }
    } finally {
      setCatLiveLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleLoadMoreAlternatives = async () => {
    if (loadMoreLockRef.current || altLiveLoadingMore || !altLiveHasMore || altLiveRateLimited) return;
    loadMoreLockRef.current = true;
    const nextPage = altLivePage + 1;
    setAltLiveLoadingMore(true);
    try {
      const { items, rateLimited } = await fetchAlternativesLiveRepos(nextPage);
      if (rateLimited) {
        setAltLiveRateLimited(true);
        setAltLiveHasMore(false);
        return;
      }
      const existing = new Set([
        ...CURATED_FULL_NAMES,
        ...altLiveItems.map((i) => i.fullName.toLowerCase()),
      ]);
      const fresh = items.filter((it) => !existing.has(it.fullName.toLowerCase()));
      setAltLivePage(nextPage);
      if (items.length === 0 || nextPage >= 6) {
        setAltLiveHasMore(false);
      }
      if (fresh.length > 0) {
        setAltLiveItems((prev) => [...prev, ...fresh]);
        // Fire-and-forget translation
        void translateBatch(fresh, locale, setAltLiveTranslated, undefined, 8);
      }
    } finally {
      setAltLiveLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleLoadMoreSearch = async () => {
    if (
      loadMoreLockRef.current ||
      !lastEnglishQuery ||
      searchLoading ||
      searchLoadingMore ||
      !searchHasMore ||
      searchRateLimited
    ) {
      return;
    }
    loadMoreLockRef.current = true;
    const nextPage = searchPage + 1;
    setSearchLoadingMore(true);
    try {
      const { items, rateLimited } = await searchGitHubRepos(lastEnglishQuery, nextPage);
      if (rateLimited) {
        setSearchRateLimited(true);
        setSearchHasMore(false);
        return;
      }
      const existing = new Set(searchResults.map((i) => i.fullName.toLowerCase()));
      const fresh = items.filter((it) => !existing.has(it.fullName.toLowerCase()));
      setSearchPage(nextPage);
      if (fresh.length === 0 || nextPage >= 6) {
        setSearchHasMore(false);
      }
      if (fresh.length > 0) {
        setSearchResults((prev) => [...prev, ...fresh]);
        // Fire-and-forget translation
        void translateBatch(fresh, locale, setSearchTranslated, undefined, 8);
      }
    } finally {
      setSearchLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleAppendMore = () => {
    if (activeTab === 'discover') {
      if (platformFilter !== 'all' && ['classic','alternatives'].includes(discoverMode)) return;
      if (discoverMode === 'stroll') handleLoadMoreStroll();
      else if (discoverMode === 'fresh') handleLoadMoreFresh();
      else if (discoverMode === 'classic') handleLoadMoreCategory();
      else if (discoverMode === 'alternatives') handleLoadMoreAlternatives();
    } else if (activeTab === 'search') {
      handleLoadMoreSearch();
    }
  };
  appendMoreRef.current = handleAppendMore;

  const runSearch = async (raw: string) => {
    if (!raw.trim() || searchLoading) return;
    setQuery(raw);
    setSearchLoading(true);
    setSearchRateLimited(false);
    setSearchHasMore(true);
    setSearchPage(1);
    setActiveTab('search');
    try {
      const ruleQ = buildQuickRuleSearchQuery(raw, preferReady);
      const englishQ = await translateQueryToEnglish(ruleQ);
      const finalQ = englishQ || ruleQ;
      setLastEnglishQuery(finalQ);
      const { items, rateLimited } = await searchGitHubRepos(finalQ, 1);
      if (rateLimited) {
        setSearchRateLimited(true);
        setSearchHasMore(false);
        setSearchResults([]);
        return;
      }
      setSearchResults(items);
      if (items.length === 0) setSearchHasMore(false);
      await translateBatch(items, locale, setSearchTranslated, undefined, 10);
    } finally {
      setSearchLoading(false);
    }
  };

  const handleCheckBookmarkUpdates = async () => {
    if (checkingUpdates || bookmarks.length === 0) return;
    setCheckingUpdates(true);
    setCheckFailed(false);
    try {
      const tags = new Map<string,string>();
      for (let i=0; i<bookmarks.length; i+=3) {
        const batch = await Promise.all(bookmarks.slice(i,i+3).map(async bm => {
          const {release,rateLimited} = await fetchLatestRelease(bm.owner,bm.repo,true);
          if (release?.tagName && !release.prerelease) tags.set(bm.fullName,release.tagName);
          return rateLimited;
        }));
        if (batch.some(Boolean)) break;
      }
      setCheckFailed(tags.size !== bookmarks.length);
      const updated = (await loadBookmarks()).map(bm => {
        const latestTag = tags.get(bm.fullName);
        if (!latestTag) return {...bm,latestTag:undefined,hasUpdate:false};
        const lastKnownTag = bm.lastKnownTag || bm.latestTag || latestTag;
        return {...bm,lastKnownTag,latestTag,hasUpdate:lastKnownTag !== latestTag};
      });
      setBookmarks(updated);
      await saveBookmarks(updated);
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleRemoveBookmark = async (fullName: string) => {
    const next = bookmarks.filter((b) => b.fullName !== fullName);
    setBookmarks(next);
    await saveBookmarks(next);
  };

  const categories: Array<{ id: CuratedCategory; label: string }> = [
    { id: 'all', label: t.hubCatAll },
    { id: 'productivity', label: t.hubCatProductivity },
    { id: 'ai', label: t.hubCatAI },
    { id: 'media', label: t.hubCatMedia },
    { id: 'privacy', label: t.hubCatPrivacy },
    { id: 'games', label: t.hubCatGames },
    { id: 'guides', label: t.hubCatGuides },
  ];

  const renderWaterfall = (
    items: SearchResultCard[],
    translationMap: Record<string, string>
  ) => (
    <div className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-4">
      {items.length === 0 && <div role="status" className="text-sm text-slate-600 py-4">{t.emptyFilter}</div>}
      {items.map((item) => {
        const displayDesc = item.isCurated
          ? item.description
          : translationMap[item.fullName] || item.description;
        const displayTitle = item.isCurated
          ? curatedTitleMap[item.fullName.toLowerCase()] || item.repo
          : item.repo;
        return (
          <WaterfallCard
            key={item.fullName}
            item={item}
            displayTitle={displayTitle}
            displayDesc={displayDesc}
            originalDesc={!item.isCurated ? item.description : undefined}
            showBilingual={settings.bilingualMode && !item.isCurated}
            locale={locale}
            saved={bookmarkedSet.has(item.fullName.toLowerCase())}
            onToggleBookmark={(e) => handleToggleCardBookmark(e, item, displayDesc)}
          />
        );
      })}
    </div>
  );

  const renderSkeletonWaterfall = () => (
    <div className="columns-1 sm:columns-2 lg:columns-3 xl:columns-4 gap-4">
      {[210, 150, 240, 170, 200, 160, 230, 180].map((h, idx) => (
        <div
          key={idx}
          className="break-inside-avoid mb-4 rounded-2xl bg-white border border-slate-200 overflow-hidden animate-pulse"
        >
          <div style={{ height: `${Math.round(h * 0.55)}px` }} className="bg-slate-200" />
          <div className="p-4 space-y-2.5">
            <div className="h-3.5 bg-slate-200 rounded w-3/4" />
            <div className="h-3 bg-slate-100 rounded w-full" />
            <div className="h-3 bg-slate-100 rounded w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* HEADER */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-md">
              <Sparkles className="w-5 h-5 text-amber-300" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-extrabold text-lg leading-tight text-slate-900">{t.hubTitle}</h1>
                <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>{t.hubCountBadge}</span>
                </span>
              </div>
              
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="text-xs font-mono text-slate-500 hidden md:block">v0.2.0</span>

            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 border border-slate-200">
              <Globe className="w-4 h-4 text-indigo-600" />
              <select
                value={locale}
                onChange={(e) => updateSettings({ locale: e.target.value as LocaleCode })}
                className="bg-transparent text-xs font-bold text-slate-700 border-0 focus:outline-none cursor-pointer"
              >
                {LOCALE_LIST.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* SUB NAV TABS */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto pb-2">
          <NavTab
            active={activeTab === 'discover'}
            onClick={() => setActiveTab('discover')}
            icon={<Compass className="w-4 h-4" />}
            label={t.hubTabDiscover}
          />
          <NavTab
            active={activeTab === 'search'}
            onClick={() => setActiveTab('search')}
            icon={<Search className="w-4 h-4" />}
            label={t.hubTabSearch}
          />
          <NavTab
            active={activeTab === 'bookmarks'}
            onClick={() => setActiveTab('bookmarks')}
            icon={<Bookmark className="w-4 h-4" />}
            label={`${t.hubTabBookmarks} (${bookmarks.length})`}
          />
          <NavTab
            active={activeTab === 'settings'}
            onClick={() => setActiveTab('settings')}
            icon={<Settings className="w-4 h-4" />}
            label={t.hubTabSettings}
          />
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-7">
        {/* TAB 1: DISCOVER — 4 MODES + WATERFALL + SHUFFLE */}
        {activeTab === 'discover' && (
          <div className="space-y-6">
            {/* Compact Hero Search Banner */}
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-indigo-700 via-violet-600 to-indigo-500 px-6 py-5 sm:px-7 text-white shadow-md">
              <div aria-hidden="true" className="hidden xl:block absolute right-0 top-0 h-full w-[30%] pointer-events-none">
                <div className="absolute inset-0 opacity-30" style={{backgroundImage:'radial-gradient(#fff 1px, transparent 1px)',backgroundSize:'20px 20px',maskImage:'linear-gradient(to right, transparent, black)'}} />
                <div className="absolute left-6 top-10 w-72 h-28 border border-white/30 rounded-[50%] -rotate-[18deg]" />
                <div className="absolute left-28 top-10 p-6 rounded-[30px] bg-white text-indigo-600 -rotate-12 shadow-xl"><WandSparkles className="w-16 h-16" strokeWidth={1.7}/></div>
                <div className="absolute left-7 bottom-8 p-3 bg-amber-300 text-amber-950 rounded-2xl rotate-12 shadow-lg"><FolderOpen size={34}/></div>
                <div className="absolute right-10 top-6 p-3 bg-teal-200 text-teal-950 rounded-2xl rotate-12 shadow-lg"><Languages size={34}/></div>
                <Sparkles className="absolute left-12 top-5 text-yellow-200" size={28}/><Sparkles className="absolute right-16 bottom-8 text-yellow-200" size={32}/>
              </div>
              <div className="relative max-w-3xl space-y-2.5">
                <h2 className="text-2xl sm:text-[26px] font-extrabold tracking-tight">{t.homeWelcomeTitle}</h2>
                
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runSearch(query);
                  }}
                  className="flex flex-col sm:flex-row gap-2 pt-1"
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={t.hubSearchPlaceholder}
                      className="w-full pl-10 pr-4 py-3 rounded-2xl bg-white text-slate-900 placeholder-slate-400 text-sm font-medium focus:outline-none focus:ring-4 focus:ring-white/30"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-6 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm cursor-pointer border-0 shadow shrink-0"
                  >
                    {t.popupSearchBtn}
                  </button>
                </form>

                {/* Quick search chips */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {(QUICK_SEARCH_CHIPS[locale] || QUICK_SEARCH_CHIPS.en).map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => runSearch(chip)}
                      className="px-3 py-1 rounded-full bg-white/15 hover:bg-white/25 text-xs font-medium text-white border border-white/20 cursor-pointer transition-colors"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* 4-Mode Discovery Bar + Shuffle Button */}
            <div
              ref={waterfallTopRef}
              className="scroll-mt-32 flex flex-wrap items-center justify-between gap-3 bg-white border border-slate-200/90 rounded-2xl p-2.5 shadow-sm"
            >
              <div className="flex flex-wrap gap-1.5">
                <ModeButton
                  active={discoverMode === 'stroll'}
                  onClick={() => setDiscoverMode('stroll')}
                  icon={<Shuffle className="w-4 h-4" />}
                  label={t.hubModeStroll}
                />
                <ModeButton
                  active={discoverMode === 'fresh'}
                  onClick={() => setDiscoverMode('fresh')}
                  icon={<Flame className="w-4 h-4" />}
                  label={t.hubModeFresh}
                />
                <ModeButton
                  active={discoverMode === 'classic'}
                  onClick={() => setDiscoverMode('classic')}
                  icon={<Sparkles className="w-4 h-4" />}
                  label={t.hubModeClassic}
                />
                <ModeButton
                  active={discoverMode === 'alternatives'}
                  onClick={() => setDiscoverMode('alternatives')}
                  icon={<Zap className="w-4 h-4" />}
                  label={t.hubModeAlternatives}
                />
              </div>

              <button
                type="button"
                onClick={handleShuffleClick}
                disabled={strollLoading && discoverMode === 'stroll'}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 hover:from-amber-300 hover:to-orange-300 text-slate-950 font-extrabold text-xs cursor-pointer border-0 shadow-sm transition-all active:scale-95 disabled:opacity-70"
              >
                <Shuffle className={`w-4 h-4 ${strollLoading && discoverMode === 'stroll' ? 'animate-spin' : ''}`} />
                <span>{strollLoading && discoverMode === 'stroll' ? t.hubShuffling : t.hubShuffleBtn}</span>
              </button>
            </div>

            {/* MODE: STROLL (随便看看 + 顶部整体换一批 + 下滑无限瀑布流) */}
            {discoverMode === 'stroll' && (
              <section className="space-y-5">
                {strollItems.length === 0 ? (
                  renderSkeletonWaterfall()
                ) : (
                  renderWaterfall(strollItems, strollTranslated)
                )}

                {strollRateLimited && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                    {t.rateLimitHint}
                  </div>
                )}

                {strollHasMore && !strollRateLimited && (
                  <div ref={sentinelRef} className="flex justify-center py-4">
                    {strollLoadingMore ? (
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{t.hubLoadingMore}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleLoadMoreStroll}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-bold text-indigo-700 shadow-sm cursor-pointer transition-all"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t.hubLoadMoreBtn}</span>
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* MODE: FRESH & RISING (新鲜爆火) */}
            {discoverMode === 'fresh' && (
              <section className="space-y-5">
                {freshLoading ? (
                  renderSkeletonWaterfall()
                ) : freshRateLimited ? (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                    {t.rateLimitHint}
                  </div>
                ) : (
                  <>
                    {renderWaterfall(freshItems, freshTranslated)}
                    {freshItems.length > 0 && freshHasMore && (
                      <div ref={sentinelRef} className="flex justify-center py-4">
                        {freshLoadingMore ? (
                          <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>{t.hubLoadingMore}</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={handleLoadMoreFresh}
                            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-bold text-indigo-700 shadow-sm cursor-pointer transition-all"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>{t.hubLoadMoreBtn}</span>
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* MODE: CLASSIC (装机经典 — Category + Platform filters + Auto Live Feed) */}
            {discoverMode === 'classic' && (
              <section className="space-y-5">
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-2">
                    {categories.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategory(cat.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer border transition-all ${
                          category === cat.id
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <span>{cat.label}</span>
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Layers className="w-3.5 h-3.5 text-slate-400 mr-0.5" />
                    {PLATFORM_OPTIONS.map((pf) => (
                      <button
                        key={pf}
                        type="button"
                        onClick={() => setPlatformFilter(pf)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                          platformFilter === pf
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        {pf === 'all' ? t.hubFilterAllPlatforms : pf}
                      </button>
                    ))}
                  </div>
                </div>

                {renderWaterfall(
                  [
                    ...filteredCurated.map((a) => curatedToCard(a, locale)),
                    ...(platformFilter === 'all' ? catLiveItems : []),
                  ],
                  catLiveTranslated
                )}

                {platformFilter === 'all' && catLiveLoading && (
                  <div className="text-center text-xs text-slate-500 py-2">{t.hubLoadingMore}</div>
                )}

                {platformFilter === 'all' && catLiveRateLimited && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                    {t.rateLimitHint}
                  </div>
                )}

                {platformFilter === 'all' && !catLiveLoading && !catLiveRateLimited && catLiveHasMore && (
                  <div ref={sentinelRef} className="flex justify-center py-4">
                    {catLiveLoadingMore ? (
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{t.hubLoadingMore}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleLoadMoreCategory}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-bold text-indigo-700 shadow-sm cursor-pointer transition-all"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t.hubLoadMoreBtn}</span>
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* MODE: FREE ALTERNATIVES (收费平替) */}
            {discoverMode === 'alternatives' && (
              <section className="space-y-5">
                <div className="rounded-2xl bg-white border border-slate-200/90 p-4 shadow-sm flex flex-wrap items-center gap-3">
                  <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-700 bg-indigo-50 px-3 py-1.5 rounded-xl border border-indigo-200/70 shrink-0">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                    <span>{t.hubAltStripTitle}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ALTERNATIVE_SHORTCUTS.map((alt) => (
                      <button
                        key={alt.query}
                        type="button"
                        onClick={() => runSearch(alt.query)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-semibold text-slate-700 hover:text-indigo-700 cursor-pointer transition-colors"
                      >
                        <span>{alt.label[locale] || alt.label.en}</span>
                        <ArrowRight className="w-3 h-3 opacity-60" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-slate-400 mr-0.5" />
                  {PLATFORM_OPTIONS.map((pf) => (
                    <button
                      key={pf}
                      type="button"
                      onClick={() => setPlatformFilter(pf)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border transition-colors ${
                        platformFilter === pf
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      {pf === 'all' ? t.hubFilterAllPlatforms : pf}
                    </button>
                  ))}
                </div>

                {renderWaterfall([...alternativeCuratedCards, ...(platformFilter === 'all' ? altLiveItems : [])], altLiveTranslated)}

                {platformFilter === 'all' && altLiveRateLimited && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                    {t.rateLimitHint}
                  </div>
                )}

                {platformFilter === 'all' && altLiveHasMore && !altLiveRateLimited && (
                  <div ref={sentinelRef} className="flex justify-center py-4">
                    {altLiveLoadingMore ? (
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{t.hubLoadingMore}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleLoadMoreAlternatives}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-bold text-indigo-700 shadow-sm cursor-pointer transition-all"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t.hubLoadMoreBtn}</span>
                      </button>
                    )}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* TAB 2: PLAIN-LANGUAGE SEARCH (WATERFALL) */}
        {activeTab === 'search' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch(query);
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={t.hubSearchPlaceholder}
                    className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-50 border border-slate-200 focus:border-indigo-500 focus:bg-white text-sm focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searchLoading}
                  className="px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-sm cursor-pointer border-0"
                >
                  {searchLoading ? t.translating : t.popupSearchBtn}
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={preferReady}
                    onChange={(e) => setPreferReady(e.target.checked)}
                    className="accent-indigo-600 rounded"
                  />
                  <span>{t.popupReadyOnly}</span>
                </label>

                {lastEnglishQuery && (
                  <a
                    href={buildGitHubSearchUrl(lastEnglishQuery, true)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-indigo-600 hover:underline font-medium no-underline"
                  >
                    <span>GitHub Query: {lastEnglishQuery}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            </div>

            {searchLoading ? (
              renderSkeletonWaterfall()
            ) : searchRateLimited ? (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                {t.rateLimitHint}
              </div>
            ) : searchResults.length > 0 ? (
              <>
                {renderWaterfall(searchResults, searchTranslated)}
                {searchHasMore && (
                  <div ref={sentinelRef} className="flex justify-center py-4">
                    {searchLoadingMore ? (
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{t.hubLoadingMore}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleLoadMoreSearch}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-bold text-indigo-700 shadow-sm cursor-pointer transition-all"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t.hubLoadMoreBtn}</span>
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="py-16 text-center space-y-3">
                <p className="text-sm text-slate-500">{t.hubSearchPlaceholder}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {(QUICK_SEARCH_CHIPS[locale] || QUICK_SEARCH_CHIPS.en).map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => runSearch(chip)}
                      className="px-3.5 py-1.5 rounded-full bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: MY SAVED APPS & UPDATE CHECKER */}
        {activeTab === 'bookmarks' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold text-slate-900">{t.hubTabBookmarks}</h2>
              {bookmarks.length > 0 && (
                <button
                  type="button"
                  onClick={handleCheckBookmarkUpdates}
                  disabled={checkingUpdates}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-bold text-xs cursor-pointer border-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdates ? 'animate-spin' : ''}`} />
                  <span>{checkingUpdates ? t.hubCheckingUpdates : t.hubCheckUpdates}</span>
                </button>
              )}
            </div>

            {checkFailed && <p role="status" className="text-sm text-amber-800">{t.checkFailed}</p>}
            {bookmarks.length === 0 ? (
              <div className="rounded-2xl bg-white border border-dashed border-slate-300 p-12 text-center text-sm text-slate-500">
                {t.hubEmptyBookmarks}
              </div>
            ) : (
              <div className="columns-1 md:columns-2 lg:columns-3 gap-4">
                {bookmarks.map((bm) => (
                  <div
                    key={bm.fullName}
                    className="break-inside-avoid mb-4 rounded-2xl bg-white border border-slate-200 p-5 shadow-sm flex flex-col justify-between gap-4"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar owner={bm.owner} />
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-900 truncate">{bm.repo}</div>
                            <div className="text-[11px] text-slate-400 font-mono truncate">{bm.fullName}</div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveBookmark(bm.fullName)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 bg-transparent border-0 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <p className="mt-2.5 text-xs text-slate-600 leading-relaxed line-clamp-3">
                        {bm.description}
                      </p>

                      {bm.hasUpdate && bm.latestTag ? (
                        <div className="mt-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>{formatMsg(t.hubUpdateAvailable, { tag: bm.latestTag })}</span>
                        </div>
                      ) : bm.latestTag ? (
                        <div className="mt-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                          <span>
                            {t.hubUpToDate} ({bm.latestTag})
                          </span>
                        </div>
                      ) : null}
                    </div>

                    <a
                      href={buildMuggleRepoUrl(bm.fullName)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 font-bold text-xs no-underline transition-colors"
                    >
                      <span>{t.hubOpenInMuggle}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: SETTINGS & FREE AI DIAGNOSTICS */}
        {activeTab === 'settings' && (
          <div className="max-w-3xl mx-auto space-y-6">
            {savedToast && (
              <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-lg flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>{t.settingsSaveSuccess}</span>
              </div>
            )}

            <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-sm">
              <h2 className="font-bold text-base text-slate-900">{t.settingsGeneral}</h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-600">{t.settingsLanguage}</span>
                  <select
                    value={settings.locale}
                    onChange={(e) => updateSettings({ locale: e.target.value as LocaleCode })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50"
                  >
                    {LOCALE_LIST.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.nativeName} ({l.code})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-semibold text-slate-600">{t.settingsTheme}</span>
                  <select
                    value={settings.theme}
                    onChange={(e) => updateSettings({ theme: e.target.value as AppSettings['theme'] })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm bg-slate-50"
                  >
                    <option value="auto">{t.settingsThemeAuto}</option>
                    <option value="light">{t.settingsThemeLight}</option>
                    <option value="dark">{t.settingsThemeDark}</option>
                  </select>
                </label>
              </div>

              <div className="space-y-3 pt-2">
                <ToggleRow
                  label={t.autoTransformLabel}
                  checked={settings.autoTransform}
                  onChange={(v) => updateSettings({ autoTransform: v })}
                />
                <ToggleRow
                  label={t.floatingBtnLabel}
                  checked={settings.showFloatingButton}
                  onChange={(v) => updateSettings({ showFloatingButton: v })}
                />
                <ToggleRow
                  label={t.bilingualLabel}
                  checked={settings.bilingualMode}
                  onChange={(v) => updateSettings({ bilingualMode: v })}
                />
              </div>
            </section>

            <section className="rounded-2xl bg-gradient-to-br from-indigo-50/80 to-white border border-indigo-200/80 p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-base text-indigo-950">
                <Zap className="w-5 h-5 text-indigo-600" />
                <span>{t.settingsAiDiagnostics}</span>
              </div>
              <ToggleRow label={t.webOpt} checked={settings.webTranslation}
                onChange={v => authorize(v, translationOrigins, {webTranslation:v})} />
              <p className="text-xs text-slate-600 leading-relaxed">{t.settingsAiExplain}</p>
              {permissionError && <p role="alert" className="text-sm text-rose-700">{permissionError}</p>}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatusPill title="Translator API" state={aiStatus?.translatorState || 'checking'} />
                <StatusPill title="Summarizer API" state={aiStatus?.summarizerState || 'checking'} />
                <StatusPill title="Gemini Nano (Prompt)" state={aiStatus?.promptState || 'checking'} />
              </div>
            </section>

            <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-base text-slate-900">
                <Cpu className="w-5 h-5 text-violet-600" />
                <span>{t.settingsByokTitle}</span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">{t.settingsByokDesc}</p>

              <ToggleRow
                label={t.settingsByokEnable}
                checked={settings.byok.enabled}
                onChange={v => authorize(v, [modelOrigins[settings.byok.provider]], {byok:{...settings.byok,enabled:v}})}
              />

              {permissionError && <p role="alert" className="text-sm text-rose-700">{permissionError}</p>}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-slate-600">{t.settingsProvider}</span>
                    <select
                      value={settings.byok.provider}
                      onChange={(e) => {
                        const prov = e.target.value as AppSettings['byok']['provider'];
                        const defaultModels = {
                          gemini: 'gemini-2.5-flash',
                          groq: 'llama-3.3-70b-versatile',
                          openrouter: 'meta-llama/llama-3.3-70b-instruct:free',
                          ollama: 'qwen2.5:7b',
                        };
                        void authorize(false, [modelOrigins[settings.byok.provider]], {
                          byok: {...settings.byok,provider:prov,model:defaultModels[prov],apiKey:'',enabled:false}
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                    >
                      <option value="gemini">Google AI Studio (Gemini)</option>
                      <option value="groq">Groq</option>
                      <option value="openrouter">OpenRouter</option>
                      <option value="ollama">Local Ollama (localhost:11434)</option>
                    </select>
                  </label>

                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-slate-600">{t.settingsModel}</span>
                    <input
                      type="text"
                      value={settings.byok.model}
                      onChange={(e) =>
                        updateSettings({ byok: { ...settings.byok, model: e.target.value } })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50"
                    />
                  </label>

                  {settings.byok.provider !== 'ollama' ? (
                    <label className="space-y-1 block sm:col-span-2">
                      <span className="text-xs font-semibold text-slate-600">{t.settingsApiKey}</span>
                      <input
                        type="password"
                        value={settings.byok.apiKey}
                        onChange={(e) =>
                          updateSettings({ byok: { ...settings.byok, apiKey: e.target.value } })
                        }
                        placeholder="AIza... / gsk_... / sk-or-..."
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 font-mono"
                      />
                    </label>
                  ) : (
                    <label className="space-y-1 block sm:col-span-2">
                      <span className="text-xs font-semibold text-slate-600">Ollama URL</span>
                      <input
                        type="text"
                        value={settings.byok.ollamaUrl}
                        onChange={(e) =>
                          updateSettings({ byok: { ...settings.byok, ollamaUrl: e.target.value } })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs bg-slate-50 font-mono"
                      />
                    </label>
                  )}
                </div>
              {settings.byok.provider === 'ollama' && !localModelUrl(settings.byok.ollamaUrl) &&
                <p className="text-xs text-rose-700" role="alert">http://localhost:11434</p>}
            </section>

            <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-base text-slate-900">
                <Download className="w-5 h-5 text-emerald-600" />
                <span>{t.settingsMirrorTitle}</span>
              </div>
              <p className="text-xs text-slate-500 leading-relaxed">{t.downloadMirrorHint}</p>
              {settings.downloadMirror === 'custom' && !normalizePrefix(settings.customMirrorUrl) &&
                <p role="status" className="text-amber-800 text-xs">HTTPS → {t.downloadMirrorDirect}</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1 block">
                  <span className="text-xs font-semibold text-slate-600">{t.downloadMirrorLabel}</span>
                  <select
                    value={settings.downloadMirror}
                    onChange={(e) =>
                      updateSettings({ downloadMirror: e.target.value as DownloadMirrorId })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-slate-50"
                  >
                    {DOWNLOAD_MIRRORS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id === 'direct'
                          ? t.downloadMirrorDirect
                          : m.id === 'custom'
                          ? t.downloadMirrorCustom
                          : formatMsg(t.downloadMirrorFast, { name: m.name })}
                      </option>
                    ))}
                  </select>
                </label>

                {settings.downloadMirror === 'custom' && (
                  <label className="space-y-1 block">
                    <span className="text-xs font-semibold text-slate-600">{t.downloadMirrorCustom}</span>
                    <input
                      type="text"
                      value={settings.customMirrorUrl}
                      onChange={(e) => updateSettings({ customMirrorUrl: e.target.value })}
                      aria-invalid={!normalizePrefix(settings.customMirrorUrl)}
                      placeholder={t.settingsCustomMirrorPlaceholder}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-slate-50 font-mono"
                    />
                  </label>
                )}
              </div>
            </section>

            <section className="rounded-2xl bg-white border border-slate-200 p-6 space-y-3 shadow-sm">
              <h3 className="font-bold text-sm text-slate-900">{t.settingsGithubTokenTitle}</h3>
              <p className="text-xs text-slate-500">{t.settingsGithubTokenDesc}</p>
              <input
                type="password"
                value={settings.githubToken}
                onChange={(e) => updateSettings({ githubToken: e.target.value })}
                placeholder="ghp_... (optional)"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-slate-50 font-mono"
              />
            </section>
          </div>
        )}
      </main>
    </div>
  );
};

const NavTab: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}> = ({ active, onClick, icon, label }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer border-0 transition-all ${
      active
        ? 'bg-indigo-600 text-white shadow-sm'
        : 'bg-transparent text-slate-600 hover:bg-slate-100'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);

function Avatar({owner}:{owner:string}) {
  const [broken,setBroken] = useState(false);
  const tones=['bg-indigo-100 text-indigo-700','bg-teal-100 text-teal-800','bg-sky-100 text-sky-800','bg-orange-100 text-orange-800','bg-violet-100 text-violet-800'];
  return broken ? <span aria-hidden className={'w-9 h-9 rounded-xl grid place-items-center shrink-0 font-bold '+tones[owner.charCodeAt(0)%tones.length]}>{owner.charAt(0).toUpperCase()}</span>
    : <img src={`https://github.com/${owner}.png?size=80`} onError={()=>setBroken(true)} alt="" loading="lazy" className="w-9 h-9 rounded-xl border border-slate-200 shrink-0 object-cover" />;
}

const ModeButton: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}> = ({ active, onClick, icon, label }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer border transition-all ${
      active
        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
        : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:border-indigo-300 hover:text-indigo-700'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);

const ToggleRow: React.FC<{
  label: string;
  checked: boolean;
  onChange: (val: boolean) => void;
}> = ({ label, checked, onChange }) => (
  <label className="flex items-center justify-between gap-3 py-1 cursor-pointer">
    <span className="text-sm text-slate-700">{label}</span>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="accent-indigo-600 w-4 h-4 rounded"
    />
  </label>
);

const StatusPill: React.FC<{ title: string; state: string }> = ({ title, state }) => {
  const ok = state === 'available' || state === 'readily';
  const downloadable = state === 'downloadable' || state === 'downloading';
  return (
    <div className="rounded-xl bg-white border border-slate-200 p-3 flex items-center justify-between gap-2">
      <span className="text-xs font-bold text-slate-700">{title}</span>
      <span
        className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
          ok
            ? 'bg-emerald-100 text-emerald-700'
            : downloadable
            ? 'bg-amber-100 text-amber-700'
            : 'bg-slate-100 text-slate-500'
        }`}
      >
        {state}
      </span>
    </div>
  );
};
