import type { LocaleCode } from '../types';

export interface TutorialLink {
  siteName: string;
  url: string;
  badge: string;
}

const COMMON_INTENT_MAP: Array<[RegExp, string]> = [
  [/免费|免費|無料|무료|gratis/gi, 'open source'],
  [/录屏|錄影|画面録画|화면\s*녹화|grabador de pantalla/gi, 'screen recorder'],
  [/视频剪辑|影片剪輯|動画編集|영상\s*편집|editor de video/gi, 'video editor'],
  [/pdf\s*(编辑|合併|合并|压缩|工具|変換|편집)/gi, 'pdf tool'],
  [/下载器|下載器|ダウンローダー|다운로더/gi, 'downloader'],
  [/传文件|傳檔|ファイル共有|파일\s*전송/gi, 'file transfer'],
  [/笔记|筆記|メモ|노트/gi, 'note taking app'],
  [/密码管理|密碼管理|パスワード|비밀번호/gi, 'password manager'],
  [/远程控制|遠端桌面|リモートデスクトップ|원격\s*데스크톱/gi, 'remote desktop'],
  [/播放器|音樂|音乐|動画プレイヤー|플레이어/gi, 'media player'],
  [/截图|截圖|スクリーンショット|스크린샷/gi, 'screenshot tool'],
  [/翻译|翻譯|翻訳|번역/gi, 'translator'],
  [/修图|圖片放大|高画質|화질|photoshop\s*(替代|代替|대체)/gi, 'image editor'],
  [/小游戏|遊戲|ゲーム|게임/gi, 'open source game'],
  [/电子书|電子書|本|책/gi, 'ebook reader'],
  [/ai\s*(画图|繪圖|绘画|画像生成)/gi, 'ai image generator'],
  [/ai\s*(聊天|助手|チャット|채팅)/gi, 'ai chat client'],
  [/浏览器|瀏覽器|ブラウザ|브라우저/gi, 'web browser'],
  [/剪贴板|剪貼簿|クリップボード|클립보드/gi, 'clipboard manager'],
  [/漫画|漫畫|マンガ|만화/gi, 'manga reader'],
  [/思维导图|心智圖|マインドマップ|마인드맵/gi, 'mind map'],
  [/流程图|流程圖|フローチャート/gi, 'flowchart diagram'],
  [/壁纸|桌布|壁紙|배경화면/gi, 'wallpaper'],
  [/压缩|解压|壓縮|解壓/gi, 'archive manager'],
  [/网盘|私有云|雲端硬碟/gi, 'self-hosted cloud'],
  [/去广告|廣告攔截|広告ブロック|광고 차단/gi, 'ad blocker'],
  [/白板|ホワイトボード/gi, 'whiteboard'],
  [/替代品|替代|代替|대체|alternativa/gi, 'open source alternative'],
];

const CONVERSATIONAL_FILLER_RE =
  /有什么|有没有|求推荐|推荐几个|推荐一款|推荐|好用的|最好用的|帮我找|请问|哪款|什么|一款|几个|吗|呢|啊|[？?]/g;

export function buildQuickRuleSearchQuery(rawQuery: string, preferReadyApps: boolean): string {
  let q = rawQuery.trim();
  if (!q) return '';

  // Apply fast rule-based intent mapping when non-ASCII words are present
  let transformed = q;
  for (const [pattern, replacement] of COMMON_INTENT_MAP) {
    if (pattern.test(transformed)) {
      transformed = transformed.replace(pattern, ` ${replacement} `);
    }
  }
  transformed = transformed.replace(CONVERSATIONAL_FILLER_RE, ' ');
  transformed = transformed.replace(/\s+/g, ' ').trim();
  if (!transformed) transformed = q;

  // If user asked for ready-to-use apps and didn't type GitHub qualifiers
  const hasQualifiers = /(stars:|language:|topic:|in:)/i.test(transformed);
  if (preferReadyApps && !hasQualifiers) {
    return `${transformed} stars:>100`;
  }
  return transformed;
}

