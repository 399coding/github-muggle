import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Monitor,
  Package,
  ShieldAlert,
  Sparkles,
  BookOpen,
  Zap,
} from 'lucide-react';
import type {
  DifficultyTier,
  DownloadMirrorId,
  DownloadPlan,
  LocaleCode,
  OSPlatform,
  ScoredAsset,
  UserEnvironment,
} from '../../types';
import { formatBytes, formatCompactNumber, formatMsg, getDict } from '../../i18n';
import { formatArchLabel } from '../../core/osDetect';
import { applyDownloadMirror, DOWNLOAD_MIRRORS } from '../../core/downloadMirror';

interface DownloadPodProps {
  plan: DownloadPlan | null;
  loading: boolean;
  rateLimited: boolean;
  userEnv: UserEnvironment;
  detected: UserEnvironment;
  manual: boolean;
  changeDevice: (device: UserEnvironment | null) => void;
  preview: boolean;
  tier: DifficultyTier;
  locale: LocaleCode;
  fallbackReleaseUrl: string;
  downloadMirror: DownloadMirrorId;
  customMirrorUrl: string;
  mirrorsAllowed: boolean;
  onChangeMirror: (mirror: DownloadMirrorId) => void;
}

export const DownloadPod: React.FC<DownloadPodProps> = ({
  plan,
  loading,
  rateLimited,
  userEnv, detected, manual, changeDevice, preview,
  tier,
  locale,
  fallbackReleaseUrl,
  downloadMirror,
  customMirrorUrl,
  onChangeMirror, mirrorsAllowed,
}) => {
  const t = getDict(locale);
  const [showOthers, setShowOthers] = useState(false);
  const [showSafety, setShowSafety] = useState(false);
  const [copied, setCopied] = useState(false);

  const osKey = `os_${userEnv.os}` as keyof typeof t;
  const osLabel = String(t[osKey] || t.os_unknown);
  const [copyFailed, setCopyFailed] = useState(false);
  const devices: UserEnvironment[] = [
    {os:'windows',arch:'x64'}, {os:'windows',arch:'arm64'}, {os:'windows',arch:'x86'},
    {os:'macos',arch:'arm64'}, {os:'macos',arch:'x64'},
    {os:'linux',arch:'x64'}, {os:'linux',arch:'arm64'}, {os:'android',arch:'arm64'},
  ];
  const deviceName = (env: UserEnvironment) => [t[`os_${env.os}`],formatArchLabel(env)].filter(Boolean).join(' · ');
  const resolveUrl = (rawUrl: string) => applyDownloadMirror(rawUrl, downloadMirror, customMirrorUrl);

  const recommendedFinalUrl = plan?.recommended ? resolveUrl(plan.recommended.downloadUrl) : '';

  const isAccelerated = !!recommendedFinalUrl && recommendedFinalUrl !== plan?.recommended?.downloadUrl;
  React.useEffect(() => { setCopied(false); setCopyFailed(false); }, [recommendedFinalUrl]);
  const handleCopyLink = async () => {
    if (!recommendedFinalUrl) return;
    try {
      await navigator.clipboard.writeText(recommendedFinalUrl);
      setCopyFailed(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyFailed(true);
    }
  };

  const otherGroups: Array<{ os: OSPlatform; items: ScoredAsset[] }> = plan
    ? (Object.entries(plan.otherPlatforms) as Array<[OSPlatform, ScoredAsset[]]>)
        .filter(([, arr]) => arr.length > 0)
        .map(([os, items]) => ({ os, items }))
    : [];

  const totalOtherFiles =
    (plan?.sameOsAlternatives.length || 0) +
    otherGroups.reduce((acc, g) => acc + g.items.length, 0);

  const kindLabel = (kind: ScoredAsset['kind']) => {
    if (kind === 'installer') return t.downloadInstallerTag;
    if (kind === 'portable') return t.downloadPortableTag;
    return t.downloadPackageTag;
  };

  const mirrorOptions = DOWNLOAD_MIRRORS.filter(
    (m) => mirrorsAllowed ? m.id !== 'custom' || !!customMirrorUrl.trim() || downloadMirror === 'custom' : m.id === 'direct'
  );

  const getMirrorLabel = (id: DownloadMirrorId, name: string) => {
    if (id === 'direct') return t.downloadMirrorDirect;
    if (id === 'custom') return t.downloadMirrorCustom;
    return formatMsg(t.downloadMirrorFast, { name });
  };

  return (
    <div className="rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-800/90 shadow-card overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-700/70 flex items-center justify-between gap-2 bg-gradient-to-r from-indigo-50/70 via-white to-emerald-50/50 dark:from-indigo-950/40 dark:via-slate-800 dark:to-emerald-950/20">
        <div className="flex items-center gap-2 font-bold text-slate-900 dark:text-white text-base">
          <Package className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
          <span>{t.downloadPodTitle}</span>
        </div>
        <Monitor className="w-5 h-5 text-indigo-500" />
      </div>

      <div className="p-5 space-y-4">
        <label className="flex items-center justify-between flex-wrap gap-2 text-xs font-semibold text-slate-600 dark:text-slate-200">
          <span>{t.device}</span>
          <select value={manual ? devices.findIndex(d => d.os === userEnv.os && d.arch === userEnv.arch) : -1}
            className="max-w-full min-w-0 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-1.5 cursor-pointer"
            onChange={e => {changeDevice(devices[Number(e.target.value)] || null);setShowOthers(false);}}>
            <option value="-1">{t.automatic} · {deviceName(detected)}</option>
            {devices.map((d,i) => <option key={i} value={i}>{deviceName(d)}</option>)}
          </select>
        </label>
        {loading ? (
          <div className="py-6 flex flex-col items-center justify-center text-center gap-3">
            <div className="w-8 h-8 rounded-full border-2 border-indigo-200 border-t-indigo-600 animate-spin" />
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.loadingRelease}</p>
          </div>
        ) : plan?.recommended ? (
          <>
            {/* Recommended Primary Download CTA */}
            <div className="space-y-2">
              <a
                href={recommendedFinalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="group w-full flex items-center justify-between gap-3 px-5 py-4 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 hover:from-emerald-600 hover:to-teal-700 text-white shadow-lg shadow-emerald-500/25 transition-all active:scale-[0.99] no-underline"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <Download className="w-6 h-6" />
                  </div>
                  <div className="text-left min-w-0">
                    <div className="font-bold text-base leading-tight flex items-center gap-1.5 flex-wrap">
                      <span>{formatMsg(t.downloadPrimaryBtn, { os: osLabel })}</span>
                      {isAccelerated && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-300 text-slate-950 text-[10px] font-extrabold">
                          <Zap className="w-2.5 h-2.5 fill-slate-950" />
                          <span>{new URL(recommendedFinalUrl).hostname}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1 text-xs text-emerald-50">
                      {plan.releaseTag && (
                        <span className="px-1.5 py-0.5 rounded bg-black/15 font-mono">{plan.releaseTag}</span>
                      )}
                      <span className="px-1.5 py-0.5 rounded bg-white/20 font-medium">
                        {kindLabel(plan.recommended.kind)}
                      </span>
                      {plan.recommended.size > 0 && <span>{formatBytes(plan.recommended.size)}</span>}
                      {plan.recommended.downloadCount > 0 && (
                        <span>
                          · {formatMsg(t.downloadCountLabel, { count: formatCompactNumber(plan.recommended.downloadCount, locale) })}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <ExternalLink className="w-4 h-4 opacity-80 shrink-0" />
              </a>

              {/* Compact Mirror Selector + 1-click Copy Link Bar */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-700/80 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                    <Zap className={`w-3.5 h-3.5 ${isAccelerated ? 'text-amber-500' : 'text-slate-400'}`} />
                    <span>{t.downloadMirrorLabel}</span>
                  </div>
                  <select
                    disabled={!mirrorsAllowed}
                    value={downloadMirror}
                    onChange={(e) => onChangeMirror(e.target.value as DownloadMirrorId)}
                    aria-label={t.downloadMirrorLabel}
                    className="flex-1 min-w-[100px] max-w-full px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                  >
                    {mirrorOptions.map((m) => (
                      <option key={m.id} value={m.id}>
                        {getMirrorLabel(m.id, m.name)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 transition-colors"
                  >
                    {copied ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        <span className="text-emerald-600">{t.downloadCopied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-indigo-500" />
                        <span>{t.downloadCopyLink}</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug m-0">
                  {t.downloadMirrorHint}
                  {downloadMirror !== 'direct' && !isAccelerated && <strong className="block text-amber-700">→ {t.downloadMirrorDirect}</strong>}
                </p>
              </div>
            </div>

            {copyFailed && <label className="block text-xs text-amber-700" role="alert">{t.copyFailed}
              <input type="text" readOnly value={recommendedFinalUrl} onFocus={e=>e.target.select()}
                className="w-full bg-white rounded-md border p-2 mt-1 text-slate-900" />
            </label>}
            {/* File transparency note */}
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/50 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200">
              <div className="flex items-center gap-1.5 font-medium">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>{formatMsg(t.downloadRecommendedNote, { total: plan.totalAssets })}</span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-300 break-all">
                {plan.recommended.name}
              </div>
            </div>

            {/* Optional Web App shortcut if homepage also exists */}
            {plan.fallbackWebUrl && (
              <a
                href={plan.fallbackWebUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-indigo-200 dark:border-indigo-700/70 bg-indigo-50/60 dark:bg-indigo-950/30 hover:bg-indigo-100/70 dark:hover:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 font-semibold text-sm transition-colors no-underline"
              >
                <Globe className="w-4 h-4" />
                <span>{t.openWebAppBtn}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-70" />
              </a>
            )}
          </>
        ) : (
          /* Fallback when no direct installer matches */
          <div className="space-y-3">
            {preview || totalOtherFiles > 0 ? (
              <p className="rounded-xl bg-amber-50 text-amber-900 leading-relaxed p-3 text-sm">{preview ? t.previewRelease : t.noMatch}</p>
            ) : rateLimited ? null : plan?.fallbackWebUrl ? (
              <>
                <div className="text-sm text-slate-600 dark:text-slate-300">
                  {t.noDirectInstallerWebHint}
                </div>
                <a
                  href={plan.fallbackWebUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-bold text-sm shadow-glow transition-all no-underline"
                >
                  <Globe className="w-5 h-5" />
                  <span>{t.openWebAppBtn}</span>
                  <ExternalLink className="w-4 h-4 opacity-80" />
                </a>
              </>
            ) : tier === 'guide_list' ? (
              <div className="rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/60 p-4 flex items-start gap-3">
                <BookOpen className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                <p className="text-sm text-sky-900 dark:text-sky-200 leading-relaxed">
                  {t.noDirectInstallerGuideHint}
                </p>
              </div>
            ) : (
              <div className="rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 p-4 space-y-2">
                <div className="font-semibold text-sm text-amber-900 dark:text-amber-200">
                  {t.noDirectInstallerTitle}
                </div>
                <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                  {t.noDirectInstallerCodeHint}
                </p>
              </div>
            )}

            {rateLimited && (
              <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 rounded-lg px-3 py-2">
                {t.rateLimitHint}
              </p>
            )}
          </div>
        )}

        {/* Other versions / platforms collapsible */}
        {totalOtherFiles > 0 && (
          <div className="border-t border-slate-100 dark:border-slate-700/70 pt-3">
            <button
              type="button"
              aria-expanded={showOthers}
              onClick={() => setShowOthers(!showOthers)}
              className="w-full flex items-center justify-between text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 py-1 cursor-pointer bg-transparent border-0"
            >
              <span>{formatMsg(t.otherFilesToggle, { count: totalOtherFiles })}</span>
              {showOthers ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showOthers && (
              <div className="mt-2.5 space-y-3 max-h-64 overflow-y-auto muggle-scroll pr-1">
                {plan && plan.sameOsAlternatives.length > 0 && (
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">
                      {osLabel}
                    </div>
                    <div className="space-y-1.5">
                      {plan.sameOsAlternatives.map((file) => (
                        <AssetRow
                          key={file.name}
                          asset={file}
                          href={resolveUrl(file.downloadUrl)}
                          kindText={kindLabel(file.kind)}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {otherGroups.map((group) => {
                  const groupOsKey = `os_${group.os}` as keyof typeof t;
                  const groupLabel = String(t[groupOsKey] || group.os);
                  return (
                    <div key={group.os}>
                      <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-1.5">
                        {groupLabel}
                      </div>
                      <div className="space-y-1.5">
                        {group.items.map((file) => (
                          <AssetRow
                            key={file.name}
                            asset={file}
                            href={resolveUrl(file.downloadUrl)}
                            kindText={kindLabel(file.kind)}
                          />
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Releases direct link + Beginner safety note */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          {(plan?.releasePageUrl || fallbackReleaseUrl) && (
            <a
              href={plan?.releasePageUrl || fallbackReleaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 no-underline"
            >
              <span>{t.viewAllReleases}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          )}

          <button
            type="button"
            onClick={() => setShowSafety(!showSafety)}
            className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 hover:underline cursor-pointer bg-transparent border-0 p-0 text-xs font-medium"
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>{t.safetyTipTitle}</span>
          </button>
        </div>

        {showSafety && (
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 p-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {t.safetyTipBody}
          </div>
        )}
      </div>
    </div>
  );
};

const AssetRow: React.FC<{ asset: ScoredAsset; href: string; kindText: string }> = ({
  asset,
  href,
  kindText,
}) => (
  <a
    href={href}
    target="_blank"
    rel="noopener noreferrer"
    className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900/60 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-slate-200/70 dark:border-slate-700/60 transition-colors no-underline"
  >
    <div className="min-w-0">
      <div className="text-xs font-medium text-slate-800 dark:text-slate-200 break-all font-mono">
        {asset.name}
      </div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
        <span>{kindText}</span>
        {asset.targetArch !== "unknown" && <span>· {asset.targetArch}</span>}
        {asset.size > 0 && <span>· {formatBytes(asset.size)}</span>}
      </div>
    </div>
    <Download className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
  </a>
);
