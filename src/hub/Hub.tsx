import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight, WandSparkles, FolderOpen, Languages,
  BookOpen,
  Bookmark,
  BookmarkCheck,
  CheckCircle2,
  Compass,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Flame,
  Gamepad2,
  Globe,
  Layers,
  Music,
  PackageCheck,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Shuffle,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  TrendingUp,
  Wrench,
  Zap,
} from 'lucide-react';
import type { AIStatus, AiSearchResult, AppSettings, BookmarkItem, DownloadMirrorId, LocaleCode, SearchResultCard } from '../types';
import { formatCompactNumber, formatMsg, getDict, LOCALE_LIST } from '../i18n';
import { modelOrigins, localModelUrl } from '../core/services';
import { AI_PROVIDERS, getAIProviderMeta, GITHUB_TOKEN_CREATE_URL } from '../core/aiProviders';
import { DOWNLOAD_MIRRORS, normalizePrefix } from '../core/downloadMirror';
import { loadBookmarks, loadSettings, saveBookmarks, saveSettings, toggleBookmark } from '../core/storage';
import { ALTERNATIVE_SHORTCUTS, CURATED_APPS, type CuratedApp, type CuratedCategory } from '../core/curatedData';
import {
  fetchAlternativesLiveRepos,
  fetchCategoryLiveRepos,
  fetchFreshRisingRepos,
  fetchHotTrendingRepos,
  fetchLatestRelease,
  fetchReadyAppsLiveRepos,
  fetchSurpriseBatch,
  searchGitHubRepos,
} from '../core/githubApi';
import { probeChromeAIStatus, runAiLiveGitHubSearch, translateManyTexts, translateQueryToEnglish } from '../core/aiEngine';
import { buildGitHubSearchUrl, buildMuggleRepoUrl, buildQuickRuleSearchQuery, cleanRepoDescription } from '../core/searchHelper';

type HubTab = 'discover' | 'search' | 'bookmarks' | 'settings';
type DiscoverMode = 'stroll' | 'trending' | 'fresh' | 'ready' | 'classic' | 'alternatives';
type PlatformFilter = 'all' | 'Windows' | 'macOS' | 'Linux' | 'Android' | 'iOS' | 'Web';
type FreshWindowDays = 7 | 30 | 90;

const VALID_CATEGORIES = new Set<CuratedCategory>([
  'all',
  'productivity',
  'ai',
  'media',
  'music',
  'reading',
  'mobile',
  'webtools',
  'privacy',
  'games',
  'guides',
]);

const PLATFORM_OPTIONS: PlatformFilter[] = ['all', 'Windows', 'macOS', 'Linux', 'Android', 'iOS', 'Web'];

