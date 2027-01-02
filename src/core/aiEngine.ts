import type {
  AIEngineSource,
  AiSearchPick,
  AiSearchResult,
  AIStatus,
  BYOKConfig,
  LocaleCode,
  RepoInsight,
  RepoSnapshot,
  SearchResultCard,
} from '../types';
import { allowExternalText } from './services';
import { getLocaleMeta } from '../i18n';
import { getCached, loadSettings, setCached } from './storage';
import { detectTextLanguageSimple, extractLocalizedOneLiner, extractQuickSummarySnippets } from './parser';
import { getAIProviderMeta } from './aiProviders';
import { fetchReposByFullNames, searchGitHubRepos } from './githubApi';
import { buildQuickRuleSearchQuery, isSpamOrDeprecatedRepo } from './searchHelper';

// Type declarations for Chrome 138+ Built-in AI Global APIs
interface ChromeDownloadMonitor {
  addEventListener: (event: 'downloadprogress', cb: (e: { loaded: number; total?: number }) => void) => void;
}
interface ChromeTranslatorInstance {
  translate: (text: string) => Promise<string>;
  destroy?: () => void;
}
interface ChromeTranslatorStatic {
  availability: (opts: { sourceLanguage: string; targetLanguage: string }) => Promise<string>;
  create: (opts: {
    sourceLanguage: string;
    targetLanguage: string;
    monitor?: (m: ChromeDownloadMonitor) => void;
  }) => Promise<ChromeTranslatorInstance>;
}
interface ChromeDetectorStatic {
  availability: () => Promise<string>;
  create: () => Promise<{ detect: (text: string) => Promise<Array<{ detectedLanguage: string; confidence: number }>> }>;
}
interface ChromeSummarizerStatic {
  availability: (opts?: { outputLanguage?: string }) => Promise<string>;
  create: (opts?: {
    type?: 'key-points' | 'tldr' | 'teaser' | 'headline';
    format?: 'markdown' | 'plain-text';
    length?: 'short' | 'medium' | 'long';
    outputLanguage?: string;
    sharedContext?: string;
    monitor?: (m: ChromeDownloadMonitor) => void;
  }) => Promise<{ summarize: (text: string) => Promise<string>; destroy?: () => void }>;
}

const SUMMARIZER_SUPPORTED_LANGS = new Set(['en', 'es', 'ja', 'de', 'fr']);
function pickSummarizerOutputLanguage(locale: LocaleCode): string {
  const short = locale.split('-')[0].toLowerCase();
  return SUMMARIZER_SUPPORTED_LANGS.has(short) ? short : 'en';
}
interface ChromeLanguageModelStatic {
  availability: (opts?: {
    expectedOutputs?: Array<{ type: 'text'; languages: string[] }>;
  }) => Promise<string>;
  create: (opts?: {
    expectedOutputs?: Array<{ type: 'text'; languages: string[] }>;
    systemPrompt?: string;
    initialPrompts?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
    monitor?: (m: ChromeDownloadMonitor) => void;
  }) => Promise<{ prompt: (input: string) => Promise<string>; destroy?: () => void }>;
}

const g = globalThis as unknown as {
  Translator?: ChromeTranslatorStatic;
  LanguageDetector?: ChromeDetectorStatic;
  Summarizer?: ChromeSummarizerStatic;
  LanguageModel?: ChromeLanguageModelStatic;
};

function simpleHash(input: string): string {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timeout')), ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function probeChromeAIStatus(targetLocale: LocaleCode): Promise<AIStatus> {
  const meta = getLocaleMeta(targetLocale);
  const status: AIStatus = {
    hasDetector: typeof g.LanguageDetector !== 'undefined',
    hasTranslator: typeof g.Translator !== 'undefined',
    hasSummarizer: typeof g.Summarizer !== 'undefined',
    hasPromptModel: typeof g.LanguageModel !== 'undefined',
    translatorState: 'unavailable',
    summarizerState: 'unavailable',
    promptState: 'unavailable',
  };

  try {
    if (g.Translator?.availability) {
      status.translatorState = await g.Translator.availability({
        sourceLanguage: 'en',
        targetLanguage: meta.chromeAiCode === 'en' ? 'zh' : meta.chromeAiCode,
      });
    }
  } catch {
    status.translatorState = 'unavailable';
  }

  try {
    if (g.Summarizer?.availability) {
      status.summarizerState = await g.Summarizer.availability({
        outputLanguage: pickSummarizerOutputLanguage(targetLocale),
      });
    }
  } catch {
    status.summarizerState = 'unavailable';
  }

  try {
    if (g.LanguageModel?.availability) {
      const outLang = pickSummarizerOutputLanguage(targetLocale);
      status.promptState = await g.LanguageModel.availability({
        expectedOutputs: [{ type: 'text', languages: [outLang] }],
      });
    }
  } catch {
    status.promptState = 'unavailable';
  }

  return status;
}

let cachedDetector: { detect: (text: string) => Promise<Array<{ detectedLanguage: string; confidence: number }>> } | null = null;

