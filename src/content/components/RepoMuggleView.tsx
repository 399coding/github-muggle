import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bookmark,
  BookmarkCheck,
  BookOpen,
  Code2,
  ExternalLink,
  HelpCircle,
  Image as ImageIcon,
  Languages,
  MessageCircleQuestion,
  PlayCircle,
  Scale,
  Sparkles,
  Star,
  X,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Wrench,
  Cpu,
} from 'lucide-react';
import type {
  AIEngineSource,
  DifficultyTier,
  DownloadMirrorId,
  DownloadPlan,
  LocaleCode,
  ReadmeVariant,
  ReleaseInfo,
  RepoInsight,
  RepoSnapshot,
  UserEnvironment,
} from '../../types';
import { formatCompactNumber, formatMsg, getDict, getLocaleMeta } from '../../i18n';
import { classifyRepo } from '../../core/classifier';
import { buildDownloadPlan } from '../../core/downloader';
import { fetchLatestRelease, fetchLocalizedReadmeHtml, fetchRepoMetaEnrichment } from '../../core/githubApi';
import { detectUserEnvironment } from '../../core/osDetect';
import { extractLocalizedOneLiner, extractQuickSummarySnippets, parseReadmeHtmlToSections, sanitizeReadmeHtml } from '../../core/parser';
import { generatePlainInsight, isSameLanguage, translateText } from '../../core/aiEngine';
import { allowExternalText, markVerifiedPublicRepo, safeSendRuntimeMessage } from '../../core/services';
import { getLocalizedTutorialLinks } from '../../core/searchHelper';
import { loadBookmarks, toggleBookmark } from '../../core/storage';
import { DownloadPod } from './DownloadPod';
import { CommunityQA } from './CommunityQA';

interface RepoMuggleViewProps {
  initialSnapshot: RepoSnapshot;
  locale: LocaleCode;
  bilingualMode: boolean;
  onExitMuggle: () => void;
  translateAllSignal?: number;
  downloadMirror: DownloadMirrorId;
  customMirrorUrl: string;
  onChangeMirror: (mirror: DownloadMirrorId) => void;
  aiConfigured?: boolean;
  autoAiSummary?: boolean;
  aiProvider?: string;
}

type RepoTab = 'overview' | 'screenshots' | 'qa' | 'tutorials' | 'source';

const VISIBLE_README_LIMIT = 8;
const README_SECTION_TRANSLATE_MAX = 2600;

function pickMatchingVariant(variants: ReadmeVariant[], targetLocale: LocaleCode): ReadmeVariant | null {
  const candidates = variants.filter((v) => v.path.toLowerCase() !== 'readme.md');
  if (candidates.length === 0) return null;
  const exact = candidates.find((v) => v.locale === targetLocale);
  if (exact) return exact;
  if (targetLocale === 'zh-TW') return candidates.find((v) => v.locale === 'zh-CN') || null;
  if (targetLocale === 'zh-CN') return candidates.find((v) => v.locale === 'zh-TW') || null;
  return null;
}

const TIER_STYLES: Record<
  DifficultyTier,
  { bg: string; border: string; titleColor: string; descColor: string; dot: string }
> = {
  ready_app: {
    bg: 'bg-emerald-50 dark:bg-emerald-950/35',
    border: 'border-emerald-200 dark:border-emerald-800/70',
    titleColor: 'text-emerald-900 dark:text-emerald-200',
    descColor: 'text-emerald-800/90 dark:text-emerald-300/90',
    dot: 'bg-emerald-500',
  },
  web_app: {
    bg: 'bg-indigo-50 dark:bg-indigo-950/35',
    border: 'border-indigo-200 dark:border-indigo-800/70',
    titleColor: 'text-indigo-900 dark:text-indigo-200',
    descColor: 'text-indigo-800/90 dark:text-indigo-300/90',
    dot: 'bg-indigo-500',
  },
  guide_list: {
    bg: 'bg-sky-50 dark:bg-sky-950/35',
    border: 'border-sky-200 dark:border-sky-800/70',
    titleColor: 'text-sky-900 dark:text-sky-200',
    descColor: 'text-sky-800/90 dark:text-sky-300/90',
    dot: 'bg-sky-500',
  },
  needs_setup: {
    bg: 'bg-amber-50 dark:bg-amber-950/35',
    border: 'border-amber-200 dark:border-amber-800/70',
    titleColor: 'text-amber-900 dark:text-amber-200',
    descColor: 'text-amber-800/90 dark:text-amber-300/90',
    dot: 'bg-amber-500',
  },
  dev_library: {
    bg: 'bg-rose-50 dark:bg-rose-950/35',
    border: 'border-rose-200 dark:border-rose-800/70',
    titleColor: 'text-rose-900 dark:text-rose-200',
    descColor: 'text-rose-800/90 dark:text-rose-300/90',
    dot: 'bg-rose-500',
  },
};

