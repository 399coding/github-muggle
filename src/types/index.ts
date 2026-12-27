export type LocaleCode = 'en' | 'zh-CN' | 'zh-TW' | 'ja' | 'ko' | 'es';

export type OSPlatform = 'windows' | 'macos' | 'linux' | 'android' | 'ios' | 'unknown';
export type CPUArch = 'arm64' | 'x64' | 'x86' | 'unknown';

export interface UserEnvironment {
  os: OSPlatform;
  arch: CPUArch;
}

export type DifficultyTier =
  | 'ready_app'
  | 'web_app'
  | 'guide_list'
  | 'needs_setup'
  | 'dev_library';

export type ActivityHealth = 'active' | 'maintained' | 'stale' | 'archived' | 'unknown';

export type LicenseFriendlyType = 'free_commercial' | 'free_copyleft' | 'custom' | 'none';

export type PopularityTier = 'mega' | 'popular' | 'rising' | 'niche';

export interface ReleaseAsset {
  name: string;
  downloadUrl: string;
  size: number;
  downloadCount: number;
  contentType?: string;
}

export interface ReleaseInfo {
  prerelease?: boolean;
  tagName: string;
  name: string;
  publishedAt: string;
  htmlUrl: string;
  body: string;
  assets: ReleaseAsset[];
}

export interface ScoredAsset extends ReleaseAsset {
  score: number;
  targetOs: OSPlatform;
  targetArch: CPUArch;
  kind: 'installer' | 'portable' | 'package' | 'source' | 'checksum' | 'other';
}

export interface DownloadPlan {
  recommended: ScoredAsset | null;
  sameOsAlternatives: ScoredAsset[];
  otherPlatforms: Record<OSPlatform, ScoredAsset[]>;
  fallbackWebUrl: string | null;
  releasePageUrl: string | null;
  releaseTag: string | null;
  publishedAt: string | null;
  totalAssets: number;
}

export interface ReadmeSection {
  id: string;
  heading: string;
  level: number;
  text: string;
  category: 'intro' | 'features' | 'install' | 'usage' | 'other';
}

export interface RepoSnapshot {
  owner: string;
  repo: string;
  fullName: string;
  url: string;
  avatarUrl: string;
  description: string;
  homepage: string;
  stars: number;
  forks: number;
  language: string;
  license: string;
  topics: string[];
  isArchived: boolean;
  lastUpdated: string;
  hasReleasesLink: boolean;
  latestReleaseTag: string;
  latestReleaseUrl: string;
  readmeText: string;
  readmeSections: ReadmeSection[];
  galleryImages: string[];
  fileNames: string[];
  detectedLanguage: string;
}

export interface RepoClassification {
  tier: DifficultyTier;
  health: ActivityHealth;
  licenseFriendly: LicenseFriendlyType;
  popularityTier: PopularityTier;
  daysSinceUpdate: number | null;
}

export interface IssueItem {
  number: number;
  title: string;
  translatedTitle?: string;
  url: string;
  state: 'open' | 'closed';
  comments: number;
  reactions: number;
  createdAt: string;
  labels: string[];
  bodyPreview: string;
  translatedBody?: string;
}

export type AIEngineSource =
  | 'chrome-nano'
  | 'chrome-summarizer'
  | 'chrome-translator'
  | 'free-translate'
  | 'byok-llm'
  | 'local-rules';

export interface AIStatus {
  hasDetector: boolean;
  hasTranslator: boolean;
  hasSummarizer: boolean;
  hasPromptModel: boolean;
  translatorState: string;
  summarizerState: string;
  promptState: string;
}

export interface BYOKConfig {
  enabled: boolean;
  provider: 'gemini' | 'groq' | 'openrouter' | 'ollama';
  apiKey: string;
  model: string;
  ollamaUrl: string;
}

export type DownloadMirrorId = 'direct' | 'ghfast' | 'ghproxy_com' | 'ghproxy_net' | 'custom';

export interface AppSettings {
  locale: LocaleCode;
  webTranslation: boolean;
  autoTransform: boolean;
  showFloatingButton: boolean;
  bilingualMode: boolean;
  theme: 'auto' | 'light' | 'dark';
  downloadMirror: DownloadMirrorId;
  customMirrorUrl: string;
  githubToken: string;
  byok: BYOKConfig;
}

export interface BookmarkItem {
  fullName: string;
  owner: string;
  repo: string;
  url: string;
  description: string;
  savedAt: number;
  lastKnownTag?: string;
  latestTag?: string;
  hasUpdate?: boolean;
  tier?: DifficultyTier;
  stars?: number;
}

export interface SearchResultCard {
  fullName: string;
  owner: string;
  repo: string;
  url: string;
  description: string;
  stars: number;
  language: string;
  updatedAt: string;
  createdAt?: string;
  topics: string[];
  homepage?: string;
  category?: string;
  tierHint?: DifficultyTier;
  alternativeTo?: string;
  platforms?: string[];
  isCurated?: boolean;
  isFresh?: boolean;
}

export interface RepoInsight {
  oneLiner: string;
  highlights: string[];
  howToStart: string;
  source: AIEngineSource;
}

export type GitHubPageKind = 'repo' | 'search' | 'trending' | 'home' | 'other';