export async function detectLanguageCode(text: string): Promise<string> {
  if (!text.trim()) return 'en';
  try {
    if (g.LanguageDetector?.availability) {
      if (!cachedDetector) {
        const avail = await withTimeout(g.LanguageDetector.availability(), 1500);
        if (avail === 'available' || avail === 'readily') {
          cachedDetector = await withTimeout(g.LanguageDetector.create(), 1500);
        }
      }
      if (cachedDetector) {
        const results = await withTimeout(cachedDetector.detect(text.slice(0, 1200)), 1500);
        if (results?.[0]?.detectedLanguage && results[0].confidence > 0.4) {
          return results[0].detectedLanguage;
        }
      }
    }
  } catch {
    // Fall through to simple script heuristic
  }
  return detectTextLanguageSimple(text);
}

export function isSameLanguage(detected: string, targetLocale: LocaleCode): boolean {
  const d = (detected || 'en').toLowerCase();
  if (targetLocale === 'zh-CN' || targetLocale === 'zh-TW') return d.startsWith('zh');
  if (targetLocale === 'en') return d.startsWith('en');
  if (targetLocale === 'ja') return d.startsWith('ja');
  if (targetLocale === 'ko') return d.startsWith('ko');
  if (targetLocale === 'es') return d.startsWith('es');
  return false;
}

// Active translator instances cached in memory per session
const translatorPool = new Map<string, ChromeTranslatorInstance>();

export async function translateText(
  text: string,
  targetLocale: LocaleCode,
  onProgress?: (pct: number) => void
): Promise<{ translated: string; source: AIEngineSource; skippedSameLang?: boolean }> {
  const clean = (text || '').trim();
  if (!clean) return { translated: '', source: 'local-rules' };

  const cacheKey = `tr_${targetLocale}_${simpleHash(clean)}`;
  const cached = await getCached<{ translated: string; source: AIEngineSource }>(cacheKey);
  if (cached) return cached;

  const detected = await detectLanguageCode(clean);
  if (isSameLanguage(detected, targetLocale)) {
    return { translated: clean, source: 'local-rules', skippedSameLang: true };
  }

  const meta = getLocaleMeta(targetLocale);
  const settings = await loadSettings();

  // Tier 1: Chrome Built-in Translator API (only when already downloaded — avoids stalling on blocked downloads)
  try {
    if (g.Translator?.availability && g.Translator?.create) {
      const srcCode = detected.split('-')[0] || 'en';
      const dstCode = meta.chromeAiCode;
      if (srcCode !== dstCode) {
        const avail = await withTimeout(
          g.Translator.availability({
            sourceLanguage: srcCode,
            targetLanguage: dstCode,
          }),
          2500
        );
        if (avail === 'available' || avail === 'readily') {
          const poolKey = `${srcCode}->${dstCode}`;
          let instance = translatorPool.get(poolKey);
          if (!instance) {
            instance = await withTimeout(
              g.Translator.create({
                sourceLanguage: srcCode,
                targetLanguage: dstCode,
                monitor(m) {
                  m.addEventListener('downloadprogress', (e) => {
                    const pct = Math.round((e.loaded || 0) * 100);
                    onProgress?.(pct);
                  });
                },
              }),
              5000
            );
            translatorPool.set(poolKey, instance);
          }
          const result = await withTimeout(instance.translate(clean.slice(0, 3500)), 5000);
          if (result) {
            const payload = { translated: result, source: 'chrome-translator' as const };
            await setCached(cacheKey, payload, 1000 * 60 * 60 * 24);
            return payload;
          }
        }
      }
    }
  } catch {
    // Gracefully degrade to Tier 2
  }

  // Tier 2: Free Web Translator via Background Service Worker (Zero API Key, Zero Server)
  try {
    if (allowExternalText() && settings.webTranslation && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const resp = (await chrome.runtime.sendMessage({
        type: 'MUGGLE_FREE_TRANSLATE',
        text: clean.slice(0, 3500),
        targetLang: meta.translateApiCode,
      })) as { ok?: boolean; translated?: string };
      if (resp?.ok && resp.translated) {
        const payload = { translated: resp.translated, source: 'free-translate' as const };
        await setCached(cacheKey, payload, 1000 * 60 * 60 * 24);
        return payload;
      }
    }
  } catch {
    // Gracefully degrade to Tier 3
  }

  // Tier 3: Configured BYOK AI Translator fallback (works great in China with SiliconFlow / Zhipu)
  try {
    if (allowExternalText() && settings.byok.enabled && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      const resp = (await withTimeout(
        chrome.runtime.sendMessage({
          type: 'MUGGLE_AI_TRANSLATE',
          text: clean.slice(0, 3500),
          targetLangName: meta.nativeName,
          provider: settings.byok.provider,
        }),
        28000
      )) as { ok?: boolean; translated?: string };
      if (resp?.ok && resp.translated) {
        const payload = { translated: resp.translated, source: 'byok-llm' as const };
        await setCached(cacheKey, payload, 1000 * 60 * 60 * 24);
        return payload;
      }
    }
  } catch {
    // Ignore and return original gracefully
  }

  return { translated: clean, source: 'local-rules' };
}