export const RepoMuggleView: React.FC<RepoMuggleViewProps> = ({
  initialSnapshot,
  locale,
  bilingualMode,
  onExitMuggle,
  translateAllSignal = 0,
  downloadMirror,
  customMirrorUrl,
  onChangeMirror,
  aiConfigured = false,
  autoAiSummary = true,
  aiProvider = '',
}) => {
  const t = getDict(locale);

  const [snapshot, setSnapshot] = useState<RepoSnapshot>(initialSnapshot);
  const [userEnv, setUserEnv] = useState<UserEnvironment>({ os: 'unknown', arch: 'unknown' });
  const [manualDevice, setManualDevice] = useState<UserEnvironment | null>(null);
  const device = manualDevice || userEnv;
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [releaseLoading, setReleaseLoading] = useState(true);
  const [rateLimited, setRateLimited] = useState(false);

  const [translatedDesc, setTranslatedDesc] = useState<string>('');
  const [descSource, setDescSource] = useState<AIEngineSource>('local-rules');
  const [sameLangNotice, setSameLangNotice] = useState(false);

  const [insight, setInsight] = useState<RepoInsight | null>(null);
  const [quickHighlights, setQuickHighlights] = useState<string[]>([]);
  const [quickHowToStart, setQuickHowToStart] = useState<string>('');
  const [insightLoading, setInsightLoading] = useState(false);
  const [aiDownloadPct, setAiDownloadPct] = useState<number | null>(null);

  const [translatedSections, setTranslatedSections] = useState<Record<string, { heading: string; text: string }>>({});
  const [translatingReadme, setTranslatingReadme] = useState(false);
  const [noTranslation, setNoTranslation] = useState(false);
  const [readmeTranslated, setReadmeTranslated] = useState(false);
  const [showOriginalReadme, setShowOriginalReadme] = useState(false);
  const [readmeProgress, setReadmeProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const readmeRunIdRef = React.useRef(0);
  const autoInsightKeyRef = React.useRef('');

  const [activeOfficialVariant, setActiveOfficialVariant] = useState<ReadmeVariant | null>(null);
  const [officialSections, setOfficialSections] = useState<RepoSnapshot['readmeSections'] | null>(null);
  const [officialReadmeText, setOfficialReadmeText] = useState<string>('');
  const [officialReadmeHtml, setOfficialReadmeHtml] = useState<string>('');
  const [translatedReadmeHtml, setTranslatedReadmeHtml] = useState<string>('');
  const [loadingOfficial, setLoadingOfficial] = useState(false);
  const [officialAttemptedKey, setOfficialAttemptedKey] = useState('');
  const [publicVerified, setPublicVerified] = useState(() => allowExternalText());
  const [visibilityChecked, setVisibilityChecked] = useState(() => allowExternalText());
  const officialRunIdRef = React.useRef(0);

  const displayedSections = officialSections || snapshot.readmeSections;
  const effectiveReadmeText = officialReadmeText || snapshot.readmeText;
  const activeSourceHtml = officialReadmeHtml || snapshot.readmeHtml;
  const officialMatchesLocale =
    !!activeOfficialVariant && isSameLanguage(activeOfficialVariant.locale, locale);
  const localizedFallbackOneLiner = useMemo(
    () => (officialMatchesLocale ? extractLocalizedOneLiner(displayedSections, locale) : ''),
    [officialMatchesLocale, displayedSections, locale]
  );
  const canUseExternal = publicVerified || allowExternalText();

  const [activeTab, setActiveTab] = useState<RepoTab>('overview');
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);
  const [showGlossary, setShowGlossary] = useState(false);
  const [isBookmarked, setIsBookmarked] = useState(false);

  // Sync snapshot on repo navigation
  useEffect(() => {
    readmeRunIdRef.current += 1;
    officialRunIdRef.current += 1;
    setSnapshot(initialSnapshot);
    setTranslatedDesc('');
    setInsight(null);
    setQuickHighlights([]);
    setQuickHowToStart('');
    setTranslatedSections({});
    setReadmeTranslated(false);
    setNoTranslation(false);
    setShowOriginalReadme(false);
    setReadmeProgress({ done: 0, total: 0 });
    setSameLangNotice(false);
    setActiveOfficialVariant(null);
    setOfficialSections(null);
    setOfficialReadmeText('');
    setOfficialReadmeHtml('');
    setTranslatedReadmeHtml('');
    setLoadingOfficial(false);
    setOfficialAttemptedKey('');
    const ok = allowExternalText();
    setPublicVerified(ok);
    setVisibilityChecked(ok);
    setActiveTab('overview');
  }, [initialSnapshot.fullName]);

  // Merge late-rendered DOM scrapes for the same repo without churning snapshot reference
  useEffect(() => {
    if (initialSnapshot.fullName !== snapshot.fullName) return;
    setSnapshot((prev) => {
      const hasMoreSections = initialSnapshot.readmeSections.length > prev.readmeSections.length;
      const hasNewReadmeText = prev.readmeText.length === 0 && initialSnapshot.readmeText.length > 0;
      const hasBetterHtml =
        (!prev.readmeHtml && !!initialSnapshot.readmeHtml) ||
        initialSnapshot.readmeHtml.length > prev.readmeHtml.length;
      const hasMoreVariants = initialSnapshot.readmeVariants.length > prev.readmeVariants.length;
      const hasMoreImages = initialSnapshot.galleryImages.length > prev.galleryImages.length;
      const hasMoreFiles = initialSnapshot.fileNames.length > prev.fileNames.length;
      if (!hasMoreSections && !hasNewReadmeText && !hasBetterHtml && !hasMoreVariants && !hasMoreImages && !hasMoreFiles) {
        return prev;
      }
      return {
        ...prev,
        readmeSections: hasMoreSections ? initialSnapshot.readmeSections : prev.readmeSections,
        readmeText: hasNewReadmeText ? initialSnapshot.readmeText : prev.readmeText,
        readmeHtml: hasBetterHtml ? initialSnapshot.readmeHtml : prev.readmeHtml,
        readmeVariants: hasMoreVariants ? initialSnapshot.readmeVariants : prev.readmeVariants,
        galleryImages: hasMoreImages ? initialSnapshot.galleryImages : prev.galleryImages,
        fileNames: hasMoreFiles ? initialSnapshot.fileNames : prev.fileNames,
        detectedLanguage:
          hasMoreSections || hasNewReadmeText ? initialSnapshot.detectedLanguage : prev.detectedLanguage,
      };
    });
  }, [initialSnapshot]);

  // Detect user OS/arch
  useEffect(() => {
    detectUserEnvironment().then(setUserEnv);
  }, []);

  // Load bookmark status
  useEffect(() => {
    loadBookmarks().then((list) => {
      setIsBookmarked(list.some((b) => b.fullName.toLowerCase() === initialSnapshot.fullName.toLowerCase()));
    });
  }, [initialSnapshot.fullName]);

  // Fetch Release + enrich metadata if DOM missed fields (e.g. opened on a subpage)
  useEffect(() => {
    let active = true;
    setReleaseLoading(true);
    setRateLimited(false);

    fetchLatestRelease(initialSnapshot.owner, initialSnapshot.repo).then((res) => {
      if (!active) return;
      setRelease(res.release);
      if (res.rateLimited) setRateLimited(true);
      setReleaseLoading(false);
    });

    if (!allowExternalText() || !initialSnapshot.description || initialSnapshot.stars === 0 || !initialSnapshot.lastUpdated) {
      fetchRepoMetaEnrichment(initialSnapshot.owner, initialSnapshot.repo).then(({ meta }) => {
        if (!active) return;
        if (meta && meta.private === false && meta.full_name?.toLowerCase() === initialSnapshot.fullName.toLowerCase()) {
          markVerifiedPublicRepo(meta.full_name);
          setPublicVerified(true);
        }
        setVisibilityChecked(true);
        if (!meta) return;
        setSnapshot((prev) => ({
          ...prev,
          description: prev.description || meta.description || '',
          homepage: prev.homepage || meta.homepage || '',
          stars: prev.stars || meta.stargazers_count || 0,
          forks: prev.forks || meta.forks_count || 0,
          language: prev.language || meta.language || '',
          license: prev.license || meta.license?.spdx_id || meta.license?.name || '',
          topics: prev.topics.length ? prev.topics : meta.topics || [],
          isArchived: prev.isArchived || !!meta.archived,
          lastUpdated: prev.lastUpdated || meta.pushed_at || '',
          avatarUrl: meta.owner?.avatar_url || prev.avatarUrl,
        }));
      });
    } else {
      setPublicVerified(true);
      setVisibilityChecked(true);
    }

    return () => {
      active = false;
    };
  }, [initialSnapshot.owner, initialSnapshot.repo]);

  // Load an author-provided official localized README (returns true on success)
  const loadOfficialVariant = async (variant: ReadmeVariant | null): Promise<boolean> => {
    const runId = ++officialRunIdRef.current;
    readmeRunIdRef.current += 1;
    setTranslatingReadme(false);

    if (!variant) {
      setActiveOfficialVariant(null);
      setOfficialSections(null);
      setOfficialReadmeText('');
      setOfficialReadmeHtml('');
      setTranslatedReadmeHtml('');
      setLoadingOfficial(false);
      setTranslatedSections({});
      setReadmeTranslated(false);
      setShowOriginalReadme(false);
      setNoTranslation(false);
      return false;
    }

    setLoadingOfficial(true);
    try {
      const { html } = await fetchLocalizedReadmeHtml(
        snapshot.owner,
        snapshot.repo,
        variant.path,
        variant.ref
      );
      if (officialRunIdRef.current !== runId) return false;
      if (!html) return false;

      const parsed = parseReadmeHtmlToSections(html);
      const safeHtml = sanitizeReadmeHtml(html, snapshot.owner, snapshot.repo);
      if (parsed.sections.length === 0 && !safeHtml) return false;

      setActiveOfficialVariant(variant);
      setOfficialSections(parsed.sections);
      setOfficialReadmeText(parsed.text);
      setOfficialReadmeHtml(safeHtml);
      setTranslatedReadmeHtml('');
      setTranslatedSections({});
      setReadmeTranslated(false);
      setShowOriginalReadme(false);
      setNoTranslation(false);
      return true;
    } finally {
      if (officialRunIdRef.current === runId) {
        setLoadingOfficial(false);
      }
    }
  };

  // Auto-detect & load official localized README matching user's locale before falling back to machine translation
  useEffect(() => {
    const key = `${snapshot.fullName}|${locale}`;
    if (isSameLanguage(snapshot.detectedLanguage, locale)) {
      setOfficialAttemptedKey(key);
      return;
    }
    const matched = pickMatchingVariant(snapshot.readmeVariants, locale);
    if (!matched) {
      setOfficialAttemptedKey(key);
      return;
    }

    let cancelled = false;
    const myRunId = officialRunIdRef.current + 1;
    void loadOfficialVariant(matched).finally(() => {
      if (!cancelled && officialRunIdRef.current === myRunId) {
        setOfficialAttemptedKey(key);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [snapshot.fullName, snapshot.readmeVariants, snapshot.detectedLanguage, locale]);

  // Auto-translate short project description + instant local highlights & howToStart with zero extra clicks
  useEffect(() => {
    let active = true;
    if (!snapshot.description && displayedSections.length === 0) return;
    setTranslatedDesc('');
    setQuickHighlights([]);
    setQuickHowToStart('');
    setSameLangNotice(false);

    const { highlights: localSentences, howToStart: rawHowTo } = extractQuickSummarySnippets(
      displayedSections
    );

    const defaultIsSameLang = isSameLanguage(snapshot.detectedLanguage, locale);
    if (defaultIsSameLang) {
      setSameLangNotice(true);
    }

    if (officialMatchesLocale) {
      setQuickHighlights(localSentences);
      setQuickHowToStart(rawHowTo);
    } else if (defaultIsSameLang) {
      setQuickHighlights(localSentences);
      setQuickHowToStart(rawHowTo);
      return;
    } else {
      if (localSentences.length > 0) {
        translateText(localSentences.join('\n'), locale).then((res) => {
          if (!active) return;
          const lines = res.translated
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 3);
          if (lines.length > 0) setQuickHighlights(lines);
        });
      }

      if (rawHowTo) {
        translateText(rawHowTo, locale).then((res) => {
          if (!active) return;
          setQuickHowToStart(res.translated || rawHowTo);
        });
      }
    }

    if (snapshot.description && !defaultIsSameLang && visibilityChecked) {
      translateText(snapshot.description, locale).then((res) => {
        if (!active) return;
        if (res.skippedSameLang) {
          setSameLangNotice(true);
        } else if (res.source !== 'local-rules') {
          setTranslatedDesc(res.translated);
          setDescSource(res.source);
        }
      });
    }

    return () => {
      active = false;
    };
  }, [snapshot.description, snapshot.detectedLanguage, displayedSections, officialMatchesLocale, locale, visibilityChecked, publicVerified]);

  const runFullHtmlTranslation = async (
    sourceHtml: string,
    targetLocale: LocaleCode,
    isAuto: boolean
  ) => {
    if (!sourceHtml || typeof DOMParser === 'undefined') return;
    const runId = ++readmeRunIdRef.current;
    setTranslatingReadme(true);
    setNoTranslation(false);
    setShowOriginalReadme(false);
    setTranslatedReadmeHtml('');

    try {
      const doc = new DOMParser().parseFromString(sourceHtml, 'text/html');
      const blockSelector = 'h1, h2, h3, h4, h5, p, li, blockquote, summary, td, th';
      const candidates = Array.from(doc.body.querySelectorAll(blockSelector)).filter((el) => {
        if (el.closest('pre, code')) return false;
        if (el.querySelector(blockSelector)) return false;
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (text.length < 4) return false;
        if (!/[a-zA-Z\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(text)) return false;
        return true;
      }).slice(0, 60);

      if (candidates.length === 0) return;

      const batches: Array<Array<{ el: Element; text: string }>> = [];
      let current: Array<{ el: Element; text: string }> = [];
      let currentLen = 0;
      for (const el of candidates) {
        const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (current.length >= 5 || (current.length > 0 && currentLen + text.length > 1400)) {
          batches.push(current);
          current = [];
          currentLen = 0;
        }
        current.push({ el, text });
        currentLen += text.length;
      }
      if (current.length > 0) batches.push(current);

      setReadmeProgress({ done: 0, total: candidates.length });
      let done = 0;
      let translatedCount = 0;
      let hadUnavailable = false;
      let consecutiveUnavailable = 0;

      const applyTranslated = (el: Element, origText: string, trText: string) => {
        const tr = trText.trim();
        if (!tr || tr === origText) return false;
        const hasMedia = !!el.querySelector('img, picture, video');
        const hasRichInline = !!el.querySelector('a, code');
        if (!hasMedia && !hasRichInline) {
          el.textContent = tr;
        } else if (hasMedia) {
          const span = doc.createElement('span');
          span.className = 'muggle-tr-block';
          span.textContent = tr;
          el.appendChild(span);
        } else {
          const origHtml = el.innerHTML;
          el.textContent = '';
          const trSpan = doc.createElement('span');
          trSpan.className = 'muggle-tr-block';
          trSpan.textContent = tr;
          el.appendChild(trSpan);
          if (bilingualMode) {
            const origSpan = doc.createElement('span');
            origSpan.className = 'muggle-orig-inline';
            origSpan.innerHTML = origHtml;
            el.appendChild(origSpan);
          }
        }
        return true;
      };

      for (const batch of batches) {
        if (readmeRunIdRef.current !== runId) return;
        const joined = batch.map((b) => b.text).join('\n');
        const res = await translateText(joined, targetLocale);
        if (readmeRunIdRef.current !== runId) return;

        if (!res.skippedSameLang && res.source === 'local-rules') {
          hadUnavailable = true;
          consecutiveUnavailable += 1;
          done += batch.length;
          setReadmeProgress({ done, total: candidates.length });
          if (isAuto && consecutiveUnavailable >= 2) break;
          continue;
        }

        consecutiveUnavailable = 0;
        const lines = res.translated.split('\n').map((l) => l.trim());
        if (lines.length === batch.length) {
          batch.forEach((b, idx) => {
            if (applyTranslated(b.el, b.text, lines[idx] || '')) translatedCount += 1;
          });
        } else {
          for (const b of batch) {
            if (readmeRunIdRef.current !== runId) return;
            const single = await translateText(b.text, targetLocale);
            if (applyTranslated(b.el, b.text, single.translated)) translatedCount += 1;
          }
        }

        done += batch.length;
        setReadmeProgress({ done, total: candidates.length });
        if (translatedCount > 0) {
          setTranslatedReadmeHtml(doc.body.innerHTML);
          setReadmeTranslated(true);
        }
      }

      if (readmeRunIdRef.current === runId) {
        setReadmeTranslated(translatedCount > 0);
        setNoTranslation(translatedCount === 0 && hadUnavailable);
      }
    } finally {
      if (readmeRunIdRef.current === runId) {
        setTranslatingReadme(false);
      }
    }
  };

  const runReadmeTranslation = async (
    sections: RepoSnapshot['readmeSections'],
    targetLocale: LocaleCode,
    isAuto: boolean
  ) => {
    const targetSections = sections.slice(0, VISIBLE_README_LIMIT);
    if (targetSections.length === 0) return;

    const runId = ++readmeRunIdRef.current;
    setTranslatingReadme(true);
    setNoTranslation(false);
    setShowOriginalReadme(false);
    setReadmeProgress({ done: 0, total: targetSections.length });

    let translatedCount = 0;
    let hadUnavailable = false;
    let consecutiveUnavailable = 0;

    try {
      for (let i = 0; i < targetSections.length; i++) {
        if (readmeRunIdRef.current !== runId) return;
        const sec = targetSections[i];
        const sliceText = sec.text.slice(0, README_SECTION_TRANSLATE_MAX);
        const [hRes, tRes] = await Promise.all([
          translateText(sec.heading, targetLocale),
          translateText(sliceText, targetLocale),
        ]);
        if (readmeRunIdRef.current !== runId) return;

        setReadmeProgress({ done: i + 1, total: targetSections.length });

        const unavailable =
          !hRes.skippedSameLang &&
          hRes.source === 'local-rules' &&
          !tRes.skippedSameLang &&
          tRes.source === 'local-rules';

        if (unavailable) {
          hadUnavailable = true;
          consecutiveUnavailable += 1;
          if (isAuto && consecutiveUnavailable >= 2) break;
          continue;
        }

        consecutiveUnavailable = 0;
        const changed =
          (!!hRes.translated && hRes.translated !== sec.heading) ||
          (!!tRes.translated && tRes.translated !== sliceText);
        if (changed) {
          translatedCount += 1;
          setTranslatedSections((prev) => ({
            ...prev,
            [sec.id]: {
              heading: hRes.translated || sec.heading,
              text: tRes.translated ? tRes.translated + sec.text.slice(README_SECTION_TRANSLATE_MAX) : sec.text,
            },
          }));
          setReadmeTranslated(true);
        }
      }

      if (readmeRunIdRef.current === runId) {
        setReadmeTranslated(translatedCount > 0);
        setNoTranslation(translatedCount === 0 && hadUnavailable);
      }
    } finally {
      if (readmeRunIdRef.current === runId) {
        setTranslatingReadme(false);
      }
    }
  };

  // Auto-translate full README on open only after checking official localized READMEs & public visibility
  useEffect(() => {
    const key = `${snapshot.fullName}|${locale}`;
    if (!visibilityChecked || officialAttemptedKey !== key || loadingOfficial || officialMatchesLocale) {
      return;
    }
    if ((displayedSections.length === 0 && !activeSourceHtml) || (!activeOfficialVariant && isSameLanguage(snapshot.detectedLanguage, locale))) {
      return;
    }
    setTranslatedSections({});
    setTranslatedReadmeHtml('');
    setReadmeTranslated(false);
    setNoTranslation(false);
    setShowOriginalReadme(false);
    if (activeSourceHtml) {
      void runFullHtmlTranslation(activeSourceHtml, locale, true);
    } else {
      void runReadmeTranslation(displayedSections, locale, true);
    }

    return () => {
      readmeRunIdRef.current += 1;
    };
  }, [snapshot.fullName, activeSourceHtml, displayedSections, snapshot.detectedLanguage, locale, visibilityChecked, publicVerified, officialAttemptedKey, loadingOfficial, officialMatchesLocale, activeOfficialVariant]);

  const initialSignal = React.useRef(translateAllSignal);
  // Respond to top-bar "Translate All" signal
  useEffect(() => {
    if (translateAllSignal > initialSignal.current) {
      setShowOriginalReadme(false);
      if (!readmeTranslated && !translatingReadme) {
        void handleTranslateReadme();
      }
      handleGenerateInsight();
    }
  }, [translateAllSignal]);

  const result = useMemo(() => classifyRepo(snapshot, release), [snapshot, release]);

  const downloadPlan: DownloadPlan = useMemo(
    () => buildDownloadPlan(release, device, snapshot.homepage, snapshot.latestReleaseUrl),
    [release, device, snapshot.homepage, snapshot.latestReleaseUrl]
  );
  const classification = result.tier === 'ready_app' && !downloadPlan.recommended
    ? { ...result, tier: 'needs_setup' as const } : result;

  const tutorialLinks = useMemo(
    () => getLocalizedTutorialLinks(snapshot.repo, snapshot.fullName, locale),
    [snapshot.repo, snapshot.fullName, locale]
  );

  const handleGenerateInsight = async () => {
    if (insightLoading) return;
    setInsightLoading(true);
    setAiDownloadPct(null);
    try {
      const effectiveSnapshot = activeOfficialVariant
        ? { ...snapshot, readmeText: effectiveReadmeText, readmeSections: displayedSections }
        : snapshot;
      const result = await generatePlainInsight(effectiveSnapshot, locale, (pct) => {
        if (pct > 0 && pct < 100) setAiDownloadPct(pct);
      });
      setInsight(result);
    } catch (err) {
      setInsight({
        oneLiner: translatedDesc || snapshot.description || snapshot.fullName,
        highlights: quickHighlights,
        howToStart: quickHowToStart,
        aiError: err instanceof Error ? err.message : 'Unexpected error',
        source: descSource,
      });
    } finally {
      setInsightLoading(false);
      setAiDownloadPct(null);
    }
  };

  const handleTranslateReadme = async () => {
    if (translatingReadme) return;
    if (activeSourceHtml) {
      await runFullHtmlTranslation(activeSourceHtml, locale, false);
    } else if (displayedSections.length > 0) {
      await runReadmeTranslation(displayedSections, locale, false);
    }
  };

  const handleOpenTranslationSettings = () => {
    safeSendRuntimeMessage({ type: 'MUGGLE_OPEN_HUB', tab: 'settings' });
  };

  const handleOpenAiSettings = () => {
    safeSendRuntimeMessage({ type: 'MUGGLE_OPEN_HUB', tab: 'ai' });
  };

  // Auto-run AI plain-language summary once per repo/locale/provider when user configured an AI provider
  useEffect(() => {
    if (!aiConfigured || !autoAiSummary || !visibilityChecked) return;
    if (!snapshot.description && displayedSections.length === 0) return;
    if (officialAttemptedKey !== `${snapshot.fullName}|${locale}` || loadingOfficial) return;
    if (insight || insightLoading) return;
    const key = `${snapshot.fullName}|${locale}|${aiProvider}`;
    if (autoInsightKeyRef.current === key) return;
    autoInsightKeyRef.current = key;
    void handleGenerateInsight();
  }, [aiConfigured, autoAiSummary, aiProvider, visibilityChecked, publicVerified, snapshot.fullName, snapshot.description, displayedSections.length, locale, officialAttemptedKey, loadingOfficial, insight, insightLoading]);

  const handleToggleBookmark = async () => {
    const res = await toggleBookmark({
      fullName: snapshot.fullName,
      owner: snapshot.owner,
      repo: snapshot.repo,
      url: snapshot.url,
      description: translatedDesc || snapshot.description,
      lastKnownTag: release?.tagName || snapshot.latestReleaseTag || undefined,
      latestTag: release?.tagName || snapshot.latestReleaseTag || undefined,
      tier: classification.tier,
      stars: snapshot.stars,
    });
    setIsBookmarked(res.saved);
  };

  const tierStyle = TIER_STYLES[classification.tier];
  const tierTitle = String(t[`tier_${classification.tier}_title` as keyof typeof t]);
  const tierDesc = String(t[`tier_${classification.tier}_desc` as keyof typeof t]);
  const healthLabel = String(t[`health_${classification.health}` as keyof typeof t]);
  const licenseLabel = String(t[`license_${classification.licenseFriendly}` as keyof typeof t]);

  const sourceLabel = (src: AIEngineSource) => {
    const key = `aiSource_${src.replace(/-/g, '_')}` as keyof typeof t;
    return String(t[key] || src);
  };

  const TierIcon = () => {
    switch (classification.tier) {
      case 'ready_app':
        return <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />;
      case 'web_app':
        return <Globe className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />;
      case 'guide_list':
        return <BookOpen className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />;
      case 'needs_setup':
        return <Wrench className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />;
      case 'dev_library':
        return <Cpu className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />;
    }
  };

  const updatedText = useMemo(() => {
    const d = classification.daysSinceUpdate;
    if (d === null) return '';
    if (d === 0) return t.updatedToday;
    if (d >= 365) return formatMsg(t.updatedLongAgo, { years: Math.floor(d / 365) });
    return formatMsg(t.updatedDaysAgo, { days: d });
  }, [classification.daysSinceUpdate, t]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* HERO ID CARD */}
      <section className="rounded-3xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-800/95 shadow-card p-6 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0 flex-1">
            <div className="w-16 h-16 shrink-0 rounded-2xl bg-indigo-100 text-indigo-700 font-bold text-2xl grid place-items-center overflow-hidden">
              <img onError={e => {e.currentTarget.hidden=true; e.currentTarget.style.display='none';}}
              src={snapshot.avatarUrl}
              alt={snapshot.owner}
              className="w-16 h-16 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm bg-slate-100 shrink-0 object-cover"
            />
              <span>{snapshot.repo.charAt(0).toUpperCase()}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight break-words">
                  {snapshot.repo}
                </h1>
                <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                  by {snapshot.owner}
                </span>
              </div>

              {/* Translated / Plain Description */}
              <p className="mt-2 text-base text-slate-700 dark:text-slate-200 leading-relaxed">
                {translatedDesc || localizedFallbackOneLiner || snapshot.description || snapshot.fullName}
              </p>

              {bilingualMode && translatedDesc && translatedDesc !== snapshot.description && (
                <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                  {snapshot.description}
                </p>
              )}
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleBookmark}
              className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer border transition-all ${
                isBookmarked
                  ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300'
                  : 'bg-slate-50 dark:bg-slate-700/70 border-slate-200 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:border-indigo-400'
              }`}
            >
              {isBookmarked ? <BookmarkCheck className="w-4 h-4" /> : <Bookmark className="w-4 h-4" />}
              <span>{isBookmarked ? t.bookmarkSaved : t.bookmarkSave}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGlossary(!showGlossary)}
              title={t.glossaryTitle}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors"
            >
              <HelpCircle className="w-4 h-4" />
              <span className="hidden sm:inline">{t.glossaryTitle}</span>
            </button>
          </div>
        </div>

        {/* DIFFICULTY TRAFFIC LIGHT BANNER */}
        <div className={`rounded-2xl border p-4 flex items-start gap-3 ${tierStyle.bg} ${tierStyle.border}`}>
          <div className="mt-0.5">
            <TierIcon />
          </div>
          <div className="min-w-0 flex-1">
            <div className={`font-bold text-sm sm:text-base flex items-center gap-2 ${tierStyle.titleColor}`}>
              <span className={`w-2.5 h-2.5 rounded-full ${tierStyle.dot}`} />
              <span>{tierTitle}</span>
            </div>
            <p className={`text-xs sm:text-sm mt-1 leading-relaxed ${tierStyle.descColor}`}>{tierDesc}</p>
          </div>
        </div>

        {/* TRUST & ACTIVITY METADATA BAR */}
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 font-semibold border border-amber-200/70 dark:border-amber-800/60">
            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
            {formatMsg(t.starsLabel, { count: formatCompactNumber(snapshot.stars, locale) })}
          </span>

          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full font-semibold border ${
              classification.health === 'active' || classification.health === 'maintained'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-800/60'
                : classification.health === 'stale' || classification.health === 'archived'
                ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200/70 dark:border-rose-800/60'
                : 'bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600'
            }`}
          >
            {classification.health === 'stale' || classification.health === 'archived' ? (
              <AlertTriangle className="w-3.5 h-3.5" />
            ) : (
              <Activity className="w-3.5 h-3.5" />
            )}
            <span>
              {healthLabel}
              {updatedText ? ` · ${updatedText}` : ''}
            </span>
          </span>

          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 dark:bg-slate-700/80 text-slate-700 dark:text-slate-200 font-medium border border-slate-200/70 dark:border-slate-600/60">
            <Scale className="w-3.5 h-3.5 text-indigo-500" />
            <span>{licenseLabel}</span>
          </span>

          {sameLangNotice && (
            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 font-medium">
              <Sparkles className="w-3.5 h-3.5" />
              {t.sameLangSkip}
            </span>
          )}
        </div>

        {/* OPTIONAL INTERACTIVE JARGON GLOSSARY DRAWER */}
        {showGlossary && (
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-indigo-200/80 dark:border-indigo-800/60 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                <HelpCircle className="w-4 h-4" />
                <span>{t.glossaryTitle}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowGlossary(false)}
                className="p-1 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-500 cursor-pointer bg-transparent border-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {Object.entries(t.glossary).map(([term, meaning]) => (
                <div
                  key={term}
                  className="rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700 p-2.5 text-xs"
                >
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{term}</span>
                  <p className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">{meaning}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* PROMINENT FULL-WIDTH 3-SECOND PLAIN-LANGUAGE INSIGHT SPOTLIGHT */}
      {(() => {
        const displayOneLiner =
          insight?.oneLiner || translatedDesc || localizedFallbackOneLiner || snapshot.description || snapshot.fullName;
        const displayHighlights = insight ? insight.highlights : quickHighlights;
        const displayHowToStart = insight ? insight.howToStart : quickHowToStart;

        return (
          <section
            aria-label={t.aiInsightTitle}
            className="relative overflow-hidden rounded-3xl border-2 border-indigo-200/90 dark:border-indigo-700/70 bg-gradient-to-br from-indigo-50/90 via-violet-50/50 to-white dark:from-indigo-950/50 dark:via-violet-950/30 dark:to-slate-800/95 shadow-card p-5 sm:p-6 space-y-4"
          >
            <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500" />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-sm shrink-0">
                  <Sparkles className="w-4 h-4 text-amber-300" />
                </span>
                <h2 className="font-extrabold text-slate-900 dark:text-white text-base sm:text-lg m-0">
                  {t.aiInsightTitle}
                </h2>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                  {sourceLabel(insight?.source || (insightLoading && aiConfigured ? 'byok-llm' : descSource))}
                </span>
                <button
                  type="button"
                  onClick={handleOpenAiSettings}
                  className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white/80 dark:bg-slate-800 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 text-slate-600 dark:text-slate-300 border border-indigo-200/70 dark:border-indigo-700/70 cursor-pointer transition-colors"
                >
                  {t.aiSwitchBtn}
                </button>
              </div>

              <button
                type="button"
                onClick={handleGenerateInsight}
                disabled={insightLoading}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 disabled:opacity-60 text-white font-bold text-xs shadow-glow cursor-pointer border-0 transition-all active:scale-[0.98] shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                <span>
                  {insightLoading
                    ? aiDownloadPct !== null
                      ? formatMsg(t.aiDownloadModelHint, { pct: aiDownloadPct })
                      : t.aiGenerating
                    : insight
                    ? t.aiRegenerateBtn
                    : t.aiGenerateBtn}
                </span>
              </button>
            </div>

            {!insightLoading && insight?.aiError && (
              <div
                role="status"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-300"
              >
                <span>{formatMsg(t.aiSummaryFallbackHint, { reason: insight.aiError })}</span>
                <button
                  type="button"
                  onClick={handleOpenAiSettings}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold border-0 cursor-pointer shrink-0 transition-colors"
                >
                  {t.aiSwitchBtn}
                </button>
              </div>
            )}

            {insightLoading ? (
              <div className="py-6 text-center space-y-2.5">
                <div className="w-7 h-7 mx-auto rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin" />
                <p className="text-xs text-indigo-700 dark:text-indigo-300 font-medium">
                  {aiDownloadPct !== null
                    ? formatMsg(t.aiDownloadModelHint, { pct: aiDownloadPct })
                    : t.aiGenerating}
                </p>
              </div>
            ) : (() => {
              const hasWho = !!insight?.whoIsItFor;
              const hasStart = !!displayHowToStart;
              const hasCaveats = !!insight?.caveats;
              const bottomCount = Number(hasWho) + Number(hasStart) + Number(hasCaveats);
              const bottomGridClass =
                bottomCount === 1
                  ? 'grid-cols-1'
                  : bottomCount === 2
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1 md:grid-cols-3';

              return (
                <div className="space-y-3.5">
                  {/* ROW 1: Equal-height What It Does + Analogy alongside Key Highlights */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-stretch">
                    <div
                      className={`${
                        displayHighlights.length > 0 ? 'md:col-span-7' : 'md:col-span-12'
                      } rounded-2xl bg-white/85 dark:bg-slate-900/60 border border-indigo-100 dark:border-indigo-800/50 p-4 h-full flex flex-col justify-center gap-3`}
                    >
                      <div>
                        <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mb-1">
                          {t.aiWhatItDoes}
                        </div>
                        <p className="text-sm sm:text-base font-bold text-slate-900 dark:text-white leading-snug m-0">
                          {displayOneLiner}
                        </p>
                      </div>

                      {insight?.plainAnalogy && (
                        <div className="rounded-xl bg-violet-50/90 dark:bg-violet-950/40 border border-violet-200/80 dark:border-violet-800/60 px-3.5 py-2.5">
                          <div className="text-[11px] font-bold text-violet-700 dark:text-violet-300 mb-0.5">
                            {t.aiPlainAnalogy}
                          </div>
                          <p className="text-xs sm:text-sm text-violet-950/90 dark:text-violet-100 leading-relaxed m-0">
                            {insight.plainAnalogy}
                          </p>
                        </div>
                      )}
                    </div>

                    {displayHighlights.length > 0 && (
                      <div className="md:col-span-5 rounded-2xl bg-white/85 dark:bg-slate-900/60 border border-indigo-100 dark:border-indigo-800/50 p-4 h-full">
                        <div className="text-xs font-bold text-indigo-600 dark:text-indigo-400 mb-2">
                          {t.aiHighlights}
                        </div>
                        <ul className="space-y-2 m-0 p-0 list-none">
                          {displayHighlights.map((h, i) => (
                            <li
                              key={i}
                              className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed"
                            >
                              <span className="w-5 h-5 rounded-full bg-indigo-100 dark:bg-indigo-900/70 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] grid place-items-center shrink-0 mt-0.5">
                                {i + 1}
                              </span>
                              <span>{h}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>

                  {/* ROW 2: Evenly distributed Who / How To Start / Caveats */}
                  {bottomCount > 0 && (
                    <div className={`grid ${bottomGridClass} gap-3.5 items-stretch`}>
                      {hasWho && (
                        <div className="rounded-2xl bg-sky-50/85 dark:bg-sky-950/35 border border-sky-200/80 dark:border-sky-800/60 p-3.5 h-full">
                          <div className="text-xs font-bold text-sky-700 dark:text-sky-400 mb-1">
                            {t.aiWhoIsItFor}
                          </div>
                          <p className="text-xs sm:text-sm text-sky-950/90 dark:text-sky-200 leading-relaxed m-0">
                            {insight?.whoIsItFor}
                          </p>
                        </div>
                      )}

                      {hasStart && (
                        <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/35 border border-emerald-200/80 dark:border-emerald-800/60 p-3.5 h-full">
                          <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 mb-1">
                            {t.aiHowToStart}
                          </div>
                          <p className="text-xs sm:text-sm text-emerald-950/90 dark:text-emerald-200 leading-relaxed m-0">
                            {displayHowToStart}
                          </p>
                        </div>
                      )}

                      {hasCaveats && (
                        <div className="rounded-2xl bg-amber-50/85 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 p-3.5 h-full">
                          <div className="text-xs font-bold text-amber-800 dark:text-amber-300 mb-1">
                            {t.aiCaveats}
                          </div>
                          <p className="text-xs sm:text-sm text-amber-950/90 dark:text-amber-200 leading-relaxed m-0">
                            {insight?.caveats}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {!aiConfigured && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/80 dark:bg-slate-900/60 border border-dashed border-violet-300 dark:border-violet-700/80 px-4 py-3">
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed m-0 flex-1 min-w-[220px]">
                  {t.aiUpgradeBanner}
                </p>
                <button
                  type="button"
                  onClick={handleOpenAiSettings}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-700 hover:to-fuchsia-700 text-white text-xs font-bold cursor-pointer border-0 shadow-sm shrink-0 transition-all"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  <span>{t.aiUpgradeBtn}</span>
                </button>
              </div>
            )}
          </section>
        );
      })()}

      {/* TWO-COLUMN BODY */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* RIGHT COLUMN FIRST ON MOBILE: SMART DOWNLOAD POD */}
        <aside className="lg:col-span-5 lg:order-2 lg:sticky lg:top-20 space-y-5">
          <DownloadPod
            plan={downloadPlan}
            loading={releaseLoading}
            rateLimited={rateLimited}
            userEnv={device}
            mirrorsAllowed={canUseExternal}
            detected={userEnv}
            manual={!!manualDevice}
            changeDevice={setManualDevice}
            preview={!!release?.prerelease}
            tier={classification.tier}
            locale={locale}
            fallbackReleaseUrl={snapshot.latestReleaseUrl}
            downloadMirror={downloadMirror}
            customMirrorUrl={customMirrorUrl}
            onChangeMirror={onChangeMirror}
          />
        </aside>

        {/* LEFT MAIN CONTENT COLUMN */}
        <main className="lg:col-span-7 lg:order-1 space-y-5">
          {/* SCREENSHOT PREVIEW STRIP (APP STORE FEEL) */}
          {snapshot.galleryImages.length > 0 && (
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-800/90 p-4 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-indigo-500" />
                  {formatMsg(t.tabScreenshots, { count: snapshot.galleryImages.length })}
                </span>
              </div>
              <div className="flex gap-3 overflow-x-auto pb-2 muggle-scroll">
                {snapshot.galleryImages.slice(0, 6).map((imgUrl, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setLightboxImg(imgUrl)}
                    className="shrink-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 hover:ring-2 hover:ring-indigo-500 transition-all cursor-pointer p-0"
                  >
                    <img
                      src={imgUrl}
                      alt={`${snapshot.repo} preview ${idx + 1}`}
                      className="h-44 w-auto max-w-[340px] object-cover block"
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* NAVIGATION TABS */}
          <div className="rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-800/90 shadow-card overflow-hidden">
            <div className="flex items-center gap-1 p-2 border-b border-slate-100 dark:border-slate-700/80 overflow-x-auto muggle-scroll bg-slate-50/70 dark:bg-slate-900/40">
              <TabButton
                active={activeTab === 'overview'}
                onClick={() => setActiveTab('overview')}
                icon={<BookOpen className="w-4 h-4" />}
                label={t.tabOverview}
              />
              <TabButton
                active={activeTab === 'qa'}
                onClick={() => setActiveTab('qa')}
                icon={<MessageCircleQuestion className="w-4 h-4" />}
                label={formatMsg(t.tabQA, { count: 'Hot' })}
              />
              <TabButton
                active={activeTab === 'tutorials'}
                onClick={() => setActiveTab('tutorials')}
                icon={<PlayCircle className="w-4 h-4" />}
                label={t.tabTutorials}
              />
              <TabButton
                active={activeTab === 'source'}
                onClick={() => setActiveTab('source')}
                icon={<Code2 className="w-4 h-4" />}
                label={t.tabSource}
              />
            </div>

            <div className="p-5 sm:p-6">
              {/* TAB 1: STRUCTURED README OVERVIEW */}
              {activeTab === 'overview' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700/70">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>README · {displayedSections.length}</span>
                      {loadingOfficial && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-medium">
                          {formatMsg(t.officialReadmeLoading, { lang: getLocaleMeta(locale).nativeName })}
                        </span>
                      )}
                      {!loadingOfficial && activeOfficialVariant && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                          {formatMsg(t.officialReadmeBadge, { lang: activeOfficialVariant.label })}
                        </span>
                      )}
                      {!loadingOfficial && translatingReadme && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-medium">
                          {t.translating} ({readmeProgress.done}/{readmeProgress.total})
                        </span>
                      )}
                      {!loadingOfficial && !activeOfficialVariant && !translatingReadme && readmeTranslated && !showOriginalReadme && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-medium">
                          {t.autoTranslatedTag}
                        </span>
                      )}
                    </div>
                    {!officialMatchesLocale && !(!activeOfficialVariant && sameLangNotice) && displayedSections.length > 0 && (
                      translatingReadme ? (
                        <button
                          type="button"
                          disabled
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 opacity-60 text-white text-xs font-semibold border-0 shadow-sm"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          <span>
                            {t.translating} ({readmeProgress.done}/{readmeProgress.total})
                          </span>
                        </button>
                      ) : readmeTranslated ? (
                        <button
                          type="button"
                          onClick={() => setShowOriginalReadme((v) => !v)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 text-xs font-semibold cursor-pointer shadow-sm transition-colors"
                        >
                          <Languages className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                          <span>{showOriginalReadme ? t.showTranslatedBtn : t.showOriginalBtn}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleTranslateReadme}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer border-0 shadow-sm transition-colors"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          <span>{t.translatePageBtn}</span>
                        </button>
                      )
                    )}
                  </div>

                  {snapshot.readmeVariants.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-slate-500 dark:text-slate-400 font-medium mr-0.5">
                        {t.officialReadmeAvailable}
                      </span>
                      <button
                        type="button"
                        disabled={loadingOfficial}
                        onClick={() => void loadOfficialVariant(null)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                          !activeOfficialVariant
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                        }`}
                      >
                        {t.officialReadmeDefault}
                      </button>
                      {snapshot.readmeVariants.map((variant) => {
                        const isSelected =
                          activeOfficialVariant?.path === variant.path &&
                          activeOfficialVariant?.ref === variant.ref;
                        return (
                          <button
                            key={`${variant.locale}-${variant.path}`}
                            type="button"
                            disabled={loadingOfficial}
                            onClick={() => void loadOfficialVariant(variant)}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-400'
                            }`}
                          >
                            {variant.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {noTranslation && !officialMatchesLocale && (
                    <div
                      role="status"
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/60 px-3.5 py-2.5 text-xs sm:text-sm text-amber-800 dark:text-amber-300"
                    >
                      <span>{t.originalHint}</span>
                      {canUseExternal && (
                        <button
                          type="button"
                          onClick={handleOpenTranslationSettings}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer border-0 shrink-0 transition-colors"
                        >
                          <span>{t.openTranslationSettings}</span>
                        </button>
                      )}
                    </div>
                  )}
                  {(() => {
                    const renderedReadmeHtml =
                      !showOriginalReadme && !officialMatchesLocale && translatedReadmeHtml
                        ? translatedReadmeHtml
                        : activeSourceHtml;
                    if (renderedReadmeHtml) {
                      return (
                        <div className="rounded-2xl bg-slate-50/40 dark:bg-slate-900/35 border border-slate-200/60 dark:border-slate-700/60 p-5 sm:p-6">
                          <div
                            className="muggle-readme"
                            dangerouslySetInnerHTML={{ __html: renderedReadmeHtml }}
                          />
                        </div>
                      );
                    }
                    if (displayedSections.length === 0) {
                      return (
                        <p className="text-sm text-slate-500 dark:text-slate-400">
                          {translatedDesc || localizedFallbackOneLiner || snapshot.description || 'No README found on this page.'}
                        </p>
                      );
                    }
                    return (
                      <div className="space-y-5">
                        {displayedSections.map((sec) => {
                          const activeTr = !showOriginalReadme && !officialMatchesLocale ? translatedSections[sec.id] : undefined;
                          return (
                            <article
                              key={sec.id}
                              className="rounded-xl bg-slate-50/70 dark:bg-slate-900/50 border border-slate-200/60 dark:border-slate-700/60 p-4 space-y-2"
                            >
                              <h3 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                                <span>{activeTr?.heading || sec.heading}</span>
                                {activeTr && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-semibold">
                                    {t.translatedTag}
                                  </span>
                                )}
                              </h3>
                              <p className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed break-words">
                                {activeTr?.text || sec.text}
                              </p>
                              {bilingualMode && activeTr && activeTr.text !== sec.text && (
                                <details className="pt-1">
                                  <summary className="text-xs text-slate-400 hover:text-indigo-500 cursor-pointer select-none">
                                    Original ({sec.heading})
                                  </summary>
                                  <p className="mt-1.5 text-xs text-slate-400 dark:text-slate-500 whitespace-pre-line leading-relaxed">
                                    {sec.text}
                                  </p>
                                </details>
                              )}
                            </article>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* TAB 2: COMMUNITY Q&A (ZERO-SERVER FORUM) */}
              {activeTab === 'qa' && (
                <CommunityQA
                  owner={snapshot.owner}
                  repo={snapshot.repo}
                  locale={locale}
                  bilingualMode={bilingualMode}
                />
              )}

              {/* TAB 3: LOCALIZED VIDEO TUTORIALS & REVIEWS */}
              {activeTab === 'tutorials' && (
                <div className="space-y-4">
                  <p className="text-sm text-slate-600 dark:text-slate-300">{t.tutorialsIntro}</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {tutorialLinks.map((link) => (
                      <a
                        key={link.siteName}
                        href={link.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="group flex items-center justify-between gap-3 p-4 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/50 hover:border-indigo-400 hover:bg-indigo-50/50 dark:hover:bg-indigo-950/30 transition-all no-underline"
                      >
                        <div>
                          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300">
                            {link.badge}
                          </span>
                          <div className="font-bold text-sm text-slate-900 dark:text-white mt-1.5 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                            {formatMsg(t.tutorialSearchBtn, { site: link.siteName })}
                          </div>
                        </div>
                        <ExternalLink className="w-4 h-4 text-slate-400 group-hover:text-indigo-500 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {/* TAB 4: SOURCE CODE ESCAPE HATCH */}
              {activeTab === 'source' && (
                <div className="py-6 text-center space-y-4">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-300">
                    <Code2 className="w-6 h-6" />
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
                    {t.sourceWarning}
                  </p>
                  {snapshot.fileNames.length > 0 && (
                    <div className="flex flex-wrap justify-center gap-1.5 max-w-lg mx-auto">
                      {snapshot.fileNames.slice(0, 14).map((f) => (
                        <span
                          key={f}
                          className="text-xs font-mono px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700"
                        >
                          {f}
                        </span>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={onExitMuggle}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-semibold text-sm cursor-pointer border-0 hover:opacity-90 transition-opacity"
                  >
                    <span>{t.openRawSource}</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </main>
      </div>

      {/* LIGHTBOX FOR PREVIEW IMAGES */}
      {lightboxImg && (
        <div
          onClick={() => setLightboxImg(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 cursor-zoom-out"
        >
          <button
            type="button"
            onClick={() => setLightboxImg(null)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/15 hover:bg-white/25 text-white border-0 cursor-pointer"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxImg}
            alt="Preview zoom"
            className="max-w-full max-h-[88vh] rounded-2xl shadow-2xl object-contain"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};

const TabButton: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}> = ({ active, onClick, icon, label }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap cursor-pointer border-0 transition-all ${
      active
        ? 'bg-indigo-600 text-white shadow-sm'
        : 'bg-transparent text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700/70'
    }`}
  >
    {icon}
    <span>{label}</span>
  </button>
);
