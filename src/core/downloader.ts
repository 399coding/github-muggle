import type {
  CPUArch,
  DownloadPlan,
  OSPlatform,
  ReleaseAsset,
  ReleaseInfo,
  ScoredAsset,
  UserEnvironment,
} from '../types';

const CHECKSUM_OR_META_RE =
  /\.(sha256|sha512|sha1|md5|sig|asc|minisig|pem|crt|blockmap|yml|yaml|json|txt|xml|pdb|dSYM|map|nupkg|rels|zsync|sha256sum|sha512sum|gpg|sign|torrent)$/i;
const SOURCE_NAME_RE = /^(?:source|src|checksums?|sha\d*sums?|shasums?|release[-_]?notes?)(?:[-_. ]|$)/i;

export function detectAssetOs(name: string): OSPlatform {
  const lower = name.toLowerCase();
  if (/\.(exe|msi|msix|appx)$/i.test(lower)) return 'windows';
  if (/\.(dmg|pkg)$/i.test(lower)) return 'macos';
  if (/\.(apk|aab)$/i.test(lower)) return 'android';
  if (/\.ipa$/i.test(lower)) return 'ios';
  if (/\.(appimage|deb|rpm|flatpak|snap)$/i.test(lower)) return 'linux';

  // Inspect filename tokens for archives (.zip, .tar.gz, .7z, etc.)
  if (/(^|[-_.\s])(win|win32|win64|windows|msvc|mingw)([-_.\s]|$)/i.test(lower)) return 'windows';
  if (/(^|[-_.\s])(mac|macos|osx|darwin|apple)([-_.\s]|$)/i.test(lower)) return 'macos';
  if (/(^|[-_.\s])(linux|ubuntu|debian|fedora|alpine|musl|gnu)([-_.\s]|$)/i.test(lower)) return 'linux';
  if (/(^|[-_.\s])(android)([-_.\s]|$)/i.test(lower)) return 'android';
  if (/(^|[-_.\s])(ios|iphone|ipad)([-_.\s]|$)/i.test(lower)) return 'ios';
  return 'unknown';
}

export function detectAssetArch(name: string): CPUArch {
  const lower = name.toLowerCase();
  if (/(?:^|[-_. ])(?:universal2?|fat|all[-_]?arch)(?=$|[-_. ])/i.test(lower)) return 'unknown'; // Universal fits all
  if (/(arm64|aarch64|apple[-_]?silicon|(?:^|[-_. ])m[1-9](?=$|[-_. ]))/i.test(lower)) return 'arm64';
  if (/(x86[-_]64|x64|amd64|64[-_]?bit|(?:^|[-_. ])intel(?=$|[-_. ]))/i.test(lower)) return 'x64';
  if (/(^|[-_.\s])win64([-_.\s]|$)/i.test(lower)) return 'x64';
  if (/(^|[-_.\s])(x86|i386|i686|ia32|32[-_]?bit|win32)([-_.\s]|$)/i.test(lower)) return 'x86';
  return 'unknown';
}

export function detectAssetKind(name: string): ScoredAsset['kind'] {
  const lower = name.toLowerCase();
  if (CHECKSUM_OR_META_RE.test(lower) || SOURCE_NAME_RE.test(lower)) return 'checksum';
  if (/(?:^|[-_. ])(?:sources?|src|source[-_. ]?code|debug|symbols?|pdb|dsym|debuginfo|checksums?|sha\d+sums?)(?=$|[-_. ])/i.test(lower)) return 'source';
  if (/\.(msi|msix|pkg|deb|rpm|apk|ipa)$/i.test(lower)) return 'installer';
  if (/\.dmg$/i.test(lower)) return 'installer';
  if (/\.exe$/i.test(lower)) {
    if (/(portable|standalone|green|noinstall)/i.test(lower)) return 'portable';
    return 'installer';
  }
  if (/\.appimage$/i.test(lower)) return 'portable';
  if (/\.(zip|7z|tar\.gz|tgz|tar\.xz|tar\.bz2|crx|xpi|vsix)$/i.test(lower)) {
    if (/(portable|standalone|green)/i.test(lower)) return 'portable';
    return 'package';
  }
  return 'other';
}