export async function translateManyTexts(
  items: Array<{ key: string; text: string }>,
  targetLocale: LocaleCode,
  onBatch?: (updates: Record<string, string>) => void,
  isCancelled?: () => boolean
): Promise<Record<string, string>> {
  const results: Record<string, string> = {};
  const normalized = items
    .map((it) => ({
      key: it.key,
      text: (it.text || '').replace(/\s+/g, ' ').trim(),
    }))
    .filter((it) => it.text.length > 0 && !isSameLanguage(detectTextLanguageSimple(it.text), targetLocale));

  if (normalized.length === 0) return results;

  // Step A: Instant parallel per-item cache hits
  const cacheChecks = await Promise.all(
    normalized.map(async (item) => {
      const ck = `tr_${targetLocale}_${simpleHash(item.text)}`;
      const hit = await getCached<{ translated: string; source: AIEngineSource }>(ck);
      return { item, hit };
    })
  );
  if (isCancelled?.()) return results;

  const cachedBatch: Record<string, string> = {};
  const pending: Array<{ key: string; text: string }> = [];
  for (const { item, hit } of cacheChecks) {
    if (hit?.translated && hit.translated !== item.text) {
      results[item.key] = hit.translated;
      cachedBatch[item.key] = hit.translated;
    } else if (!hit) {
      pending.push(item);
    }
  }
  if (Object.keys(cachedBatch).length > 0) {
    onBatch?.(cachedBatch);
  }
  if (pending.length === 0) return results;

  // Step B: Smart engine-aware chunking
  const settings = await loadSettings();
  const fastMode = allowExternalText() && settings.webTranslation;
  const chunkMaxItems = fastMode ? 12 : 10;
  const chunkMaxChars = 1150;
  const concurrency = fastMode ? 2 : 1;

  const chunks: Array<Array<{ key: string; text: string }>> = [];
  let current: Array<{ key: string; text: string }> = [];
  let currentLen = 0;
  for (const item of pending) {
    if (current.length >= chunkMaxItems || (current.length > 0 && currentLen + item.text.length + 1 > chunkMaxChars)) {
      chunks.push(current);
      current = [];
      currentLen = 0;
    }
    current.push(item);
    currentLen += item.text.length + 1;
  }
  if (current.length > 0) chunks.push(current);

  // Step C: Execute chunks with bounded concurrency & fast-fail on repeated unavailability
  let nextIdx = 0;
  let consecutiveUnavailable = 0;
  let stopped = false;

  const runWorker = async () => {
    while (!stopped && !isCancelled?.()) {
      const idx = nextIdx++;
      if (idx >= chunks.length) break;
      const chunk = chunks[idx];
      const joined = chunk.map((c) => c.text).join('\n');
      const res = await translateText(joined, targetLocale);
      if (isCancelled?.()) return;

      if (!res.skippedSameLang && res.source === 'local-rules') {
        consecutiveUnavailable += 1;
        if (consecutiveUnavailable >= 2) stopped = true;
        continue;
      }
      consecutiveUnavailable = 0;

      const batchMap: Record<string, string> = {};
      const lines = res.translated.split('\n').map((l) => l.trim());
      if (lines.length === chunk.length) {
        await Promise.all(
          chunk.map(async (item, i) => {
            const val = lines[i];
            if (val && val !== item.text) {
              results[item.key] = val;
              batchMap[item.key] = val;
              await setCached(
                `tr_${targetLocale}_${simpleHash(item.text)}`,
                { translated: val, source: res.source },
                1000 * 60 * 60 * 24
              );
            }
          })
        );
      } else {
        for (const item of chunk) {
          if (isCancelled?.()) return;
          const single = await translateText(item.text, targetLocale);
          if (single.translated && single.translated !== item.text && single.source !== 'local-rules') {
            results[item.key] = single.translated;
            batchMap[item.key] = single.translated;
          }
        }
      }

      if (Object.keys(batchMap).length > 0 && !isCancelled?.()) {
        onBatch?.(batchMap);
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, chunks.length) }, () => runWorker()));
  return results;
}

