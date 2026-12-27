import type {
  ActivityHealth,
  DifficultyTier,
  LicenseFriendlyType,
  PopularityTier,
  ReleaseInfo,
  RepoClassification,
  RepoSnapshot,
} from '../types';
import { hasInstallableAssets } from './downloader';

const GUIDE_TOPICS = new Set([
  'awesome',
  'awesome-list',
  'list',
  'lists',
  'curated-list',
  'resources',
  'tutorial',
  'tutorials',
  'book',
  'books',
  'ebook',
  'roadmap',
  'cheatsheet',
  'cheat-sheet',
  'interview',
  'interview-questions',
  'learn',
  'learning',
  'education',
  'guide',
  'handbook',
  'documentation',
  'notes',
]);

const APP_TOPICS = new Set([
  'desktop-app',
  'electron',
  'electron-app',
  'tauri',
  'macos-app',
  'windows-app',
  'android-app',
  'ios-app',
  'mobile-app',
  'gui',
  'app',
  'application',
  'client',
  'browser-extension',
  'chrome-extension',
  'firefox-addon',
  'media-player',
  'video-editor',
  'note-taking',
  'markdown-editor',
  'game',
]);

const WEB_APP_TOPICS = new Set([
  'web-app',
  'webapp',
  'pwa',
  'online',
  'saas',
  'website',
  'playground',
  'self-hosted',
  'selfhosted',
  'dashboard',
  'web-client',
]);

const DEV_LIB_TOPICS = new Set([
  'library',
  'sdk',
  'framework',
  'compiler',
  'runtime',
  'orm',
  'driver',
  'parser',
  'middleware',
  'npm-package',
  'pypi',
  'crate',
  'component-library',
  'ui-library',
  'state-management',
  'testing',
  'linter',
  'bundler',
  'algorithm',
]);

const DOC_ONLY_HOSTS = /(npmjs\.com|pypi\.org|crates\.io|pkg\.go\.dev|rubygems\.org|packagist\.org|docs\.rs|readthedocs\.io|javadoc)/i;

export function classifyLicense(license: string): LicenseFriendlyType {
  const lower = (license || '').toLowerCase();
  if (!lower || lower === 'none' || lower === 'other') return 'none';
  if (/(mit|apache|bsd|isc|unlicense|cc0|zlib|wtfpl|mpl)/.test(lower)) {
    return 'free_commercial';
  }
  if (/(gpl|agpl|lgpl|cc-by|creative commons|eupl)/.test(lower)) {
    return 'free_copyleft';
  }
  return 'custom';
}

export function classifyHealth(isArchived: boolean, lastUpdated: string): {
  health: ActivityHealth;
  daysSinceUpdate: number | null;
} {
  if (isArchived) return { health: 'archived', daysSinceUpdate: null };
  if (!lastUpdated) return { health: 'unknown', daysSinceUpdate: null };
  const ts = Date.parse(lastUpdated);
  if (Number.isNaN(ts)) return { health: 'unknown', daysSinceUpdate: null };
  const days = Math.max(0, Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24)));
  if (days <= 90) return { health: 'active', daysSinceUpdate: days };
  if (days <= 365) return { health: 'maintained', daysSinceUpdate: days };
  return { health: 'stale', daysSinceUpdate: days };
}

export function classifyPopularity(stars: number): PopularityTier {
  if (stars >= 20000) return 'mega';
  if (stars >= 3000) return 'popular';
  if (stars >= 300) return 'rising';
  return 'niche';
}

export function classifyRepo(snapshot: RepoSnapshot, release: ReleaseInfo | null): RepoClassification {
  const topics = snapshot.topics.map((t) => t.toLowerCase());
  const desc = (snapshot.description || '').toLowerCase();
  const repoLower = snapshot.repo.toLowerCase();
  const filesLower = snapshot.fileNames.map((f) => f.toLowerCase());
  const langLower = (snapshot.language || '').toLowerCase();

  let tier: DifficultyTier = 'needs_setup';

  const hasReadyInstallers = hasInstallableAssets(release);
  const isAwesomeOrGuide =
    repoLower.startsWith('awesome') ||
    repoLower.includes('roadmap') ||
    repoLower.includes('cheatsheet') ||
    repoLower.includes('tutorial') ||
    repoLower.includes('handbook') ||
    topics.some((t) => GUIDE_TOPICS.has(t)) ||
    (!langLower && filesLower.every((f) => /\.(md|txt|pdf|png|jpg|svg)$/i.test(f) || f.startsWith('.'))) ||
    /(curated list|awesome list|free programming books|collection of|study guide|learning path|教程|指南|合集|电子书|面试)/i.test(
      desc
    );

  const hasValidWebAppUrl =
    !!snapshot.homepage &&
    /^https?:\/\//i.test(snapshot.homepage) &&
    !snapshot.homepage.includes('github.com') &&
    !DOC_ONLY_HOSTS.test(snapshot.homepage);

  const looksLikeDevLib =
    topics.some((t) => DEV_LIB_TOPICS.has(t)) ||
    /\b(library|sdk|framework|wrapper|bindings?|middleware|plugin for|react component|vue component|npm package|go package|rust crate|python package|cli framework)\b/i.test(
      desc
    );

  const looksLikeApp =
    topics.some((t) => APP_TOPICS.has(t)) ||
    /\b(app|desktop|player|editor|downloader|recorder|viewer|browser|client|manager|launcher|screenshot|translator|notes?|game|extension)\b/i.test(
      desc
    );

  const looksLikeWebApp =
    topics.some((t) => WEB_APP_TOPICS.has(t)) ||
    /\b(online|web app|webapp|browser-based|in your browser|playground|self-hosted|web interface|web ui)\b/i.test(
      desc
    );

  const hasSetupIndicators =
    filesLower.some((f) =>
      ['dockerfile', 'docker-compose.yml', 'docker-compose.yaml', 'requirements.txt', 'pyproject.toml'].includes(f)
    ) || /\b(docker|pip install|npm install|brew install|self-host|cli|command[- ]line)\b/i.test(snapshot.readmeText.slice(0, 4000));

  // Decision priority:
  if (hasReadyInstallers) {
    tier = 'ready_app';
  } else if (isAwesomeOrGuide && !looksLikeApp) {
    tier = 'guide_list';
  } else if (hasValidWebAppUrl && (looksLikeWebApp || (!looksLikeDevLib && !hasSetupIndicators))) {
    tier = 'web_app';
  } else if (looksLikeDevLib && !looksLikeApp) {
    tier = 'dev_library';
  } else if (snapshot.hasReleasesLink && looksLikeApp) {
    tier = 'ready_app';
  } else if (hasSetupIndicators || looksLikeApp) {
    tier = 'needs_setup';
  } else if (hasValidWebAppUrl) {
    tier = 'web_app';
  } else {
    tier = 'dev_library';
  }

  const { health, daysSinceUpdate } = classifyHealth(snapshot.isArchived, snapshot.lastUpdated);

  return {
    tier,
    health,
    licenseFriendly: classifyLicense(snapshot.license),
    popularityTier: classifyPopularity(snapshot.stars),
    daysSinceUpdate,
  };
}