export function scoreAsset(asset: ReleaseAsset, env: UserEnvironment): ScoredAsset {
  const targetOs = detectAssetOs(asset.name);
  const targetArch = detectAssetArch(asset.name);
  const kind = detectAssetKind(asset.name);
  const lower = asset.name.toLowerCase();

  let score = 0;

  if (kind === 'checksum' || kind === 'source') {
    return { ...asset, score: -999, targetOs, targetArch, kind };
  }

  // Ignore debug / symbols / minimal / headless variants slightly
  if (/(debug|symbols|pdb|headless|server[-_]?only|cli[-_]?only)/i.test(lower)) {
    score -= 30;
  }

  // OS match (most important)
  if (env.os !== 'unknown') {
    if (targetOs === env.os) {
      score += 100;
    } else if (targetOs === 'unknown') {
      score += 10; // Cross-platform zip/jar/crx
    } else {
      score -= 120;
    }
  }

  // Architecture match
  const isUniversal = /(?:^|[-_. ])(?:universal2?|fat)(?=$|[-_. ])/i.test(lower);
  if (isUniversal) {
    score += 32;
  } else if (env.arch !== 'unknown') {
    if (targetArch === env.arch) {
      score += 38;
    } else if (targetArch === 'unknown') {
      score += 18;
    } else if (env.os === 'macos' && env.arch === 'arm64' && targetArch === 'x64') {
      // Apple Silicon can still run x64 via Rosetta, mild penalty
      score -= 10;
    } else if (env.os === 'windows' && env.arch === 'x64' && targetArch === 'x86') {
      // Win64 can run 32-bit, mild penalty
      score -= 12;
    } else {
      // e.g. arm64 binary on x64 Windows will NOT run
      score -= 75;
    }
  }

  // Beginner friendliness: prefer installers (.exe setup, .msi, .dmg, .apk) over raw tarballs
  if (kind === 'installer') score += 28;
  else if (kind === 'portable') score += 20;
  else if (kind === 'package') score += 10;

  // Prefer familiar formats per OS
  if (env.os === 'windows') {
    if (/(setup|installer).*\.exe$/i.test(lower)) score += 16;
    else if (/\.exe$/i.test(lower)) score += 12;
    else if (/\.msi$/i.test(lower)) score += 10;
    else if (/\.zip$/i.test(lower)) score += 5;
  } else if (env.os === 'macos') {
    if (/\.dmg$/i.test(lower)) score += 16;
    else if (/\.pkg$/i.test(lower)) score += 10;
  } else if (env.os === 'linux') {
    if (/\.appimage$/i.test(lower)) score += 15;
    else if (/\.deb$/i.test(lower)) score += 12;
  } else if (env.os === 'android') {
    if (/\.apk$/i.test(lower)) score += 18;
    if (/universal|arm64-v8a/i.test(lower)) score += 10;
  }

  // Crowd wisdom tie-breaker from download count
  if (asset.downloadCount > 0) {
    score += Math.min(20, Math.log10(asset.downloadCount + 1) * 4.5);
  }

  return {
    ...asset,
    score: Math.round(score),
    targetOs,
    targetArch,
    kind,
  };
}

function canRecommend(file: ScoredAsset, env: UserEnvironment): boolean {
  if (env.os === 'unknown' || file.targetOs !== env.os || file.kind === 'other') return false;
  if (file.targetArch !== 'unknown' && file.targetArch !== env.arch) return false;
  if (/(?:^|[-_. ])(?:arm64ec|x64dbg|aarch32|freebsd|openbsd|netbsd|solaris|androidtv)(?=$|[-_. ])/i.test(file.name)) return false;
  return !/(?:^|[-_. ])(?:arm(?:v[5-8][a-z]*)?|arm32|armeabi|armhf|riscv\d*|ppc\w*|mips\w*|s390x|loongarch\w*|headless|server|cli|delta|patch|uninstaller|symbols?|debug)(?=$|[-_. ])/i.test(file.name);
}

export function buildDownloadPlan(
  release: ReleaseInfo | null,
  env: UserEnvironment,
  fallbackHomepage: string,
  fallbackReleaseUrl: string
): DownloadPlan {
  const emptyPlatforms: Record<OSPlatform, ScoredAsset[]> = {
    windows: [],
    macos: [],
    linux: [],
    android: [],
    ios: [],
    unknown: [],
  };

  const validHomepage =
    fallbackHomepage && /^https?:\/\//i.test(fallbackHomepage) && !fallbackHomepage.includes('github.com')
      ? fallbackHomepage
      : null;

  if (!release || !release.assets || release.assets.length === 0) {
    return {
      recommended: null,
      sameOsAlternatives: [],
      otherPlatforms: emptyPlatforms,
      fallbackWebUrl: validHomepage,
      releasePageUrl: release?.htmlUrl || fallbackReleaseUrl || null,
      releaseTag: release?.tagName || null,
      publishedAt: release?.publishedAt || null,
      totalAssets: 0,
    };
  }

  const scored = release.assets
    .map((a) => scoreAsset(a, env))
    .filter((a) => a.kind !== 'checksum' && a.kind !== 'source')
    .sort((a, b) => b.score - a.score);

  const recommended = release.prerelease ? null : scored.find((file) => canRecommend(file, env)) ?? null;
  const sameOsAlternatives: ScoredAsset[] = [];

  for (const item of scored) {
    if (recommended && item.name === recommended.name) continue;
    if (item.targetOs === env.os && env.os !== 'unknown') {
      sameOsAlternatives.push(item);
    } else {
      emptyPlatforms[item.targetOs].push(item);
    }
  }

  return {
    recommended,
    sameOsAlternatives,
    otherPlatforms: emptyPlatforms,
    fallbackWebUrl: validHomepage,
    releasePageUrl: release.htmlUrl || fallbackReleaseUrl || null,
    releaseTag: release.tagName || null,
    publishedAt: release.publishedAt || null,
    totalAssets: release.assets.length,
  };
}

export function hasInstallableAssets(release: ReleaseInfo | null): boolean {
  if (!release?.assets?.length || release.prerelease) return false;
  return release.assets.some((a) => {
    const kind = detectAssetKind(a.name);
    const os = detectAssetOs(a.name);
    return (kind === 'installer' || kind === 'portable' || (kind === 'package' && os !== 'unknown'));
  });
}