export function parseJsonInsight(raw: string, source: AIEngineSource): RepoInsight | null {
  try {
    // Strip DeepSeek-R1 / reasoning <think>...</think> blocks first
    const cleaned = (raw || '')
      .replace(/<think>[\s\S]*?<\/think>/gi, '')
      .trim();
    if (!cleaned) return null;

    // Extract JSON from embedded markdown code fence, direct JSON, or outermost braces
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
    const candidate = fenced || cleaned;

    let obj: Record<string, unknown> | null = null;
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object') obj = parsed as Record<string, unknown>;
    } catch {
      const first = candidate.indexOf('{');
      const last = candidate.lastIndexOf('}');
      if (first >= 0 && last > first) {
        try {
          const parsed = JSON.parse(candidate.slice(first, last + 1));
          if (parsed && typeof parsed === 'object') obj = parsed as Record<string, unknown>;
        } catch {
          obj = null;
        }
      }
    }

    if (obj && obj.oneLiner) {
      const oneLiner = String(obj.oneLiner).trim();
      if (oneLiner) {
        const optStr = (v: unknown) => {
          const s = typeof v === 'string' ? v.trim() : '';
          return s || undefined;
        };

        return {
          oneLiner,
          plainAnalogy: optStr(obj.plainAnalogy),
          whoIsItFor: optStr(obj.whoIsItFor),
          highlights: Array.isArray(obj.highlights)
            ? obj.highlights.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 4)
            : [],
          howToStart: String(obj.howToStart || '').trim(),
          caveats: optStr(obj.caveats),
          source,
        };
      }
    }

    // Graceful fallback: keep readable AI prose instead of discarding it when model didn't output strict JSON
    const plain = cleaned.replace(/^```(?:json|markdown|text)?\s*/i, '').replace(/\s*```$/i, '').trim();
    if (plain.length >= 20 && !plain.startsWith('{') && !/<think>/i.test(plain)) {
      const lines = plain
        .split(/\n+/)
        .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
        .filter(Boolean);
      const oneLiner = lines[0]?.slice(0, 260) || plain.slice(0, 260);
      const highlights = lines.slice(1, 5).filter((l) => l.length >= 6 && l.length <= 180);
      return {
        oneLiner,
        highlights,
        howToStart: '',
        source,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export async function generatePlainInsight(
  snapshot: RepoSnapshot,
  targetLocale: LocaleCode,
  onProgress?: (pct: number) => void
): Promise<RepoInsight> {
  const meta = getLocaleMeta(targetLocale);
  const settings = await loadSettings();
  const model = settings.byok;
  const cloud = allowExternalText() && model.enabled;
  const cacheKey = ['insight3',targetLocale,snapshot.fullName.toLowerCase(),settings.webTranslation,
    cloud ? [model.provider,model.model].join('/') : 'local',simpleHash(snapshot.description + snapshot.readmeText.slice(0,2200))].join('_');
  const cached = await getCached<RepoInsight>(cacheKey);
  if (cached) return cached;

  const contextSnippet = [
    `Project: ${snapshot.fullName}`,
    `Description: ${snapshot.description || 'N/A'}`,
    `Topics: ${snapshot.topics.join(', ') || 'N/A'}`,
    `Has Releases: ${snapshot.hasReleasesLink ? 'Yes' : 'No'}`,
    `Website: ${snapshot.homepage || 'N/A'}`,
    `README Excerpt:\n${snapshot.readmeText.slice(0, 2200)}`,
  ].join('\n');

  const structuredPrompt = `Explain this GitHub project to someone with ZERO coding knowledge in just a few crisp lines.
Write strictly in ${meta.nativeName} (${meta.code}). NEVER leave untranslated English sentences when writing in ${meta.nativeName}. Avoid developer jargon!
Return ONLY valid JSON with:
{
  "oneLiner": "1 very short sentence (<= 40 chars) saying what this actually is",
  "plainAnalogy": "1 vivid everyday analogy (<= 30 chars), e.g. '像免费离线的…'",
  "whoIsItFor": "1 short sentence (<= 30 chars) saying who needs this",
  "highlights": ["Short benefit 1 (<= 22 chars)", "Short benefit 2 (<= 22 chars)", "Short benefit 3 (<= 22 chars)"],
  "howToStart": "1 practical first step (<= 35 chars)",
  "caveats": "1 honest short caveat (<= 35 chars, or empty string if none)"
}

${contextSnippet}`;

  let cloudError: string | undefined;

  if (model.enabled && !allowExternalText()) {
    cloudError = 'Could not verify public repository status';
  }

  // Tier 3 (If user explicitly enabled their own free cloud LLM key, prefer it for highest quality)
  if (cloud) {
    try {
      const resp = (await withTimeout(
        chrome.runtime.sendMessage({
          type: 'MUGGLE_SUMMARY_DETAIL',
          prompt: structuredPrompt,
          provider: model.provider,
        }),
        35000
      )) as { ok?: boolean; content?: string; error?: string } | null;

      if (resp?.ok && resp.content) {
        const parsed = parseJsonInsight(resp.content, 'byok-llm');
        if (parsed) {
          await setCached(cacheKey, parsed, 1000 * 60 * 60 * 24);
          return parsed;
        }
        cloudError = 'Invalid AI response format';
      } else {
        cloudError = resp?.error || 'AI request failed';
      }
    } catch {
      cloudError = 'Request timeout';
    }
  }

  // Tier 1A: Chrome Built-in LanguageModel (only when already downloaded — avoids hanging on download)
  try {
    if (g.LanguageModel?.availability && g.LanguageModel?.create) {
      const outLang = pickSummarizerOutputLanguage(targetLocale);
      const expectedOutputs = [{ type: 'text' as const, languages: [outLang] }];
      const avail = await withTimeout(g.LanguageModel.availability({ expectedOutputs }), 2500);
      if (avail === 'available' || avail === 'readily') {
        const session = await withTimeout(
          g.LanguageModel.create({
            expectedOutputs,
            systemPrompt: 'You explain software projects to non-technical beginners in plain everyday language. Respond in JSON only.',
            monitor(m) {
              m.addEventListener('downloadprogress', (e) => onProgress?.(Math.round((e.loaded || 0) * 100)));
            },
          }),
          15000
        );
        const promptForModel =
          outLang === 'en' && targetLocale !== 'en'
            ? structuredPrompt.replace(
                `Write strictly in ${meta.nativeName} (${meta.code}).`,
                'Write strictly in English (en).'
              )
            : structuredPrompt;
        const raw = await withTimeout(session.prompt(promptForModel), 15000);
        session.destroy?.();
        const parsed = parseJsonInsight(raw, 'chrome-nano');
        if (parsed) {
          let finalInsight = parsed;
          if (outLang === 'en' && targetLocale !== 'en') {
            const [ol, hs, hl, pa, wf, cv] = await Promise.all([
              translateText(parsed.oneLiner, targetLocale),
              parsed.howToStart ? translateText(parsed.howToStart, targetLocale) : Promise.resolve({ translated: '' }),
              parsed.highlights.length > 0
                ? translateText(parsed.highlights.join('\n'), targetLocale)
                : Promise.resolve({ translated: '' }),
              parsed.plainAnalogy ? translateText(parsed.plainAnalogy, targetLocale) : Promise.resolve({ translated: '' }),
              parsed.whoIsItFor ? translateText(parsed.whoIsItFor, targetLocale) : Promise.resolve({ translated: '' }),
              parsed.caveats ? translateText(parsed.caveats, targetLocale) : Promise.resolve({ translated: '' }),
            ]);
            finalInsight = {
              ...parsed,
              oneLiner: ol.translated || parsed.oneLiner,
              plainAnalogy: pa.translated || parsed.plainAnalogy,
              whoIsItFor: wf.translated || parsed.whoIsItFor,
              howToStart: hs.translated || parsed.howToStart,
              caveats: cv.translated || parsed.caveats,
              highlights: hl.translated
                ? hl.translated.split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 4)
                : parsed.highlights,
            };
          }
          await setCached(cacheKey, finalInsight, 1000 * 60 * 60 * 24);
          return finalInsight;
        }
      }
    }
  } catch {
    // Fall through to Summarizer API
  }

  // Tier 1B: Chrome Built-in Summarizer API (only when already downloaded — avoids hanging on download)
  try {
    if (g.Summarizer?.availability && g.Summarizer?.create && snapshot.readmeText.length > 150) {
      const outputLanguage = pickSummarizerOutputLanguage(targetLocale);
      const avail = await withTimeout(g.Summarizer.availability({ outputLanguage }), 2500);
      if (avail === 'available' || avail === 'readily') {
        const summarizer = await withTimeout(
          g.Summarizer.create({
            type: 'key-points',
            format: 'plain-text',
            length: 'short',
            outputLanguage,
            sharedContext: 'Explain this software project simply for non-programmers.',
            monitor(m) {
              m.addEventListener('downloadprogress', (e) => onProgress?.(Math.round((e.loaded || 0) * 100)));
            },
          }),
          15000
        );
        const bulletText = await withTimeout(summarizer.summarize(snapshot.readmeText.slice(0, 3500)), 15000);
        summarizer.destroy?.();
        const translatedBullets = await translateText(bulletText, targetLocale, onProgress);
        const translatedDesc = await translateText(
          snapshot.description || snapshot.readmeSections[0]?.text.slice(0, 220) || snapshot.repo,
          targetLocale
        );
        const lines = translatedBullets.translated
          .split(/\n+/)
          .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
          .filter((l) => l.length > 6)
          .slice(0, 4);

        const insight: RepoInsight = {
          oneLiner: translatedDesc.translated || snapshot.description,
          highlights: lines,
          howToStart: '',
          source: 'chrome-summarizer',
        };
        await setCached(cacheKey, insight, 1000 * 60 * 60 * 12);
        return insight;
      }
    }
  } catch {
    // Fall through to Tier 2 Heuristic + Free Translation
  }

  // Tier 2: Fast Local Heuristic Extraction + Free Translation (Works on 100% of browsers!)
  const rawOneLiner =
    snapshot.description ||
    snapshot.readmeSections[0]?.text.split(/(?<=[.!?。！？])\s+/)[0]?.slice(0, 200) ||
    snapshot.repo;

  const { highlights: rawHighlights, howToStart: rawHowTo } = extractQuickSummarySnippets(
    snapshot.readmeSections
  );

  const oneLinerRes = await translateText(rawOneLiner, targetLocale, onProgress);
  const localFallbackOneLiner =
    oneLinerRes.source === 'local-rules' && !oneLinerRes.skippedSameLang
      ? extractLocalizedOneLiner(snapshot.readmeSections, targetLocale)
      : '';
  const translatedHighlights: string[] = [];
  if (rawHighlights.length > 0) {
    const joined = await translateText(rawHighlights.join('\n'), targetLocale);
    translatedHighlights.push(
      ...joined.translated
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 3)
    );
  }
  const howToRes = rawHowTo ? await translateText(rawHowTo, targetLocale) : { translated: '', source: 'local-rules' as const };

  const insight: RepoInsight = {
    oneLiner: localFallbackOneLiner || oneLinerRes.translated || rawOneLiner,
    highlights: translatedHighlights,
    howToStart: howToRes.translated,
    ...(cloudError ? { aiError: cloudError } : {}),
    source: oneLinerRes.source,
  };
  if (!cloudError) {
    await setCached(cacheKey, insight, 1000 * 60 * 60 * 6);
  }
  return insight;
}

