import type { LocaleCode } from '../types';
import { en } from './locales/en';
import { zhCN } from './locales/zh-CN';
import { zhTW } from './locales/zh-TW';
import { ja } from './locales/ja';
import { ko } from './locales/ko';
import { es } from './locales/es';

export type TranslationDict = typeof en;

export interface LocaleMeta {
  code: LocaleCode;
  nativeName: string;
  shortLabel: string;
  translateApiCode: string; // BCP-47 / Google Translate target code
  chromeAiCode: string;     // Chrome Translator API target code
}

export const LOCALE_LIST: LocaleMeta[] = [
  { code: 'zh-CN', nativeName: '简体中文', shortLabel: '简中', translateApiCode: 'zh-CN', chromeAiCode: 'zh' },
  { code: 'zh-TW', nativeName: '繁體中文', shortLabel: '繁中', translateApiCode: 'zh-TW', chromeAiCode: 'zh-Hant' },
  { code: 'en', nativeName: 'English', shortLabel: 'EN', translateApiCode: 'en', chromeAiCode: 'en' },
  { code: 'ja', nativeName: '日本語', shortLabel: '日本語', translateApiCode: 'ja', chromeAiCode: 'ja' },
  { code: 'ko', nativeName: '한국어', shortLabel: '한국어', translateApiCode: 'ko', chromeAiCode: 'ko' },
  { code: 'es', nativeName: 'Español', shortLabel: 'ES', translateApiCode: 'es', chromeAiCode: 'es' },
];

const DICTIONARIES: Record<LocaleCode, TranslationDict> = {
  en,
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  ja,
  ko,
  es,
};

export function detectBrowserLocale(): LocaleCode {
  const raw = (typeof navigator !== 'undefined' ? navigator.language : 'en').toLowerCase();
  if (raw.startsWith('zh-tw') || raw.startsWith('zh-hk') || raw.startsWith('zh-hant')) return 'zh-TW';
  if (raw.startsWith('zh')) return 'zh-CN';
  if (raw.startsWith('ja')) return 'ja';
  if (raw.startsWith('ko')) return 'ko';
  if (raw.startsWith('es')) return 'es';
  return 'en';
}

export function getLocaleMeta(code: LocaleCode): LocaleMeta {
  return LOCALE_LIST.find((l) => l.code === code) || LOCALE_LIST[0];
}

export function getDict(code: LocaleCode): TranslationDict {
  return DICTIONARIES[code] || en;
}

export function formatMsg(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) =>
    vars[key] !== undefined ? String(vars[key]) : `{${key}}`
  );
}

export function formatCompactNumber(num: number, locale: LocaleCode): string {
  if (!Number.isFinite(num)) return '0';
  if (locale === 'zh-CN' || locale === 'zh-TW') {
    if (num >= 10000) return `${(num / 10000).toFixed(1).replace(/\.0$/, '')}万`;
    if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(num);
  }
  if (locale === 'ja') {
    if (num >= 10000) return `${(num / 10000).toFixed(1).replace(/\.0$/, '')}万`;
    if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(num);
  }
  if (locale === 'ko') {
    if (num >= 10000) return `${(num / 10000).toFixed(1).replace(/\.0$/, '')}만`;
    if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
    return String(num);
  }
  if (num >= 1000000) return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(num);
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(value >= 100 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}