const QUICK_SEARCH_CHIPS: Record<LocaleCode, string[]> = {
  'zh-CN': ['有什么好用的开源浏览器', '免费无水印录屏软件', '离线免费的 AI 聊天工具', 'PDF 编辑合并神器', '像 AirDrop 一样传文件', '类似 Photoshop 的免费修图'],
  'zh-TW': ['有什麼好用的開源瀏覽器', '免費無浮水印螢幕錄影', '離線免費的 AI 聊天工具', 'PDF 編輯合併工具', '跨平台免登入傳檔', '類似 Photoshop 的修圖軟體'],
  en: ['best open-source browser', 'free screen recorder', 'offline AI chat app', 'PDF editor & merger', 'AirDrop alternative', 'Photoshop alternative'],
  ja: ['おすすめのオープンソースブラウザ', '無料で透かしなしの画面録画', 'オフライン AI チャット', 'PDF 結合・編集ツール', '端末間の無料ファイル共有', 'Photoshop 代替ソフト'],
  ko: ['추천 오픈소스 브라우저', '무료 워터마크 없는 화면 녹화', '오프라인 AI 채팅 앱', 'PDF 편집 병합 도구', '무료 파일 전송 앱', '포토샵 대체 무료 앱'],
  es: ['mejor navegador open-source', 'grabador de pantalla gratis', 'chat IA offline gratis', 'editor y unión de PDF', 'alternativa a AirDrop', 'alternativa a Photoshop'],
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
        <div className="w-full overflow-hidden bg-slate-100 border-b border-slate-100">
          <img
            src={`https://opengraph.githubassets.com/1/${item.owner}/${item.repo}`}
            alt={item.repo}
            loading="lazy"
            onError={() => setImgBroken(true)}
            className="w-full h-auto block object-cover group-hover:scale-[1.03] transition-transform duration-300"
          />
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
                {item.isFresh && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-rose-50 text-rose-600 border border-rose-200">
                    <Flame className="w-2.5 h-2.5" />
                    {t.hubFreshBadge}
                  </span>
                )}
                {item.isCurated && !item.isFresh && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-indigo-50 text-indigo-600 border border-indigo-200">
                    <Sparkles className="w-2.5 h-2.5" />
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
        <p className="text-[13px] text-slate-600 leading-relaxed break-words line-clamp-4">
          {cleanRepoDescription(displayDesc, 180) || item.fullName}
        </p>

        {showBilingual && originalDesc && displayDesc !== originalDesc && (
          <p className="text-[11px] text-slate-400 leading-snug line-clamp-2 break-words">
            {cleanRepoDescription(originalDesc, 140)}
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
  const [freshWindowDays, setFreshWindowDays] = useState<FreshWindowDays>(30);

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

  // Hot Trending ("全站飙升榜") state
  const [trendingItems, setTrendingItems] = useState<SearchResultCard[]>([]);
  const [trendingPage, setTrendingPage] = useState(1);
  const [trendingLoading, setTrendingLoading] = useState(false);
  const [trendingLoadingMore, setTrendingLoadingMore] = useState(false);
  const [trendingHasMore, setTrendingHasMore] = useState(true);
  const [trendingRateLimited, setTrendingRateLimited] = useState(false);
  const [trendingTranslated, setTrendingTranslated] = useState<Record<string, string>>({});

  // Ready-to-Install ("双击即装榜") live feed state
  const [readyLiveItems, setReadyLiveItems] = useState<SearchResultCard[]>([]);
  const [readyLivePage, setReadyLivePage] = useState(1);
  const [readyLiveLoading, setReadyLiveLoading] = useState(false);
  const [readyLiveLoadingMore, setReadyLiveLoadingMore] = useState(false);
  const [readyLiveHasMore, setReadyLiveHasMore] = useState(true);
  const [readyLiveRateLimited, setReadyLiveRateLimited] = useState(false);
  const [readyLiveTranslated, setReadyLiveTranslated] = useState<Record<string, string>>({});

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
  const [searchMode, setSearchMode] = useState<'ai' | 'keyword'>('ai');
  const [aiStage, setAiStage] = useState<null | 'planning' | 'searching' | 'ranking'>(null);
  const [aiStageCount, setAiStageCount] = useState(0);
  const [aiResult, setAiResult] = useState<AiSearchResult | null>(null);
  const [pendingAskQuery, setPendingAskQuery] = useState<string | null>(null);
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
  const [showApiKey, setShowApiKey] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [settingsAnchor, setSettingsAnchor] = useState<'ai' | 'token' | null>(null);
  const [aiTestState, setAiTestState] = useState<{ status: 'idle' | 'testing' | 'ok' | 'fail'; message?: string }>({ status: 'idle' });
  const [tokenTestState, setTokenTestState] = useState<{ status: 'idle' | 'testing' | 'ok' | 'invalid' | 'error'; limit?: number; remaining?: number; message?: string }>({ status: 'idle' });

  useEffect(() => {
    const route = () => {
      const hash = location.hash.slice(1);
      if (hash === 'ai' || hash === 'token') {
        setActiveTab('settings');
        setSettingsAnchor(hash);
      } else if (hash.startsWith('ask:')) {
        let decoded = '';
        try {
          decoded = decodeURIComponent(hash.slice(4));
        } catch {
          decoded = hash.slice(4);
        }
        setActiveTab('search');
        setSettingsAnchor(null);
        if (decoded.trim()) {
          setQuery(decoded.trim());
          setPendingAskQuery(decoded.trim());
        }
      } else if (hash.startsWith('cat:')) {
        const catId = hash.slice(4) as CuratedCategory;
        setActiveTab('discover');
        setDiscoverMode('classic');
        setCategory(VALID_CATEGORIES.has(catId) ? catId : 'all');
        setSettingsAnchor(null);
      } else if (['search', 'bookmarks', 'settings'].includes(hash)) {
        setActiveTab(hash as HubTab);
        setSettingsAnchor(null);
      } else {
        setActiveTab('discover');
        setDiscoverMode(
          ['trending', 'fresh', 'ready', 'classic', 'alternatives'].includes(hash)
            ? (hash as DiscoverMode)
            : 'stroll'
        );
        setSettingsAnchor(null);
      }
      if (hash !== 'ai' && hash !== 'token' && !hash.startsWith('cat:') && !hash.startsWith('ask:')) window.scrollTo(0, 0);
    };
    route();
    window.addEventListener('hashchange',route);
    const sync = (changes: Record<string, chrome.storage.StorageChange>) => {
      if (changes.muggle_bookmarks_v1) loadBookmarks().then(setBookmarks);
      if (changes.muggle_settings_v1 && !dirtyWrites.current) loadSettings().then(setSettings);
    };
    try {
      chrome.storage.onChanged.addListener(sync);
    } catch {
      // Ignore invalidated extension context
    }
    loadSettings().then((s) => {
      setSettings(s);
      probeChromeAIStatus(s.locale).then(setAiStatus);
    });
    loadBookmarks().then(setBookmarks);
    return () => {
      window.removeEventListener('hashchange',route);
      try {
        chrome.storage.onChanged.removeListener(sync);
      } catch {
        // Ignore invalidated extension context
      }
    };
  }, []);
  useEffect(() => {
    if (!settings) return;
    document.documentElement.lang = settings.locale;
    if (activeTab === 'settings' && settingsAnchor) return;
    if (pendingAskQuery) return;
    const hash =
      activeTab === 'discover'
        ? discoverMode !== 'stroll'
          ? discoverMode
          : category !== 'all'
          ? `cat:${category}`
          : 'discover'
        : activeTab;
    if (location.hash !== '#' + hash) history.replaceState(null, '', '#' + hash);
  }, [!!settings, settings?.locale, activeTab, discoverMode, category, settingsAnchor]);

  useEffect(() => {
    if (!settings || activeTab !== 'settings' || !settingsAnchor) return;
    const targetId = settingsAnchor === 'ai' ? 'section-ai' : 'section-token';
    const timer = window.setTimeout(() => {
      document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setSettingsAnchor(null);
    }, 80);
    return () => window.clearTimeout(timer);
  }, [!!settings, activeTab, settingsAnchor]);

  const locale: LocaleCode = settings?.locale || 'en';
  const t = getDict(locale);
  const aiConfigured = !!(
    settings &&
    settings.byok.enabled &&
    (settings.byok.provider === 'ollama' || !!settings.byok.apiKey.trim())
  );

  // Trigger deep-linked #ask:<question> once settings have loaded
  useEffect(() => {
    if (!settings || !pendingAskQuery) return;
    const q = pendingAskQuery;
    setPendingAskQuery(null);
    void runSearch(q, { forceMode: aiConfigured ? 'ai' : 'keyword' });
  }, [!!settings, pendingAskQuery]);

  // Clear stale card translations when locale changes
  useEffect(() => {
    setStrollTranslated({});
    setTrendingTranslated({});
    setReadyLiveTranslated({});
    setFreshTranslated({});
    setCatLiveTranslated({});
    setAltLiveTranslated({});
    setSearchTranslated({});
  }, [settings?.locale]);

  // Translate helper for live batches (per-card cache + fast Google batching / sequential AI fallback)
  const translateBatch = async (
    items: SearchResultCard[],
    targetLocale: LocaleCode,
    setter: React.Dispatch<React.SetStateAction<Record<string, string>>>,
    isCancelled?: () => boolean,
    limit = 30
  ) => {
    const targets = items
      .filter((it) => !it.isCurated && !!it.description)
      .slice(0, limit)
      .map((it) => ({ key: it.fullName, text: it.description }));
    if (targets.length === 0) return;

    await translateManyTexts(
      targets,
      targetLocale,
      (updates) => {
        if (!isCancelled?.()) {
          setter((prev) => ({ ...prev, ...updates }));
        }
      },
      isCancelled
    );
  };

  // Immediately re-translate visible cards only on explicit false -> true toggle
  const prevWebTransRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (!settings) return;
    const enabledNow = settings.webTranslation;
    const prev = prevWebTransRef.current;
    prevWebTransRef.current = enabledNow;
    if (prev === null || !enabledNow || prev) return;

    if (activeTab === 'discover') {
      if (discoverMode === 'stroll' && strollItems.length > 0) {
        void translateBatch(strollItems.filter((i) => !i.isCurated), locale, setStrollTranslated, undefined, 40);
      } else if (discoverMode === 'trending' && trendingItems.length > 0) {
        void translateBatch(trendingItems, locale, setTrendingTranslated, undefined, 40);
      } else if (discoverMode === 'fresh' && freshItems.length > 0) {
        void translateBatch(freshItems, locale, setFreshTranslated, undefined, 40);
      } else if (discoverMode === 'ready' && readyLiveItems.length > 0) {
        void translateBatch(readyLiveItems, locale, setReadyLiveTranslated, undefined, 40);
      } else if (discoverMode === 'classic' && catLiveItems.length > 0) {
        void translateBatch(catLiveItems, locale, setCatLiveTranslated, undefined, 40);
      } else if (discoverMode === 'alternatives' && altLiveItems.length > 0) {
        void translateBatch(altLiveItems, locale, setAltLiveTranslated, undefined, 40);
      }
    } else if (activeTab === 'search' && searchResults.length > 0) {
      void translateBatch(searchResults, locale, setSearchTranslated, undefined, 40);
    }
  }, [settings?.webTranslation]);

  // Mode 1: Stroll / Surprise Me ("随便看看" + "整体换一批" + category aware)
  useEffect(() => {
    if (!settings || activeTab !== 'discover' || discoverMode !== 'stroll') return;
    let cancelled = false;

    const categoryCuratedPool =
      category === 'all' ? CURATED_APPS : CURATED_APPS.filter((a) => a.category === category);
    const curatedPick = shuffleList(categoryCuratedPool).slice(0, 8).map((a) => curatedToCard(a, locale));
    setStrollLoading(true);
    setStrollBatchCursor(shuffleRound);
    setStrollHasMore(true);
    setStrollRateLimited(false);
    setStrollItems(curatedPick);

    const fetchPromise =
      category === 'all'
        ? fetchSurpriseBatch(shuffleRound)
        : fetchCategoryLiveRepos(category, (shuffleRound % 5) + 1).then((res) => ({
            items: shuffleList(res.items),
            rateLimited: res.rateLimited,
          }));

    fetchPromise.then(async ({ items, rateLimited }) => {
      if (cancelled) return;
      if (rateLimited || items.length === 0) {
        if (rateLimited) {
          setStrollRateLimited(true);
          setStrollHasMore(false);
        }
        setStrollItems(shuffleList(categoryCuratedPool).slice(0, 16).map((a) => curatedToCard(a, locale)));
        setStrollLoading(false);
        return;
      }

      const curatedNames = new Set(curatedPick.map((c) => c.fullName.toLowerCase()));
      const liveUnique = items.filter((i) => !curatedNames.has(i.fullName.toLowerCase()));
      const mixed = shuffleList([...curatedPick, ...liveUnique]);
      setStrollItems(mixed);
      setStrollLoading(false);

      await translateBatch(liveUnique, locale, setStrollTranslated, () => cancelled, 30);
    });

    return () => {
      cancelled = true;
    };
  }, [settings?.locale, activeTab, discoverMode, category, shuffleRound]);

  // Mode 2: Hot Trending ("全站飙升榜")
  useEffect(() => {
    if (!settings || activeTab !== 'discover' || discoverMode !== 'trending') return;
    let cancelled = false;
    setTrendingLoading(true);
    setTrendingRateLimited(false);
    setTrendingHasMore(true);
    setTrendingPage(1);

    fetchHotTrendingRepos(category, 1).then(async ({ items, rateLimited }) => {
      if (cancelled) return;
      if (rateLimited) {
        setTrendingRateLimited(true);
        setTrendingHasMore(false);
        setTrendingItems([]);
        setTrendingLoading(false);
        return;
      }
      setTrendingItems(items);
      if (items.length === 0) setTrendingHasMore(false);
      setTrendingLoading(false);
      await translateBatch(items, locale, setTrendingTranslated, () => cancelled, 30);
    });

    return () => {
      cancelled = true;
    };
  }, [settings?.locale, activeTab, discoverMode, category]);

  // Mode 3: Fresh & Rising ("新鲜爆火" + time windows + category aware)
  useEffect(() => {
    if (!settings || activeTab !== 'discover' || discoverMode !== 'fresh') return;
    let cancelled = false;
    setFreshLoading(true);
    setFreshRateLimited(false);
    setFreshHasMore(true);
    setFreshPage(1);

    fetchFreshRisingRepos(1, freshWindowDays, category).then(async ({ items, rateLimited }) => {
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
      await translateBatch(items, locale, setFreshTranslated, () => cancelled, 30);
    });

    return () => {
      cancelled = true;
    };
  }, [settings?.locale, activeTab, discoverMode, category, freshWindowDays]);

  // Mode 4: Ready-to-Install ("双击即装榜")
  useEffect(() => {
    if (!settings || activeTab !== 'discover' || discoverMode !== 'ready' || platformFilter !== 'all') return;
    setReadyLiveItems([]);
    let cancelled = false;
    setReadyLiveLoading(true);
    setReadyLiveRateLimited(false);
    setReadyLiveHasMore(true);
    setReadyLivePage(1);

    fetchReadyAppsLiveRepos(category, 1).then(async ({ items, rateLimited }) => {
      if (cancelled) return;
      if (rateLimited) {
        setReadyLiveRateLimited(true);
        setReadyLiveHasMore(false);
        setReadyLiveItems([]);
        setReadyLiveLoading(false);
        return;
      }
      const deduped = items.filter((item) => !CURATED_FULL_NAMES.has(item.fullName.toLowerCase()));
      setReadyLiveItems(deduped);
      setReadyLiveLoading(false);
      await translateBatch(deduped, locale, setReadyLiveTranslated, () => cancelled, 30);
    });

    return () => {
      cancelled = true;
    };
  }, [settings?.locale, activeTab, discoverMode, category, platformFilter]);

  // Mode 5: Classic Category Live Feed ("装机经典")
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
      await translateBatch(deduped, locale, setCatLiveTranslated, () => cancelled, 30);
    });

    return () => {
      cancelled = true;
    };
  }, [settings?.locale, activeTab, discoverMode, category, platformFilter]);

  // Reset live alternatives when category changes so cards stay relevant
  useEffect(() => {
    setAltLiveItems([]);
    setAltLivePage(0);
    setAltLiveHasMore(true);
    setAltLiveRateLimited(false);
  }, [category]);

  const filteredCurated = useMemo(() => {
    return CURATED_APPS.filter((app) => {
      const catOk = category === 'all' || app.category === category;
      if (!catOk) return false;
      if (platformFilter === 'all') return true;
      return app.platforms.some((p) => p.toLowerCase() === platformFilter.toLowerCase());
    });
  }, [category, platformFilter]);

  const readyCuratedCards = useMemo(() => {
    return CURATED_APPS.filter((app) => {
      if (app.tier !== 'ready_app') return false;
      const catOk = category === 'all' || app.category === category;
      if (!catOk) return false;
      if (platformFilter === 'all') return true;
      return app.platforms.some((p) => p.toLowerCase() === platformFilter.toLowerCase());
    }).map((a) => curatedToCard(a, locale));
  }, [category, platformFilter, locale]);

  const alternativeCuratedCards = useMemo(() => {
    return CURATED_APPS.filter((app) => {
      if (!app.alternativeTo) return false;
      const catOk = category === 'all' || app.category === category;
      if (!catOk) return false;
      if (platformFilter === 'all') return true;
      return app.platforms.some((p) => p.toLowerCase() === platformFilter.toLowerCase());
    }).map((a) => curatedToCard(a, locale));
  }, [category, platformFilter, locale]);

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

  // Reset scroll lock whenever tab, mode, category, time window, or shuffle changes
  useEffect(() => {
    loadMoreLockRef.current = false;
  }, [activeTab, discoverMode, category, freshWindowDays, shuffleRound]);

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
    freshWindowDays,
    strollLoading,
    trendingLoading,
    freshLoading,
    readyLiveLoading,
    catLiveLoading,
    searchLoading,
    strollHasMore,
    trendingHasMore,
    freshHasMore,
    readyLiveHasMore,
    catLiveHasMore,
    searchHasMore,
    altLiveHasMore,
    strollItems.length,
    trendingItems.length,
    freshItems.length,
    readyLiveItems.length,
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
    setSettings((prev) =>
      prev
        ? {
            ...prev,
            ...patch,
            byok: patch.byok ? { ...prev.byok, ...patch.byok } : prev.byok,
          }
        : prev
    );
    dirtyWrites.current++;
    try {
      const saved = await saveSettings(patch);
      if (dirtyWrites.current === 1) {
        setSettings(saved);
      }
    } finally {
      dirtyWrites.current--;
    }
    if (patch.locale) {
      probeChromeAIStatus(patch.locale).then(setAiStatus);
    }
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const authorize = async (on: boolean, origins: string[], patch: Partial<AppSettings>): Promise<boolean> => {
    setPermissionError('');
    try {
      if (on && !(await chrome.permissions.request({ origins }))) {
        setPermissionError(t.permissionDenied);
        return false;
      }
      await updateSettings(patch);
      if (!on) {
        try {
          if (await chrome.permissions.contains({ origins })) {
            await chrome.permissions.remove({ origins });
          }
        } catch {
          // Ignore harmless removal failures for ungranted optional origins
        }
      }
      return true;
    } catch {
      if (on) setPermissionError(t.permissionDenied);
      return false;
    }
  };

  const handleTestAI = async () => {
    setAiTestState({ status: 'testing' });
    const provider = settings.byok.provider;
    const granted = await authorize(true, [modelOrigins[provider]], {
      byok: { ...settings.byok, enabled: true },
    });
    if (!granted) {
      setAiTestState({ status: 'fail', message: t.permissionDenied });
      return;
    }
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: 'MUGGLE_TEST_AI',
        provider,
      })) as { ok?: boolean; error?: string } | undefined;
      if (resp?.ok) {
        setAiTestState({ status: 'ok' });
      } else {
        setAiTestState({ status: 'fail', message: resp?.error || 'Unknown error' });
      }
    } catch {
      setAiTestState({ status: 'fail', message: 'Extension messaging failed' });
    }
  };

  const handleVerifyToken = async () => {
    setTokenTestState({ status: 'testing' });
    await updateSettings({ githubToken: settings.githubToken });
    try {
      const resp = (await chrome.runtime.sendMessage({
        type: 'MUGGLE_VERIFY_GITHUB_TOKEN',
      })) as { ok?: boolean; invalid?: boolean; limit?: number; remaining?: number; error?: string } | undefined;
      if (resp?.ok && typeof resp.limit === 'number' && typeof resp.remaining === 'number') {
        setTokenTestState({ status: 'ok', limit: resp.limit, remaining: resp.remaining });
      } else if (resp?.invalid) {
        setTokenTestState({ status: 'invalid' });
      } else {
        setTokenTestState({ status: 'error', message: resp?.error || 'Check failed' });
      }
    } catch {
      setTokenTestState({ status: 'error', message: 'Request failed' });
    }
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
      const categoryPool =
        category === 'all' ? CURATED_APPS : CURATED_APPS.filter((a) => a.category === category);
      const unseenCurated = shuffleList(
        categoryPool.filter((a) => !existing.has(a.fullName.toLowerCase()))
      ).map((a) => curatedToCard(a, locale));

      const { items, rateLimited } =
        category === 'all'
          ? await fetchSurpriseBatch(nextCursor)
          : await fetchCategoryLiveRepos(category, nextCursor + 1);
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
          30
        );
      } else {
        setStrollHasMore(false);
      }
    } finally {
      setStrollLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleLoadMoreTrending = async () => {
    if (loadMoreLockRef.current || trendingLoading || trendingLoadingMore || !trendingHasMore || trendingRateLimited) return;
    loadMoreLockRef.current = true;
    const nextPage = trendingPage + 1;
    setTrendingLoadingMore(true);
    try {
      const { items, rateLimited } = await fetchHotTrendingRepos(category, nextPage);
      if (rateLimited) {
        setTrendingRateLimited(true);
        setTrendingHasMore(false);
        return;
      }
      const existing = new Set(trendingItems.map((i) => i.fullName.toLowerCase()));
      const fresh = items.filter((it) => !existing.has(it.fullName.toLowerCase()));
      setTrendingPage(nextPage);
      if (fresh.length === 0 || nextPage >= 10) {
        setTrendingHasMore(false);
      }
      if (fresh.length > 0) {
        setTrendingItems((prev) => [...prev, ...fresh]);
        void translateBatch(fresh, locale, setTrendingTranslated, undefined, 30);
      }
    } finally {
      setTrendingLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleLoadMoreReady = async () => {
    if (loadMoreLockRef.current || readyLiveLoading || readyLiveLoadingMore || !readyLiveHasMore || readyLiveRateLimited) return;
    loadMoreLockRef.current = true;
    const nextPage = readyLivePage + 1;
    setReadyLiveLoadingMore(true);
    try {
      const { items, rateLimited } = await fetchReadyAppsLiveRepos(category, nextPage);
      if (rateLimited) {
        setReadyLiveRateLimited(true);
        setReadyLiveHasMore(false);
        return;
      }
      const existing = new Set([
        ...CURATED_FULL_NAMES,
        ...readyLiveItems.map((i) => i.fullName.toLowerCase()),
      ]);
      const fresh = items.filter((it) => !existing.has(it.fullName.toLowerCase()));
      setReadyLivePage(nextPage);
      if (nextPage >= 12) {
        setReadyLiveHasMore(false);
      }
      if (fresh.length > 0) {
        setReadyLiveItems((prev) => [...prev, ...fresh]);
        void translateBatch(fresh, locale, setReadyLiveTranslated, undefined, 30);
      }
    } finally {
      setReadyLiveLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleLoadMoreFresh = async () => {
    if (loadMoreLockRef.current || freshLoading || freshLoadingMore || !freshHasMore || freshRateLimited) return;
    loadMoreLockRef.current = true;
    const nextPage = freshPage + 1;
    setFreshLoadingMore(true);
    try {
      const { items, rateLimited } = await fetchFreshRisingRepos(nextPage, freshWindowDays, category);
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
        void translateBatch(fresh, locale, setFreshTranslated, undefined, 30);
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
        void translateBatch(fresh, locale, setCatLiveTranslated, undefined, 30);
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
      const { items, rateLimited } = await fetchAlternativesLiveRepos(nextPage, category);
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
        void translateBatch(fresh, locale, setAltLiveTranslated, undefined, 30);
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
        void translateBatch(fresh, locale, setSearchTranslated, undefined, 30);
      }
    } finally {
      setSearchLoadingMore(false);
      loadMoreLockRef.current = false;
    }
  };

  const handleAppendMore = () => {
    if (activeTab === 'discover') {
      if (platformFilter !== 'all' && ['classic', 'ready', 'alternatives'].includes(discoverMode)) return;
      if (discoverMode === 'stroll') handleLoadMoreStroll();
      else if (discoverMode === 'trending') handleLoadMoreTrending();
      else if (discoverMode === 'fresh') handleLoadMoreFresh();
      else if (discoverMode === 'ready') handleLoadMoreReady();
      else if (discoverMode === 'classic') handleLoadMoreCategory();
      else if (discoverMode === 'alternatives') handleLoadMoreAlternatives();
    } else if (activeTab === 'search') {
      handleLoadMoreSearch();
    }
  };
  appendMoreRef.current = handleAppendMore;

  const runSearch = async (
    raw: string,
    opts?: { forceMode?: 'ai' | 'keyword'; bypassCache?: boolean }
  ) => {
    if (!raw.trim() || searchLoading) return;
    const useAi = (opts?.forceMode || searchMode) === 'ai' && aiConfigured;
    setQuery(raw);
    setSearchLoading(true);
    setSearchRateLimited(false);
    setSearchHasMore(true);
    setSearchPage(1);
    setActiveTab('search');

    if (useAi) {
      setAiStage('planning');
      setAiStageCount(0);
      setAiResult(null);
      setSearchResults([]);
      try {
        const res = await runAiLiveGitHubSearch(raw, locale, {
          preferReady,
          bypassCache: opts?.bypassCache,
          onStage: (stage, detail) => {
            setAiStage(stage);
            if (stage === 'ranking' && detail) {
              setAiStageCount(Number(detail) || 0);
            }
          },
        });
        setAiResult(res);
        setLastEnglishQuery(res.executedQueries[0] || '');
        setSearchRateLimited(!!res.rateLimited);
        setSearchResults(res.moreCandidates);
        setSearchHasMore(res.moreCandidates.length >= 6 && !res.rateLimited);
        if (res.moreCandidates.length > 0) {
          void translateBatch(res.moreCandidates, locale, setSearchTranslated, undefined, 30);
        }
      } finally {
        setAiStage(null);
        setSearchLoading(false);
      }
      return;
    }

    setAiStage(null);
    setAiResult(null);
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
      await translateBatch(items, locale, setSearchTranslated, undefined, 30);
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

  const jumpToCollection = (nextMode: DiscoverMode, nextCategory: CuratedCategory) => {
    setActiveTab('discover');
    setDiscoverMode(nextMode);
    setCategory(nextCategory);
    setPlatformFilter('all');
    setTimeout(() => {
      waterfallTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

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
            <span className="text-xs font-mono text-slate-500 hidden md:block">v0.3.0</span>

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
                    className="inline-flex items-center justify-center gap-1.5 px-6 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-sm cursor-pointer border-0 shadow shrink-0"
                  >
                    {aiConfigured && <Sparkles className="w-4 h-4" />}
                    <span>{aiConfigured ? t.hubAskAiBtn : t.popupSearchBtn}</span>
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

            {/* 4-Card Spotlight Quick Entry Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => jumpToCollection('ready', 'productivity')}
                className="text-left group p-3.5 rounded-2xl bg-white hover:bg-emerald-50/70 border border-slate-200/90 hover:border-emerald-300 shadow-sm cursor-pointer transition-all"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <PackageCheck className="w-4 h-4" />
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="mt-2 font-extrabold text-sm text-slate-900">{t.hubSpotNewPc}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{t.hubSpotNewPcDesc}</div>
              </button>

              <button
                type="button"
                onClick={() => jumpToCollection('classic', 'ai')}
                className="text-left group p-3.5 rounded-2xl bg-white hover:bg-violet-50/70 border border-slate-200/90 hover:border-violet-300 shadow-sm cursor-pointer transition-all"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="w-8 h-8 rounded-xl bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                    <Cpu className="w-4 h-4" />
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-violet-600 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="mt-2 font-extrabold text-sm text-slate-900">{t.hubSpotFreeAi}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{t.hubSpotFreeAiDesc}</div>
              </button>

              <button
                type="button"
                onClick={() => jumpToCollection('classic', 'webtools')}
                className="text-left group p-3.5 rounded-2xl bg-white hover:bg-sky-50/70 border border-slate-200/90 hover:border-sky-300 shadow-sm cursor-pointer transition-all"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="w-8 h-8 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                    <Globe className="w-4 h-4" />
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-sky-600 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="mt-2 font-extrabold text-sm text-slate-900">{t.hubSpotWebTools}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{t.hubSpotWebToolsDesc}</div>
              </button>

              <button
                type="button"
                onClick={() => jumpToCollection('alternatives', 'all')}
                className="text-left group p-3.5 rounded-2xl bg-white hover:bg-amber-50/70 border border-slate-200/90 hover:border-amber-300 shadow-sm cursor-pointer transition-all"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="w-8 h-8 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <Zap className="w-4 h-4" />
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-amber-600 group-hover:translate-x-0.5 transition-all" />
                </div>
                <div className="mt-2 font-extrabold text-sm text-slate-900">{t.hubSpotAlt}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{t.hubSpotAltDesc}</div>
              </button>
            </div>

            {/* Unified 6-Ranking + Always-Visible Category Discovery Bar */}
            <div
              ref={waterfallTopRef}
              className="scroll-mt-32 bg-white border border-slate-200/90 rounded-2xl p-3 shadow-sm space-y-3"
            >
              {/* Row 1: 6 Rankings + Right Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap gap-1.5">
                  <ModeButton
                    active={discoverMode === 'stroll'}
                    onClick={() => setDiscoverMode('stroll')}
                    icon={<Shuffle className="w-4 h-4" />}
                    label={t.hubModeStroll}
                  />
                  <ModeButton
                    active={discoverMode === 'trending'}
                    onClick={() => setDiscoverMode('trending')}
                    icon={<TrendingUp className="w-4 h-4" />}
                    label={t.hubModeTrending}
                  />
                  <ModeButton
                    active={discoverMode === 'fresh'}
                    onClick={() => setDiscoverMode('fresh')}
                    icon={<Flame className="w-4 h-4" />}
                    label={t.hubModeFresh}
                  />
                  <ModeButton
                    active={discoverMode === 'ready'}
                    onClick={() => setDiscoverMode('ready')}
                    icon={<PackageCheck className="w-4 h-4" />}
                    label={t.hubModeReady}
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

                <div className="flex flex-wrap items-center gap-2">
                  {locale !== 'en' && (
                    <button
                      type="button"
                      onClick={() => void updateSettings({ webTranslation: !settings.webTranslation })}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold text-xs cursor-pointer transition-colors border ${
                        settings.webTranslation
                          ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                          : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border-indigo-200'
                      }`}
                    >
                      <Zap
                        className={`w-3.5 h-3.5 ${
                          settings.webTranslation ? 'fill-emerald-500 text-emerald-500' : 'text-indigo-600'
                        }`}
                      />
                      <span>{settings.webTranslation ? t.hubFastTranslateOn : t.hubEnableFastTranslate}</span>
                    </button>
                  )}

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
              </div>

              {/* Row 2: Always-Visible 10 Categories + All */}
              <div className="flex flex-wrap gap-1.5 pt-2.5 border-t border-slate-100">
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setCategory(cat.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer border transition-all ${
                      category === cat.id
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-slate-50 text-slate-700 border-slate-200/80 hover:border-indigo-300 hover:bg-indigo-50/50'
                    }`}
                  >
                    {cat.icon}
                    <span>{cat.label}</span>
                  </button>
                ))}
              </div>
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

            {/* MODE: HOT TRENDING (全站飙升榜) */}
            {discoverMode === 'trending' && (
              <section className="space-y-4">
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200/70 text-xs font-semibold text-rose-700">
                  <TrendingUp className="w-4 h-4 shrink-0" />
                  <span>{t.hubTrendingHint}</span>
                </div>

                {trendingLoading ? (
                  renderSkeletonWaterfall()
                ) : trendingRateLimited ? (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                    {t.rateLimitHint}
                  </div>
                ) : (
                  <>
                    {renderWaterfall(trendingItems, trendingTranslated)}
                    {trendingItems.length > 0 && trendingHasMore && (
                      <div ref={sentinelRef} className="flex justify-center py-4">
                        {trendingLoadingMore ? (
                          <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                            <RefreshCw className="w-4 h-4 animate-spin" />
                            <span>{t.hubLoadingMore}</span>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={handleLoadMoreTrending}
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

            {/* MODE: FRESH & RISING (新鲜爆火 + 7/30/90 天窗口) */}
            {discoverMode === 'fresh' && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  {([
                    { days: 7 as FreshWindowDays, label: t.hubFresh7d },
                    { days: 30 as FreshWindowDays, label: t.hubFresh30d },
                    { days: 90 as FreshWindowDays, label: t.hubFresh90d },
                  ]).map((opt) => (
                    <button
                      key={opt.days}
                      type="button"
                      onClick={() => setFreshWindowDays(opt.days)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer border transition-all ${
                        freshWindowDays === opt.days
                          ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300'
                      }`}
                    >
                      <Flame className="w-3.5 h-3.5" />
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>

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

            {/* MODE: READY TO INSTALL (双击即装榜) */}
            {discoverMode === 'ready' && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200/70 text-xs font-semibold text-emerald-700">
                    <PackageCheck className="w-4 h-4 shrink-0" />
                    <span>{t.hubReadyHint}</span>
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

                {renderWaterfall(
                  [...readyCuratedCards, ...(platformFilter === 'all' ? readyLiveItems : [])],
                  readyLiveTranslated
                )}

                {platformFilter === 'all' && readyLiveLoading && (
                  <div className="text-center text-xs text-slate-500 py-2">{t.hubLoadingMore}</div>
                )}

                {platformFilter === 'all' && readyLiveRateLimited && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                    {t.rateLimitHint}
                  </div>
                )}

                {platformFilter === 'all' && !readyLiveLoading && !readyLiveRateLimited && readyLiveHasMore && (
                  <div ref={sentinelRef} className="flex justify-center py-4">
                    {readyLiveLoadingMore ? (
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-600">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{t.hubLoadingMore}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleLoadMoreReady}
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

            {/* MODE: CLASSIC (装机经典 — Platform filter + Auto Live Feed) */}
            {discoverMode === 'classic' && (
              <section className="space-y-4">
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

        {/* TAB 2: AI LIVE GITHUB SEARCH */}
        {activeTab === 'search' && (
          <div className="space-y-6">
            <div className="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm space-y-3.5">
              {/* Search Mode Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => setSearchMode('ai')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border-0 transition-all ${
                      searchMode === 'ai'
                        ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm'
                        : 'bg-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{t.hubSearchModeAi}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSearchMode('keyword')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer border-0 transition-all ${
                      searchMode === 'keyword'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'bg-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>{t.hubSearchModeKeyword}</span>
                  </button>
                </div>

                {aiConfigured && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
                    <Zap className="w-3 h-3" />
                    <span>{settings.byok.model}</span>
                  </span>
                )}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runSearch(query);
                }}
                className="flex flex-col sm:flex-row gap-2"
              >
                <div className="relative flex-1">
                  {searchMode === 'ai' && aiConfigured ? (
                    <Sparkles className="w-4 h-4 text-violet-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  ) : (
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  )}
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
                  className="inline-flex items-center justify-center gap-1.5 px-6 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-60 text-white font-bold text-sm cursor-pointer border-0 shadow-sm shrink-0"
                >
                  {searchMode === 'ai' && aiConfigured && <Sparkles className="w-4 h-4 text-amber-300" />}
                  <span>
                    {searchLoading
                      ? t.translating
                      : searchMode === 'ai' && aiConfigured
                      ? t.hubAskAiBtn
                      : t.popupSearchBtn}
                  </span>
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

            {/* Inline AI Setup Prompt when user is on AI mode without a configured AI key */}
            {!aiConfigured && searchMode === 'ai' && (
              <div className="rounded-2xl bg-gradient-to-r from-violet-50 via-indigo-50 to-sky-50 border border-indigo-200/80 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 flex-1 min-w-[220px]">
                  <span className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                    <Sparkles className="w-4 h-4 text-amber-300" />
                  </span>
                  <p className="text-xs text-slate-700 leading-relaxed m-0">{t.hubAiSetupPrompt}</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('settings');
                    setSettingsAnchor('ai');
                  }}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold border-0 cursor-pointer shrink-0 shadow-sm"
                >
                  {t.hubAiSetupPromptBtn}
                </button>
              </div>
            )}

            {/* 3-Stage Live AI Search Progress Card */}
            {searchLoading && aiStage ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-gradient-to-br from-indigo-50 via-white to-violet-50 border-2 border-indigo-200 p-6 shadow-sm space-y-4">
                  <div className="flex items-center gap-3">
                    <RefreshCw className="w-5 h-5 text-indigo-600 animate-spin shrink-0" />
                    <div className="font-bold text-sm text-indigo-950">
                      {aiStage === 'planning'
                        ? t.hubAiStagePlanning
                        : aiStage === 'searching'
                        ? t.hubAiStageSearching
                        : formatMsg(t.hubAiStageRanking, { count: aiStageCount })}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] font-bold">
                    <div className={`px-3 py-1.5 rounded-lg text-center ${aiStage === 'planning' ? 'bg-indigo-600 text-white' : 'bg-emerald-100 text-emerald-700'}`}>
                      1 · {t.hubAiStagePlanning.slice(4, 14)}
                    </div>
                    <div className={`px-3 py-1.5 rounded-lg text-center ${aiStage === 'searching' ? 'bg-indigo-600 text-white' : aiStage === 'ranking' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-400'}`}>
                      2 · {t.hubAiStageSearching.slice(4, 14)}
                    </div>
                    <div className={`px-3 py-1.5 rounded-lg text-center ${aiStage === 'ranking' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-400'}`}>
                      3 · {t.hubAiStageRanking.slice(4, 12)}
                    </div>
                  </div>
                </div>
                {renderSkeletonWaterfall()}
              </div>
            ) : searchLoading ? (
              renderSkeletonWaterfall()
            ) : searchRateLimited && !aiResult?.picks.length && searchResults.length === 0 ? (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                {t.rateLimitHint}
              </div>
            ) : aiResult ? (
              <div className="space-y-6">
                {/* AI Grounded Fallback Notice */}
                {aiResult.error && (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                    {formatMsg(t.hubAiSearchFallbackHint, { reason: aiResult.error })}
                  </div>
                )}

                {/* AI Live Answer & Verified Picks Card */}
                {(aiResult.answer || aiResult.picks.length > 0) && (
                  <div className="rounded-3xl bg-gradient-to-br from-indigo-50/70 via-white to-violet-50/60 border-2 border-indigo-200/90 p-5 sm:p-6 shadow-card space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-xs font-extrabold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {aiResult.webGrounded
                              ? formatMsg(t.hubAiWebGroundedBadge, { count: aiResult.verifiedCount })
                              : formatMsg(t.hubAiGroundedBadge, { count: aiResult.verifiedCount })}
                          </span>
                        </span>
                        <span className="px-2.5 py-1 rounded-full bg-white border border-slate-200 text-[11px] font-semibold text-slate-600">
                          {aiResult.providerLabel} · {aiResult.modelName}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => runSearch(aiResult.question, { forceMode: 'ai', bypassCache: true })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 text-xs font-bold text-indigo-700 cursor-pointer transition-colors"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t.hubAiRefreshBtn}</span>
                      </button>
                    </div>

                    {aiResult.answer && (
                      <p className="text-sm sm:text-[15px] text-slate-800 leading-relaxed font-medium m-0">
                        {aiResult.answer}
                      </p>
                    )}

                    {/* Executed Live Queries Chips */}
                    {aiResult.executedQueries.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-semibold text-slate-500">{t.hubAiQueriesUsed}</span>
                        {aiResult.executedQueries.map((eq) => (
                          <a
                            key={eq}
                            href={buildGitHubSearchUrl(eq, true)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-white hover:bg-indigo-50 border border-slate-200 text-slate-600 hover:text-indigo-700 font-mono no-underline"
                          >
                            <span>{eq}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        ))}
                      </div>
                    )}

                    {/* Google Web Grounding Reference Sources */}
                    {aiResult.webSources && aiResult.webSources.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-semibold text-slate-500">{t.hubAiWebSourcesLabel}</span>
                        {aiResult.webSources.map((src) => (
                          <a
                            key={src.url}
                            href={src.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 font-medium no-underline max-w-[240px]"
                          >
                            <Globe className="w-3 h-3 shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    )}

                    {/* Verified AI Pick Cards Grid */}
                    {aiResult.picks.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {aiResult.picks.map((pick) => {
                          const saved = bookmarkedSet.has(pick.fullName.toLowerCase());
                          return (
                            <a
                              key={pick.fullName}
                              href={buildMuggleRepoUrl(pick.fullName)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="group rounded-2xl bg-white border border-slate-200 hover:border-indigo-400 shadow-sm hover:shadow-card transition-all p-4 flex flex-col justify-between gap-3 no-underline"
                            >
                              <div className="space-y-2.5">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <Avatar owner={pick.card.owner} />
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-medium text-slate-400 truncate">
                                        {pick.card.owner}
                                      </div>
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="inline-flex items-center gap-0.5 text-xs font-bold text-amber-600">
                                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                          {formatCompactNumber(pick.card.stars, locale)}
                                        </span>
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                          {pick.badge}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={(e) => handleToggleCardBookmark(e, pick.card, pick.reason)}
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

                                <h3 className="font-extrabold text-base text-slate-900 group-hover:text-indigo-600 m-0 break-words">
                                  {pick.card.repo}
                                </h3>

                                <p className="text-[13px] text-slate-700 leading-relaxed m-0">
                                  {pick.reason}
                                </p>

                                {pick.bestFor && (
                                  <div className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2.5 py-1 rounded-lg inline-block">
                                    {t.hubAiPickBestFor}
                                    {pick.bestFor}
                                  </div>
                                )}
                              </div>

                              <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    window.open(`https://github.com/${pick.fullName}/releases`, '_blank', 'noopener,noreferrer');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-50 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 border border-slate-200/80 text-[11px] font-semibold cursor-pointer"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>{t.hubQuickDownloadLink}</span>
                                </button>
                                <span className="inline-flex items-center gap-1 font-bold text-indigo-600 text-[11px]">
                                  <span>{t.hubOpenInMuggle}</span>
                                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                                </span>
                              </div>
                            </a>
                          );
                        })}
                      </div>
                    )}

                    {/* Follow-Up Question Chips */}
                    {aiResult.followUps.length > 0 && (
                      <div className="pt-2 border-t border-indigo-100 flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-slate-600">{t.hubAiFollowUpsTitle}</span>
                        {aiResult.followUps.map((fq) => (
                          <button
                            key={fq}
                            type="button"
                            onClick={() => runSearch(fq, { forceMode: 'ai' })}
                            className="px-3 py-1.5 rounded-full bg-white hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200 text-xs font-semibold cursor-pointer transition-colors"
                          >
                            {fq}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Other Live Verified Candidates Waterfall */}
                {searchResults.length > 0 && (
                  <div className="space-y-4">
                    <h3 className="text-base font-extrabold text-slate-900 m-0">
                      {t.hubAiMoreResultsTitle}
                    </h3>
                    {renderWaterfall(searchResults, searchTranslated)}
                    {searchHasMore && !searchRateLimited && (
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
                  </div>
                )}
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
        {activeTab === 'settings' && (() => {
          const selectedProvider = getAIProviderMeta(settings.byok.provider);
          return (
          <div className="max-w-3xl mx-auto space-y-6">
            {savedToast && (
              <div className="fixed bottom-6 right-6 z-50 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold shadow-lg flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>{t.settingsSaveSuccess}</span>
              </div>
            )}

            {/* SECTION 1: FREE AI PROVIDER CARDS & TESTER */}
            <section
              id="section-ai"
              className="rounded-2xl bg-gradient-to-br from-violet-50/70 via-white to-indigo-50/50 border-2 border-indigo-200/90 p-6 space-y-5 shadow-card scroll-mt-24"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 font-extrabold text-lg text-slate-900">
                    <Cpu className="w-5 h-5 text-violet-600" />
                    <span>{t.settingsByokTitle}</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{t.settingsByokDesc}</p>
                </div>
              </div>

              {/* Visual Provider Card Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {AI_PROVIDERS.map((p) => {
                  const selected = settings.byok.provider === p.id;
                  const hasSavedKey =
                    p.requiresKey &&
                    !!(
                      p.id === settings.byok.provider
                        ? settings.byok.apiKey.trim()
                        : settings.byok.providerKeys?.[p.id]?.trim()
                    );
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        if (p.id === settings.byok.provider) return;
                        setAiTestState({ status: 'idle' });
                        setPermissionError('');
                        const nextKeys = { ...(settings.byok.providerKeys || {}) };
                        const nextModels = { ...(settings.byok.providerModels || {}) };
                        if (settings.byok.apiKey.trim()) {
                          nextKeys[settings.byok.provider] = settings.byok.apiKey;
                        }
                        if (settings.byok.model.trim()) {
                          nextModels[settings.byok.provider] = settings.byok.model;
                        }
                        const restoredKey = nextKeys[p.id] || '';
                        const restoredModel = nextModels[p.id] || p.defaultModel;
                        void (async () => {
                          await updateSettings({
                            byok: {
                              ...settings.byok,
                              provider: p.id,
                              model: restoredModel,
                              apiKey: restoredKey,
                              enabled: false,
                              providerKeys: nextKeys,
                              providerModels: nextModels,
                            },
                          });
                          if (restoredKey.trim() || !p.requiresKey) {
                            try {
                              if (await chrome.permissions.contains({ origins: [modelOrigins[p.id]] })) {
                                await updateSettings({
                                  byok: {
                                    ...settings.byok,
                                    provider: p.id,
                                    model: restoredModel,
                                    apiKey: restoredKey,
                                    enabled: true,
                                    providerKeys: nextKeys,
                                    providerModels: nextModels,
                                  },
                                });
                              }
                            } catch {
                              // Ignore permission query errors
                            }
                          }
                        })();
                      }}
                      className={`text-left p-3.5 rounded-xl border-2 cursor-pointer transition-all ${
                        selected
                          ? 'border-indigo-600 bg-indigo-50/80 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-sm text-slate-900 flex items-center gap-1.5 min-w-0">
                          <span className="truncate">{p.name[locale]}</span>
                          {hasSavedKey && (
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                              {t.settingsKeySavedBadge}
                            </span>
                          )}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                            p.isFreeFriendly
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {p.badge[locale]}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Provider Guide + 1-Click Get Key Link */}
              <div className="rounded-xl bg-white border border-indigo-200/80 p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-700 leading-relaxed flex-1 min-w-[200px] m-0">
                  {selectedProvider.guide[locale]}
                </p>
                <a
                  href={selectedProvider.keyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold no-underline shrink-0 shadow-sm transition-colors"
                >
                  <span>{t.settingsGetKeyBtn}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              {permissionError && <p role="alert" className="text-sm text-rose-700 m-0">{permissionError}</p>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {selectedProvider.requiresKey ? (
                  <label className="space-y-1 block sm:col-span-2">
                    <span className="text-xs font-semibold text-slate-700 flex items-center justify-between gap-2">
                      <span>{t.settingsApiKey}</span>
                      {settings.byok.apiKey && (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            {t.settingsKeySavedBadge}
                          </span>
                        </span>
                      )}
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="relative flex-1">
                        <input
                          type={showApiKey ? 'text' : 'password'}
                          value={settings.byok.apiKey}
                          onChange={(e) => {
                            setAiTestState({ status: 'idle' });
                            void updateSettings({ byok: { ...settings.byok, apiKey: e.target.value } });
                          }}
                          placeholder={selectedProvider.keyPlaceholder}
                          className="w-full pl-3 pr-10 py-2.5 rounded-xl border border-slate-200 text-xs bg-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          aria-label={showApiKey ? 'Hide API key' : 'Show API key'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 bg-transparent border-0 cursor-pointer p-0.5"
                        >
                          {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                      {settings.byok.apiKey && (
                        <button
                          type="button"
                          onClick={() => {
                            setAiTestState({ status: 'idle' });
                            void updateSettings({ byok: { ...settings.byok, apiKey: '', enabled: false } });
                          }}
                          className="px-3 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer shrink-0 transition-colors"
                        >
                          {t.settingsClearKeyBtn}
                        </button>
                      )}
                    </div>
                  </label>
                ) : (
                  <label className="space-y-1 block sm:col-span-2">
                    <span className="text-xs font-semibold text-slate-700">Ollama URL</span>
                    <input
                      type="text"
                      value={settings.byok.ollamaUrl}
                      onChange={(e) => {
                        setAiTestState({ status: 'idle' });
                        void updateSettings({ byok: { ...settings.byok, ollamaUrl: e.target.value } });
                      }}
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white font-mono"
                    />
                  </label>
                )}

                <label className="space-y-1 block sm:col-span-2">
                  <span className="text-xs font-semibold text-slate-700">{t.settingsModel}</span>
                  <input
                    type="text"
                    value={settings.byok.model}
                    onChange={(e) => {
                      setAiTestState({ status: 'idle' });
                      void updateSettings({ byok: { ...settings.byok, model: e.target.value } });
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-white font-mono"
                  />
                </label>

                <div className="sm:col-span-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-slate-500 mr-1">{t.settingsModelPresets}</span>
                  {selectedProvider.presetModels.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setAiTestState({ status: 'idle' });
                        void updateSettings({ byok: { ...settings.byok, model: preset } });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-semibold border cursor-pointer transition-colors ${
                        settings.byok.model === preset
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {settings.byok.provider === 'ollama' && !localModelUrl(settings.byok.ollamaUrl) && (
                <p className="text-xs text-rose-700 m-0" role="alert">http://localhost:11434</p>
              )}

              <div className="space-y-2 pt-1 border-t border-indigo-100">
                <ToggleRow
                  label={t.settingsByokEnable}
                  checked={settings.byok.enabled}
                  onChange={(v) =>
                    void authorize(v, [modelOrigins[settings.byok.provider]], {
                      byok: { ...settings.byok, enabled: v },
                    })
                  }
                />
                <ToggleRow
                  label={t.settingsAutoAiSummary}
                  checked={settings.autoAiSummary}
                  onChange={(v) => void updateSettings({ autoAiSummary: v })}
                />
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={handleTestAI}
                  disabled={aiTestState.status === 'testing'}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-60 text-white text-xs font-bold border-0 cursor-pointer shadow-sm transition-all"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-300" />
                  <span>{aiTestState.status === 'testing' ? t.settingsTestingAi : t.settingsTestAiBtn}</span>
                </button>

                {aiTestState.status === 'ok' && (
                  <span role="status" className="text-xs font-bold text-emerald-700 flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t.settingsTestAiOk}</span>
                  </span>
                )}
                {aiTestState.status === 'fail' && (
                  <span role="alert" className="text-xs font-bold text-rose-700">
                    {formatMsg(t.settingsTestAiFail, { reason: aiTestState.message || 'Error' })}
                  </span>
                )}
              </div>
            </section>

            {/* SECTION 2: 1-CLICK GITHUB TOKEN HELPER */}
            <section
              id="section-token"
              className="rounded-2xl bg-white border border-slate-200 p-6 space-y-4 shadow-sm scroll-mt-24"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 flex-1 min-w-[220px]">
                  <h3 className="font-bold text-base text-slate-900 m-0">{t.settingsGithubTokenTitle}</h3>
                  <p className="text-xs text-slate-500 m-0">{t.settingsGithubTokenDesc}</p>
                </div>
                <a
                  href={GITHUB_TOKEN_CREATE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold no-underline shrink-0 shadow-sm transition-colors"
                >
                  <span>{t.settingsGithubTokenOneClick}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200/80 px-3.5 py-2.5 text-xs text-slate-600 leading-relaxed">
                {t.settingsGithubTokenSteps}
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  type="password"
                  value={settings.githubToken}
                  onChange={(e) => {
                    setTokenTestState({ status: 'idle' });
                    void updateSettings({ githubToken: e.target.value });
                  }}
                  placeholder="ghp_... (optional)"
                  className="flex-1 min-w-[200px] px-3 py-2.5 rounded-xl border border-slate-200 text-xs bg-slate-50 font-mono"
                />
                <button
                  type="button"
                  onClick={handleVerifyToken}
                  disabled={tokenTestState.status === 'testing'}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 disabled:opacity-60 text-indigo-700 border border-indigo-200 text-xs font-bold cursor-pointer shrink-0 transition-colors"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${tokenTestState.status === 'testing' ? 'animate-spin' : ''}`} />
                  <span>{tokenTestState.status === 'testing' ? t.settingsGithubTokenTesting : t.settingsGithubTokenTestBtn}</span>
                </button>
              </div>

              {tokenTestState.status === 'ok' && tokenTestState.limit !== undefined && tokenTestState.remaining !== undefined && (
                <p role="status" className="text-xs font-bold text-emerald-700 m-0 flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {formatMsg(t.settingsGithubTokenValid, {
                      remaining: tokenTestState.remaining,
                      limit: tokenTestState.limit,
                    })}
                  </span>
                </p>
              )}
              {tokenTestState.status === 'invalid' && (
                <p role="alert" className="text-xs font-bold text-rose-700 m-0">
                  {t.settingsGithubTokenInvalid}
                </p>
              )}
              {tokenTestState.status === 'error' && (
                <p role="alert" className="text-xs font-bold text-amber-700 m-0">
                  {tokenTestState.message}
                </p>
              )}
            </section>

            {/* SECTION 3: TRANSLATION & LOCAL AI */}
            <section className="rounded-2xl bg-gradient-to-br from-indigo-50/80 to-white border border-indigo-200/80 p-6 space-y-4 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-base text-indigo-950">
                <Zap className="w-5 h-5 text-indigo-600" />
                <span>{t.settingsAiDiagnostics}</span>
              </div>
              <ToggleRow
                label={t.webOpt}
                checked={settings.webTranslation}
                onChange={(v) => void updateSettings({ webTranslation: v })}
              />
              <p className="text-xs text-slate-600 leading-relaxed">{t.settingsAiExplain}</p>
              {permissionError && <p role="alert" className="text-sm text-rose-700">{permissionError}</p>}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <StatusPill title="Translator API" state={aiStatus?.translatorState || 'checking'} />
                <StatusPill title="Summarizer API" state={aiStatus?.summarizerState || 'checking'} />
                <StatusPill title="Gemini Nano (Prompt)" state={aiStatus?.promptState || 'checking'} />
              </div>
            </section>

            {/* SECTION 4: GENERAL PREFERENCES */}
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

            {/* SECTION 5: DOWNLOAD MIRROR */}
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
          </div>
          );
        })()}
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
