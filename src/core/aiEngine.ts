import type { AIEngineSource, AIStatus, BYOKConfig, LocaleCode, RepoInsight, RepoSnapshot } from '../types';
import { allowExternalText } from './services';
import { getLocaleMeta } from '../i18n';
import { getCached, loadSettings, setCached } from './storage';
import { detectTextLanguageSimple } from './parser';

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

export async function detectLanguageCode(text: string): Promise<string> {
  if (!text.trim()) return 'en';
  try {
    if (g.LanguageDetector?.availability) {
      const avail = await g.LanguageDetector.availability();
      if (avail === 'available' || avail === 'readily') {
        const detector = await g.LanguageDetector.create();
        const results = await detector.detect(text.slice(0, 1200));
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

  const detected = await detectLanguageCode(clean);
  if (isSameLanguage(detected, targetLocale)) {
    return { translated: clean, source: 'local-rules', skippedSameLang: true };
  }

  const cacheKey = `tr_${targetLocale}_${simpleHash(clean)}`;
  const cached = await getCached<{ translated: string; source: AIEngineSource }>(cacheKey);
  if (cached) return cached;

  const meta = getLocaleMeta(targetLocale);

  // Tier 1: Chrome Built-in Translator API (100% Free, On-Device, Private)
  try {
    if (g.Translator?.availability && g.Translator?.create) {
      const srcCode = detected.split('-')[0] || 'en';
      const dstCode = meta.chromeAiCode;
      if (srcCode !== dstCode) {
        const avail = await g.Translator.availability({
          sourceLanguage: srcCode,
          targetLanguage: dstCode,
        });
        if (avail === 'available' || avail === 'downloadable' || avail === 'downloading' || avail === 'readily') {
          const poolKey = `${srcCode}->${dstCode}`;
          let instance = translatorPool.get(poolKey);
          if (!instance) {
            instance = await g.Translator.create({
              sourceLanguage: srcCode,
              targetLanguage: dstCode,
              monitor(m) {
                m.addEventListener('downloadprogress', (e) => {
                  const pct = Math.round((e.loaded || 0) * 100);
                  onProgress?.(pct);
                });
              },
            });
            translatorPool.set(poolKey, instance);
          }
          const result = await instance.translate(clean.slice(0, 3500));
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
    if (allowExternalText() && (await loadSettings()).webTranslation && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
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
    // Ignore and return original gracefully
  }

  return { translated: clean, source: 'local-rules' };
}

function parseJsonInsight(raw: string, source: AIEngineSource): RepoInsight | null {
  try {
    const match = raw.match(/\{[\s\S]*\}/);
    if (!match) return null;
    const obj = JSON.parse(match[0]);
    if (!obj.oneLiner) return null;
    return {
      oneLiner: String(obj.oneLiner).trim(),
      highlights: Array.isArray(obj.highlights)
        ? obj.highlights.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 4)
        : [],
      howToStart: String(obj.howToStart || '').trim(),
      source,
    };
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
  const cacheKey = ['insight2',targetLocale,snapshot.fullName.toLowerCase(),settings.webTranslation,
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

  const structuredPrompt = `Explain this GitHub project to someone who has ZERO coding knowledge.
Write strictly in ${meta.nativeName} (${meta.code}). Avoid developer jargon!
Return ONLY JSON with:
{
  "oneLiner": "One friendly sentence saying what this does for a normal person",
  "highlights": ["Short benefit 1", "Short benefit 2", "Short benefit 3"],
  "howToStart": "One practical sentence on how a beginner can try or install it"
}

${contextSnippet}`;

  // Tier 3 (If user explicitly enabled their own free cloud LLM key, prefer it for highest quality)
  if (cloud) {
    const raw = await chrome.runtime.sendMessage({ type: 'MUGGLE_SUMMARY', prompt: structuredPrompt, provider: model.provider }).catch(() => null);
    if (raw) {
      const parsed = parseJsonInsight(raw, 'byok-llm');
      if (parsed) {
        await setCached(cacheKey, parsed, 1000 * 60 * 60 * 24);
        return parsed;
      }
    }
  }

  // Tier 1A: Chrome Built-in LanguageModel (Gemini Nano — 100% Free, Local)
  try {
    if (g.LanguageModel?.availability && g.LanguageModel?.create) {
      const outLang = pickSummarizerOutputLanguage(targetLocale);
      const expectedOutputs = [{ type: 'text' as const, languages: [outLang] }];
      const avail = await g.LanguageModel.availability({ expectedOutputs });
      if (avail === 'available' || avail === 'downloadable' || avail === 'downloading' || avail === 'readily') {
        const session = await g.LanguageModel.create({
          expectedOutputs,
          systemPrompt: 'You explain software projects to non-technical beginners in plain everyday language. Respond in JSON only.',
          monitor(m) {
            m.addEventListener('downloadprogress', (e) => onProgress?.(Math.round((e.loaded || 0) * 100)));
          },
        });
        const promptForModel =
          outLang === 'en' && targetLocale !== 'en'
            ? structuredPrompt.replace(
                `Write strictly in ${meta.nativeName} (${meta.code}).`,
                'Write strictly in English (en).'
              )
            : structuredPrompt;
        const raw = await session.prompt(promptForModel);
        session.destroy?.();
        const parsed = parseJsonInsight(raw, 'chrome-nano');
        if (parsed) {
          let finalInsight = parsed;
          if (outLang === 'en' && targetLocale !== 'en') {
            const [ol, hs, hl] = await Promise.all([
              translateText(parsed.oneLiner, targetLocale),
              parsed.howToStart ? translateText(parsed.howToStart, targetLocale) : Promise.resolve({ translated: '' }),
              parsed.highlights.length > 0
                ? translateText(parsed.highlights.join('\n'), targetLocale)
                : Promise.resolve({ translated: '' }),
            ]);
            finalInsight = {
              ...parsed,
              oneLiner: ol.translated || parsed.oneLiner,
              howToStart: hs.translated || parsed.howToStart,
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

  // Tier 1B: Chrome Built-in Summarizer API + Translator
  try {
    if (g.Summarizer?.availability && g.Summarizer?.create && snapshot.readmeText.length > 150) {
      const outputLanguage = pickSummarizerOutputLanguage(targetLocale);
      const avail = await g.Summarizer.availability({ outputLanguage });
      if (avail === 'available' || avail === 'downloadable' || avail === 'downloading' || avail === 'readily') {
        const summarizer = await g.Summarizer.create({
          type: 'key-points',
          format: 'plain-text',
          length: 'short',
          outputLanguage,
          sharedContext: 'Explain this software project simply for non-programmers.',
          monitor(m) {
            m.addEventListener('downloadprogress', (e) => onProgress?.(Math.round((e.loaded || 0) * 100)));
          },
        });
        const bulletText = await summarizer.summarize(snapshot.readmeText.slice(0, 3500));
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

  const featureSection = snapshot.readmeSections.find((s) => s.category === 'features') || snapshot.readmeSections[0];
  const rawHighlights = (featureSection?.text || '')
    .split(/[\n•]|(?<=[.!?。！？])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 16 && s.length <= 160)
    .slice(0, 3);

  const installSection = snapshot.readmeSections.find((s) => s.category === 'install' || s.category === 'usage');
  const rawHowTo = installSection?.text.slice(0, 220) || '';

  const oneLinerRes = await translateText(rawOneLiner, targetLocale, onProgress);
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
    oneLiner: oneLinerRes.translated || rawOneLiner,
    highlights: translatedHighlights,
    howToStart: howToRes.translated,
    source: oneLinerRes.source,
  };
  await setCached(cacheKey, insight, 1000 * 60 * 60 * 6);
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
