import React, { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, Languages, MessageSquare, Sparkles, ThumbsUp } from 'lucide-react';
import type { IssueItem, LocaleCode } from '../../types';
import { formatMsg, getDict } from '../../i18n';
import { fetchTopIssuesQA } from '../../core/githubApi';
import { isSameLanguage, translateText } from '../../core/aiEngine';
import { detectTextLanguageSimple } from '../../core/parser';

interface CommunityQAProps {
  owner: string;
  repo: string;
  locale: LocaleCode;
  bilingualMode: boolean;
}

export const CommunityQA: React.FC<CommunityQAProps> = ({
  owner,
  repo,
  locale,
  bilingualMode,
}) => {
  const t = getDict(locale);
  const [issues, setIssues] = useState<IssueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [rateLimited, setRateLimited] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translatedDone, setTranslatedDone] = useState(false);
  const [showOriginal, setShowOriginal] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setTranslatedDone(false);
    setShowOriginal(false);
    setTranslating(false);
    fetchTopIssuesQA(owner, repo).then(async (res) => {
      if (!active) return;
      setIssues(res.issues);
      setRateLimited(res.rateLimited);
      setLoading(false);

      // Auto-translate fetched Issue titles and bodies when they are not already in user's locale
      if (res.issues.length > 0) {
        const sample = res.issues.map((it) => it.title).join(' ');
        const detected = detectTextLanguageSimple(sample);
        if (!isSameLanguage(detected, locale)) {
          setTranslating(true);
          try {
            const updated = await Promise.all(
              res.issues.map(async (item) => {
                const titleRes = await translateText(item.title, locale);
                const bodyRes = item.bodyPreview
                  ? await translateText(item.bodyPreview, locale)
                  : { translated: '' };
                return {
                  ...item,
                  translatedTitle: titleRes.translated || item.translatedTitle,
                  translatedBody: bodyRes.translated || item.translatedBody,
                };
              })
            );
            if (!active) return;
            setIssues(updated);
            setTranslatedDone(
              updated.some(
                (i) =>
                  (!!i.translatedTitle && i.title !== i.translatedTitle) ||
                  (!!i.translatedBody && i.translatedBody !== i.bodyPreview)
              )
            );
          } finally {
            if (active) setTranslating(false);
          }
        }
      }
    });
    return () => {
      active = false;
    };
  }, [owner, repo, locale]);

  const handleTranslateAll = async () => {
    if (translating || issues.length === 0) return;
    setTranslating(true);
    setShowOriginal(false);
    try {
      const updated = await Promise.all(
        issues.map(async (item) => {
          const titleRes = await translateText(item.title, locale);
          const bodyRes = item.bodyPreview
            ? await translateText(item.bodyPreview, locale)
            : { translated: '' };
          return {
            ...item,
            translatedTitle: titleRes.translated,
            translatedBody: bodyRes.translated,
          };
        })
      );
      setIssues(updated);
      setTranslatedDone(updated.some(i => i.title !== i.translatedTitle || !!(i.translatedBody && i.translatedBody !== i.bodyPreview)));
    } finally {
      setTranslating(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/50 rounded-xl p-4">
        <p className="text-sm text-indigo-950 dark:text-indigo-200 flex-1 min-w-[220px]">
          {t.qaIntro}
        </p>
        <div className="flex items-center gap-2 shrink-0">
          {issues.length > 0 && (
            translatedDone && !translating ? (
              <button
                type="button"
                onClick={() => setShowOriginal((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer shadow-sm transition-colors"
              >
                <Languages className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span>{showOriginal ? t.showTranslatedBtn : t.showOriginalBtn}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleTranslateAll}
                disabled={translating}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer border-0 shadow-sm transition-colors"
              >
                <Languages className="w-3.5 h-3.5" />
                <span>{translating ? t.translating : t.qaTranslateAll}</span>
              </button>
            )
          )}
          <a
            href={`https://github.com/${owner}/${repo}/issues/new/choose`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-indigo-400 text-slate-700 dark:text-slate-200 text-xs font-semibold no-underline transition-colors"
          >
            <span>{t.qaAskNew}</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {loading ? (
        <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
          <div className="w-7 h-7 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin" />
          <span>{t.qaLoading}</span>
        </div>
      ) : rateLimited ? (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 p-4 text-sm text-rose-700 dark:text-rose-300">
          {t.rateLimitHint}
        </div>
      ) : issues.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
          {t.qaEmpty}
        </div>
      ) : (
        <div className="space-y-3">
          {issues.map((issue) => (
            <a
              key={issue.number}
              href={issue.url}
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-800/80 hover:border-indigo-400 dark:hover:border-indigo-500 p-4 transition-all shadow-sm hover:shadow-md no-underline"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    {issue.state === 'closed' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-3 h-3" />
                        {t.qaSolvedBadge}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 dark:bg-amber-900/50 text-amber-700 dark:text-amber-300">
                        <Sparkles className="w-3 h-3" />
                        {t.qaOpenBadge}
                      </span>
                    )}
                    <span className="text-xs text-slate-400 font-mono">#{issue.number}</span>
                    {issue.labels.map((lb) => (
                      <span
                        key={lb}
                        className="px-2 py-0.5 rounded-full text-[11px] bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                      >
                        {lb}
                      </span>
                    ))}
                  </div>

                  <h4 className="font-semibold text-sm text-slate-900 dark:text-white leading-snug">
                    {(!showOriginal && issue.translatedTitle) || issue.title}
                  </h4>

                  {bilingualMode && !showOriginal && issue.translatedTitle && issue.translatedTitle !== issue.title && (
                    <p className="text-xs text-slate-400 dark:text-slate-500 mt-0.5">{issue.title}</p>
                  )}

                  {(issue.translatedBody || issue.bodyPreview) && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                      {(!showOriginal && issue.translatedBody) || issue.bodyPreview}
                    </p>
                  )}
                </div>

                <div className="flex flex-col items-end gap-1.5 text-xs text-slate-500 dark:text-slate-400 shrink-0">
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="w-3.5 h-3.5" />
                    {formatMsg(t.qaComments, { count: issue.comments })}
                  </span>
                  {issue.reactions > 0 && (
                    <span className="inline-flex items-center gap-1 text-indigo-500 font-medium">
                      <ThumbsUp className="w-3 h-3" />
                      {issue.reactions}
                    </span>
                  )}
                </div>
              </div>
            </a>
          ))}
        </div>
      )}
    </div>
  );
};