export async function translateQueryToEnglish(rawQuery: string): Promise<string> {
  const clean = rawQuery.trim();
  if (!clean) return '';
  // Skip if already predominantly ASCII English
  const nonAscii = (clean.match(/[^\x00-\x7F]/g) || []).length;
  if (nonAscii < 2) return clean;
  const res = await translateText(clean, 'en');
  return res.translated || clean;
}

function stripJsonFences(raw: string): Record<string, unknown> | null {
  const cleaned = (raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const candidates: string[] = [];
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) candidates.push(fenceMatch[1].trim());
  candidates.push(cleaned);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Fallback: slice outermost braces
    }
    const first = candidate.indexOf('{');
    const last = candidate.lastIndexOf('}');
    if (first >= 0 && last > first) {
      try {
        const parsed = JSON.parse(candidate.slice(first, last + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        // continue
      }
    }
  }
  return null;
}

export function sanitizeAiGitHubQuery(raw: string): string {
  let q = String(raw || '').trim();
  if (!q) return '';
  // Strip outer matching quotes
  if ((q.startsWith('"') && q.endsWith('"')) || (q.startsWith("'") && q.endsWith("'"))) {
    q = q.slice(1, -1).trim();
  }
  // GitHub Repository Search API rejects parentheses () and OR topic:
  q = q.replace(/\bOR\s+topic:[^\s)]+/gi, ' ');
  q = q.replace(/[()]/g, ' ');
  q = q.replace(/\s+/g, ' ').trim();
  return q.slice(0, 120);
}