const SEO_SPAM_TAIL_RE = /={2,}\s*\S{12,}.*$/;
const DEPRECATED_PREFIX_RE = /^\s*[\[(]?\s*(?:deprecated|archived|unmaintained|no longer maintained|已弃用|已废弃)/i;

export function cleanRepoDescription(raw: string, maxLen = 180): string {
  const withoutSpamTail = String(raw || '').replace(SEO_SPAM_TAIL_RE, ' ');
  const normalized = withoutSpamTail.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen).trimEnd()}…`;
}

export function isSpamOrDeprecatedRepo(repo: {
  description?: string;
  archived?: boolean;
  topics?: string[];
}): boolean {
  if (repo.archived) return true;
  const raw = String(repo.description || '').trim();
  if (!raw) return false;
  if (DEPRECATED_PREFIX_RE.test(raw)) return true;
  // SEO keyword-stuffing pattern seen in spam/mirror repos (e.g. "==磁猫...")
  if (/={2,}\s*[\u4e00-\u9fffA-Za-z0-9]{16,}/.test(raw)) return true;
  if (raw.length > 350) {
    const cjkChars = (raw.match(/[\u4e00-\u9fff]/g) || []).length;
    const punctChars = (raw.match(/[.,;:!?。，；：！？、()（）]/g) || []).length;
    if (cjkChars > 180 && punctChars / raw.length < 0.02) return true;
  }
  return false;
}

export function buildGitHubSearchUrl(query: string, muggleFlag = true): string {
  const params = new URLSearchParams({
    q: query,
    type: 'repositories',
    s: 'stars',
    o: 'desc',
  });
  if (muggleFlag) {
    params.set('muggle', '1');
  }
  return `https://github.com/search?${params.toString()}`;
}

export function buildMuggleRepoUrl(fullName: string): string {
  return `https://github.com/${fullName}?muggle=1`;
}

export function getLocalizedTutorialLinks(
  repoName: string,
  fullName: string,
  locale: LocaleCode
): TutorialLink[] {
  const qName = encodeURIComponent(repoName);
  const qFull = encodeURIComponent(fullName);

  if (locale === 'zh-CN' || locale === 'zh-TW') {
    return [
      {
        siteName: 'Bilibili 视频教程',
        url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(`${repoName} 教程 安装`)}`,
        badge: '视频保姆级',
      },
      {
        siteName: '知乎 / 体验测评',
        url: `https://www.zhihu.com/search?type=content&q=${encodeURIComponent(`${repoName} 怎么用`)}`,
        badge: '图文口碑',
      },
      {
        siteName: 'YouTube 中文教程',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${repoName} 教程`)}`,
        badge: '视频',
      },
      {
        siteName: 'HelloGitHub 搜索',
        url: `https://hellogithub.com/search/result?q=${qName}`,
        badge: '开源导购',
      },
    ];
  }

  if (locale === 'ja') {
    return [
      {
        siteName: 'YouTube 日本語解説',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${repoName} 使い方 インストール`)}`,
        badge: '動画',
      },
      {
        siteName: 'Qiita 解説記事',
        url: `https://qiita.com/search?q=${qName}`,
        badge: '記事',
      },
      {
        siteName: 'Zenn 解説記事',
        url: `https://zenn.dev/search?q=${qName}`,
        badge: '記事',
      },
      {
        siteName: 'Google 日本語レビュー',
        url: `https://www.google.com/search?q=${encodeURIComponent(`${repoName} 使い方 レビュー`)}`,
        badge: 'Web',
      },
    ];
  }

  if (locale === 'ko') {
    return [
      {
        siteName: 'YouTube 한국어 가이드',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${repoName} 설치 사용법`)}`,
        badge: '영상',
      },
      {
        siteName: 'Google 한국어 후기',
        url: `https://www.google.com/search?q=${encodeURIComponent(`${repoName} 사용법 설치 후기`)}`,
        badge: '블로그',
      },
      {
        siteName: 'Reddit 커뮤니티',
        url: `https://www.reddit.com/search/?q=${qName}`,
        badge: '포럼',
      },
    ];
  }

  if (locale === 'es') {
    return [
      {
        siteName: 'YouTube en Español',
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${repoName} tutorial instalar`)}`,
        badge: 'Video',
      },
      {
        siteName: 'Reddit Opiniones',
        url: `https://www.reddit.com/search/?q=${qName}`,
        badge: 'Foro',
      },
      {
        siteName: 'Google Guías',
        url: `https://www.google.com/search?q=${encodeURIComponent(`${repoName} como usar instalar`)}`,
        badge: 'Web',
      },
    ];
  }

  // Default English
  return [
    {
      siteName: 'YouTube Walkthroughs',
      url: `https://www.youtube.com/results?search_query=${encodeURIComponent(`${repoName} tutorial how to install`)}`,
      badge: 'Video',
    },
    {
      siteName: 'Reddit Reviews',
      url: `https://www.reddit.com/search/?q=${qName}`,
      badge: 'Community',
    },
    {
      siteName: 'AlternativeTo',
      url: `https://alternativeto.net/browse/search/?q=${qName}`,
      badge: 'Reviews',
    },
    {
      siteName: 'DeepWiki Docs',
      url: `https://deepwiki.com/${qFull}`,
      badge: 'AI Wiki',
    },
  ];
}