export function parseAiSearchPlan(raw: string): {
  queries: string[];
  knownRepos: string[];
  intentSummary: string;
} | null {
  const obj = stripJsonFences(raw);
  if (!obj) return null;

  const queries: string[] = [];
  if (Array.isArray(obj.queries)) {
    const seen = new Set<string>();
    for (const item of obj.queries) {
      const clean = sanitizeAiGitHubQuery(String(item || ''));
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      queries.push(clean);
      if (queries.length >= 3) break;
    }
  }

  const knownRepos: string[] = [];
  if (Array.isArray(obj.knownRepos)) {
    const seen = new Set<string>();
    for (const item of obj.knownRepos) {
      const clean = String(item || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
      if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean)) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      knownRepos.push(clean);
      if (knownRepos.length >= 6) break;
    }
  }

  const intentSummary = typeof obj.intentSummary === 'string' ? obj.intentSummary.trim().slice(0, 100) : '';
  if (queries.length === 0 && knownRepos.length === 0) return null;
  return { queries, knownRepos, intentSummary };
}

export function parseAiSearchRecommendation(
  raw: string,
  candidates: SearchResultCard[]
): {
  answer: string;
  picks: AiSearchPick[];
  followUps: string[];
} | null {
  const obj = stripJsonFences(raw);
  if (!obj) return null;

  const candidateMap = new Map<string, SearchResultCard>();
  for (const card of candidates) {
    candidateMap.set(card.fullName.toLowerCase(), card);
  }

  const picks: AiSearchPick[] = [];
  const seen = new Set<string>();
  if (Array.isArray(obj.picks)) {
    for (const entry of obj.picks) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const rawName = String(rec.fullName || '').trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/+$/, '');
      const key = rawName.toLowerCase();
      const realCard = candidateMap.get(key);
      if (!realCard || seen.has(key)) continue;
      seen.add(key);
      const badge = String(rec.badge || '').trim().slice(0, 24);
      const reason = String(rec.reason || '').trim().slice(0, 160);
      const bestFor = typeof rec.bestFor === 'string' ? rec.bestFor.trim().slice(0, 60) : '';
      picks.push({
        fullName: realCard.fullName,
        badge: badge || 'Recommended',
        reason: reason || realCard.description,
        ...(bestFor ? { bestFor } : {}),
        card: realCard,
      });
      if (picks.length >= 8) break;
    }
  }

  const answer = typeof obj.answer === 'string' ? obj.answer.trim().slice(0, 420) : '';
  const followUps: string[] = [];
  if (Array.isArray(obj.followUps)) {
    for (const f of obj.followUps) {
      const s = String(f || '').trim().slice(0, 60);
      if (s && !followUps.includes(s)) followUps.push(s);
      if (followUps.length >= 3) break;
    }
  }

  if (!answer && picks.length === 0) return null;
  return { answer, picks, followUps };
}

export async function runAiLiveGitHubSearch(
  question: string,
  locale: LocaleCode,
  options?: {
    preferReady?: boolean;
    bypassCache?: boolean;
    onStage?: (stage: 'planning' | 'searching' | 'ranking', detail?: string) => void;
  }
): Promise<AiSearchResult> {
  const cleanQ = question.trim();
  const settings = await loadSettings();
  const model = settings.byok;
  const meta = getLocaleMeta(locale);
  const providerMeta = getAIProviderMeta(model.provider);
  const aiConfigured = model.enabled && (model.provider === 'ollama' || !!model.apiKey.trim());

  const emptyFallback: AiSearchResult = {
    question: cleanQ,
    answer: '',
    picks: [],
    moreCandidates: [],
    followUps: [],
    executedQueries: [],
    verifiedCount: 0,
    providerLabel: providerMeta.name[locale] || providerMeta.name.en,
    modelName: model.model || providerMeta.defaultModel,
    fallbackMode: true,
  };

  if (!cleanQ || !aiConfigured || !allowExternalText() || typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
    return emptyFallback;
  }

  const cacheKey = [
    'aisearch2',
    locale,
    model.provider,
    model.model || providerMeta.defaultModel,
    options?.preferReady === false ? 'all' : 'ready',
    simpleHash(cleanQ.toLowerCase()),
  ].join('_');

  if (!options?.bypassCache) {
    const cached = await getCached<AiSearchResult>(cacheKey);
    if (cached && cached.picks.length > 0) return cached;
  }

  const callChat = async (systemPrompt: string, userPrompt: string, enableWebSearch = false) => {
    try {
      return (await withTimeout(
        chrome.runtime.sendMessage({
          type: 'MUGGLE_AI_CHAT',
          provider: model.provider,
          systemPrompt,
          userPrompt,
          enableWebSearch,
        }),
        32000
      )) as {
        ok?: boolean;
        content?: string;
        webGrounded?: boolean;
        sources?: Array<{ title: string; url: string }>;
        error?: string;
      } | null;
    } catch {
      return { ok: false, error: 'Request timeout' };
    }
  };

  // Stage 1: Plan valid live GitHub queries + famous repo candidates (with native Google Search Grounding for Gemini!)
  options?.onStage?.('planning');
  const preferReady = options?.preferReady !== false;
  const planSys =
    'You are a GitHub search query planner. Return ONLY valid JSON with keys: ' +
    'intentSummary (short phrase), ' +
    'queries (array of 2-3 clean English GitHub repository search queries), ' +
    'knownRepos (array of up to 6 famous real owner/repo names matching the user need). ' +
    'CRITICAL GitHub Search rules: NEVER use parentheses () and NEVER use "OR topic:". ' +
    'Use precise end-user qualifiers (e.g. "topic:web-browser stars:>1000" or "\\"web browser\\" desktop stars:>1000"), ' +
    'and avoid loose bare keywords like "browser" that match HTML5 game engines (pixijs/phaser/BrowserQuest) or scraping SDKs. ' +
    (preferReady
      ? 'Prefer real end-user applications/tools, NOT developer SDKs, game engines, SEO book lists, or automation libraries.'
      : 'Include both apps and popular frameworks if relevant.');

  const planResp = await callChat(planSys, `User question: ${cleanQ}`, true);
  const webGrounded = Boolean(planResp?.webGrounded);
  const webSources = Array.isArray(planResp?.sources) ? planResp.sources : undefined;
  const plan = planResp?.ok && planResp.content ? parseAiSearchPlan(planResp.content) : null;

  let plannedQueries = plan?.queries.slice(0, 2) || [];
  const knownRepos = plan?.knownRepos.slice(0, webGrounded ? 6 : 4) || [];

  if (plannedQueries.length === 0) {
    const ruleQ = buildQuickRuleSearchQuery(cleanQ, preferReady);
    const engQ = await translateQueryToEnglish(ruleQ);
    const fallbackQ = sanitizeAiGitHubQuery(engQ || ruleQ);
    if (fallbackQ) plannedQueries = [fallbackQ];
  }

  // Stage 2: Execute live GitHub searches + verify knownRepos in parallel
  options?.onStage?.('searching');
  let anyRateLimited = false;
  const executedQueries: string[] = [...plannedQueries];

  const [searchBatches, verifiedKnown] = await Promise.all([
    Promise.all(plannedQueries.map((q) => searchGitHubRepos(q, 1))),
    knownRepos.length > 0
      ? fetchReposByFullNames(knownRepos, webGrounded ? 6 : 4)
      : Promise.resolve({ items: [], rateLimited: false }),
  ]);

  const knownSet = new Set(knownRepos.map((r) => r.toLowerCase()));
  const byFullName = new Map<string, SearchResultCard>();

  for (const batch of searchBatches) {
    if (batch.rateLimited) anyRateLimited = true;
    for (const item of batch.items) {
      if (isSpamOrDeprecatedRepo(item)) continue;
      const k = item.fullName.toLowerCase();
      if (!byFullName.has(k)) byFullName.set(k, item);
    }
  }
  if (verifiedKnown.rateLimited) anyRateLimited = true;
  for (const item of verifiedKnown.items) {
    if (isSpamOrDeprecatedRepo(item)) continue;
    const k = item.fullName.toLowerCase();
    if (!byFullName.has(k)) byFullName.set(k, item);
  }

  // Broaden once if results are too sparse and GitHub didn't rate-limit us
  if (byFullName.size < 4 && !anyRateLimited) {
    const ruleQ = buildQuickRuleSearchQuery(cleanQ, false);
    const engQ = await translateQueryToEnglish(ruleQ);
    const broadQ = sanitizeAiGitHubQuery(engQ || ruleQ).replace(/\s*stars:>\d+/g, '').trim();
    if (broadQ && !executedQueries.some((q) => q.toLowerCase() === broadQ.toLowerCase())) {
      executedQueries.push(broadQ);
      const extra = await searchGitHubRepos(broadQ, 1);
      if (extra.rateLimited) anyRateLimited = true;
      for (const item of extra.items) {
        const k = item.fullName.toLowerCase();
        if (!byFullName.has(k)) byFullName.set(k, item);
      }
    }
  }

  const allLive = Array.from(byFullName.values()).sort((a, b) => {
    const aKnown = knownSet.has(a.fullName.toLowerCase()) ? 1 : 0;
    const bKnown = knownSet.has(b.fullName.toLowerCase()) ? 1 : 0;
    if (aKnown !== bKnown) return bKnown - aKnown;
    return b.stars - a.stars;
  });

  const candidates = allLive.slice(0, 20);
  if (candidates.length === 0) {
    return {
      ...emptyFallback,
      fallbackMode: false,
      executedQueries,
      rateLimited: anyRateLimited,
      error: anyRateLimited ? undefined : planResp?.ok ? undefined : planResp?.error,
    };
  }

  // Stage 3: Grounded AI selection, comparison, and plain-language recommendation
  options?.onStage?.('ranking', String(candidates.length));
  const candidateLines = candidates.slice(0, 18).map((c, idx) => {
    const desc = (c.description || '').replace(/\s+/g, ' ').slice(0, 140);
    const topics = c.topics.slice(0, 5).join(', ');
    const updated = c.updatedAt ? c.updatedAt.slice(0, 10) : '';
    return `${idx + 1}. ${c.fullName} | ★${c.stars} | updated:${updated} | topics:${topics || '-'} | ${desc}`;
  });

  const rankSys =
    `You help non-technical users pick real open-source GitHub projects. Write strictly in ${meta.nativeName} (${meta.code}). ` +
    'Return ONLY valid JSON with keys: ' +
    'answer (2-3 short everyday sentences summarizing the best options), ' +
    'picks (array of 4-6 best matching projects, each with: fullName (EXACT match from the provided live list ONLY), badge (2-6 word tag like "Privacy Pick" / "隐私首选"), reason (1-2 plain sentences explaining why it fits), bestFor (short phrase saying who should pick it)), ' +
    'followUps (array of 3 short natural follow-up questions in the same language). ' +
    'CRITICAL: NEVER invent or mention any repository name outside the provided numbered list. Filter out pure developer libraries/SDKs/automation tools unless explicitly requested.';

  const rankUser = [
    `User question: ${cleanQ}`,
    `Live verified GitHub repositories (${candidateLines.length}):`,
    ...candidateLines,
  ].join('\n');

  const rankResp = await callChat(rankSys, rankUser);
  const parsed = rankResp?.ok && rankResp.content ? parseAiSearchRecommendation(rankResp.content, candidates) : null;

  if (!parsed || parsed.picks.length === 0) {
    return {
      question: cleanQ,
      answer: '',
      picks: [],
      moreCandidates: candidates,
      followUps: [],
      executedQueries,
      verifiedCount: candidates.length,
      providerLabel: providerMeta.name[locale] || providerMeta.name.en,
      modelName: model.model || providerMeta.defaultModel,
      rateLimited: anyRateLimited,
      fallbackMode: false,
      webGrounded,
      ...(webSources?.length ? { webSources } : {}),
      error: rankResp?.error || 'AI format error',
    };
  }

  const pickedNames = new Set(parsed.picks.map((p) => p.fullName.toLowerCase()));
  const moreCandidates = candidates.filter((c) => !pickedNames.has(c.fullName.toLowerCase()));

  const finalResult: AiSearchResult = {
    question: cleanQ,
    answer: parsed.answer,
    picks: parsed.picks,
    moreCandidates,
    followUps: parsed.followUps,
    executedQueries,
    verifiedCount: candidates.length,
    providerLabel: providerMeta.name[locale] || providerMeta.name.en,
    modelName: model.model || providerMeta.defaultModel,
    rateLimited: anyRateLimited,
    fallbackMode: false,
    webGrounded,
    ...(webSources?.length ? { webSources } : {}),
  };

  await setCached(cacheKey, finalResult, 1000 * 60 * 60 * 2);
  return finalResult;
}
