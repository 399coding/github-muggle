import type { BYOKConfig, LocaleCode } from '../types';

export const GITHUB_TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new?description=GitHub+Muggle+(Public+Read-Only)&scopes=';

export interface AIProviderMeta {
  id: BYOKConfig['provider'];
  endpoint: string;
  origin: string;
  defaultModel: string;
  presetModels: string[];
  keyUrl: string;
  keyPlaceholder: string;
  requiresKey: boolean;
  chinaDirect: boolean;
  isFreeFriendly: boolean;
  name: Record<LocaleCode, string>;
  badge: Record<LocaleCode, string>;
  guide: Record<LocaleCode, string>;
}

export const AI_PROVIDERS: AIProviderMeta[] = [
  {
    id: 'siliconflow',
    endpoint: 'https://api.siliconflow.cn/v1/chat/completions',
    origin: 'https://api.siliconflow.cn/*',
    defaultModel: 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
    presetModels: [
      'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B',
      'Qwen/Qwen2.5-7B-Instruct',
      'deepseek-ai/DeepSeek-V3',
    ],
    keyUrl: 'https://cloud.siliconflow.cn/',
    keyPlaceholder: 'sk-...',
    requiresKey: true,
    chinaDirect: true,
    isFreeFriendly: true,
    name: {
      'zh-CN': '硅基流动 (SiliconFlow)',
      'zh-TW': '矽基流動 (SiliconFlow)',
      en: 'SiliconFlow',
      ja: 'SiliconFlow',
      ko: 'SiliconFlow',
      es: 'SiliconFlow',
    },
    badge: {
      'zh-CN': '免费 DeepSeek · 国内直连',
      'zh-TW': '免費 DeepSeek · 直連快速',
      en: 'Free DeepSeek · Direct CN',
      ja: '無料 DeepSeek · 高速',
      ko: '무료 DeepSeek · 직결',
      es: 'DeepSeek gratis · Directo',
    },
    guide: {
      'zh-CN': '点右侧前往官网登录控制台 → 左侧「API 密钥」新建并复制 sk-... 密钥。免费可用 DeepSeek-R1 蒸馏版和 Qwen 7B。',
      'zh-TW': '點右側前往官網登入控制台 → 左側「API 密鑰」新建並複製 sk-...。免費可用 DeepSeek-R1 蒸餾版與 Qwen 7B。',
      en: 'Open the console, sign in, then go to "API Keys" in the sidebar to create an sk-... key. Free tier includes DeepSeek-R1-Distill-Qwen-7B & Qwen2.5-7B-Instruct.',
      ja: '公式サイトにログインし、左メニューの「API Keys」から sk-... を作成します。DeepSeek-R1 蒸留版や Qwen 7B の無料枠が利用できます。',
      ko: '공식 콘솔에 로그인한 뒤 왼쪽 "API Keys"에서 sk-... 키를 생성하세요. DeepSeek-R1 증류 및 Qwen 7B 무료 모델을 사용할 수 있습니다.',
      es: 'Abre la consola, inicia sesión y crea tu clave sk-... en "API Keys" del menú lateral. Incluye DeepSeek-R1-Distill-Qwen-7B y Qwen2.5-7B-Instruct gratis.',
    },
  },
  {
    id: 'zhipu',
    endpoint: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    origin: 'https://open.bigmodel.cn/*',
    defaultModel: 'glm-4.7-flash',
    presetModels: ['glm-4.7-flash', 'glm-4.5-flash', 'glm-4-flash'],
    keyUrl: 'https://open.bigmodel.cn/',
    keyPlaceholder: 'xxx.yyy...',
    requiresKey: true,
    chinaDirect: true,
    isFreeFriendly: true,
    name: {
      'zh-CN': '智谱 BigModel',
      'zh-TW': '智譜 BigModel',
      en: 'Zhipu BigModel',
      ja: 'Zhipu BigModel',
      ko: 'Zhipu BigModel',
      es: 'Zhipu BigModel',
    },
    badge: {
      'zh-CN': 'GLM-4.7-Flash 免费 · 国内直连',
      'zh-TW': 'GLM-4.7-Flash 免費 · 直連',
      en: 'Free GLM-4.7-Flash · Direct CN',
      ja: 'GLM-4.7-Flash 無料',
      ko: 'GLM-4.7-Flash 무료',
      es: 'GLM-4.7-Flash gratis',
    },
    guide: {
      'zh-CN': '点右侧前往智谱官网右上角登录 → 进入控制台「API Keys」新建并复制密钥。免费 30B 模型 glm-4.7-flash 速度与效果都很棒，国内直连。',
      'zh-TW': '點右側前往智譜官網右上角登入 → 進入控制台「API Keys」新建並複製金鑰。免費 30B 模型 glm-4.7-flash 速度與效果俱佳。',
      en: 'Open BigModel, sign in at top right, then go to Console -> "API Keys" to create a key. The free 30B model glm-4.7-flash is fast and direct.',
      ja: 'BigModel を開いて右上からログインし、コンソールの「API Keys」でキーを作成します。無料の 30B モデル glm-4.7-flash が高速で使えます。',
      ko: 'BigModel 우측 상단에서 로그인한 뒤 콘솔의 "API Keys"에서 키를 생성하세요. 무료 30B 모델 glm-4.7-flash는 빠르고 강력합니다.',
      es: 'Abre BigModel, inicia sesión arriba a la derecha y crea tu clave en Consola -> "API Keys". El modelo gratuito 30B glm-4.7-flash es rápido y directo.',
    },
  },
  {
    id: 'deepseek',
    endpoint: 'https://api.deepseek.com/chat/completions',
    origin: 'https://api.deepseek.com/*',
    defaultModel: 'deepseek-flash',
    presetModels: ['deepseek-flash', 'deepseek-v4-pro'],
    keyUrl: 'https://platform.deepseek.com/',
    keyPlaceholder: 'sk-...',
    requiresKey: true,
    chinaDirect: true,
    isFreeFriendly: false,
    name: {
      'zh-CN': 'DeepSeek 官方',
      'zh-TW': 'DeepSeek 官方',
      en: 'DeepSeek Official',
      ja: 'DeepSeek 公式',
      ko: 'DeepSeek 공식',
      es: 'DeepSeek Oficial',
    },
    badge: {
      'zh-CN': '国内直连 · 超高性价比',
      'zh-TW': '直連 · 高性價比',
      en: 'Direct CN · Low Cost',
      ja: '低コスト · 高品質',
      ko: '저비용 · 고품질',
      es: 'Directo · Bajo costo',
    },
    guide: {
      'zh-CN': '点右侧前往 DeepSeek 开放平台登录 → 左侧「API keys」新建并复制。官方为低价按量计费；想免费可先选硅基流动或智谱。',
      'zh-TW': '點右側前往 DeepSeek 開放平台登入 → 左側「API keys」新建並複製。官方為低價按量計費；想免費可先選 SiliconFlow 或智譜。',
      en: 'Sign in to DeepSeek Platform, then open "API keys" in the sidebar. Low-cost pay-as-you-go; choose SiliconFlow or Zhipu for free tiers.',
      ja: 'DeepSeek プラットフォームにログインし、左メニュー「API keys」から作成します。低コスト従量課金です。',
      ko: 'DeepSeek 플랫폼에 로그인한 뒤 왼쪽 "API keys"에서 발급하세요. 저렴한 종량제 API입니다.',
      es: 'Inicia sesión en DeepSeek Platform y abre "API keys" en el menú lateral. Pago por uso económico.',
    },
  },
  {
    id: 'gemini',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    origin: 'https://generativelanguage.googleapis.com/*',
    defaultModel: 'gemini-2.5-flash',
    presetModels: ['gemini-2.5-flash', 'gemini-2.5-flash-lite'],
    keyUrl: 'https://aistudio.google.com/',
    keyPlaceholder: 'AIza...',
    requiresKey: true,
    chinaDirect: false,
    isFreeFriendly: true,
    name: {
      'zh-CN': 'Google Gemini',
      'zh-TW': 'Google Gemini',
      en: 'Google Gemini',
      ja: 'Google Gemini',
      ko: 'Google Gemini',
      es: 'Google Gemini',
    },
    badge: {
      'zh-CN': '支持 Google 联网搜索 · 免费额度',
      'zh-TW': '支援 Google 聯網搜尋 · 免費額度',
      en: 'Google Search Grounding · Free Tier',
      ja: 'Google 検索連携 · 無料枠あり',
      ko: 'Google 검색 연동 · 무료 한도',
      es: 'Búsqueda Google · Nivel gratis',
    },
    guide: {
      'zh-CN': '点右侧用 Google 账号登录 AI Studio → 点左侧「Get API key」创建密钥。AI 问搜会自动启用 Gemini 原生 Google 全网联网搜索（需可访问 Google 的网络）。',
      'zh-TW': '點右側用 Google 帳號登入 AI Studio → 點左側「Get API key」建立金鑰。AI 問搜會自動啟用 Gemini 原生 Google 全網聯網搜尋。',
      en: 'Sign in to Google AI Studio, then click "Get API key" in the left sidebar. AI Search automatically enables Gemini Google Search Grounding for live web discovery.',
      ja: 'Google アカウントで AI Studio にログインし、左の「Get API key」からキーを作成します。AI 検索では Google 検索連携が自動で利用されます。',
      ko: 'Google 계정으로 AI Studio에 로그인한 뒤 왼쪽 "Get API key"에서 무료 키를 생성하세요. AI 검색에서 Google 실시간 웹 검색이 자동 연동됩니다.',
      es: 'Inicia sesión en Google AI Studio y pulsa "Get API key". La búsqueda IA activa automáticamente Google Search Grounding en vivo.',
    },
  },
  {
    id: 'openrouter',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    origin: 'https://openrouter.ai/*',
    defaultModel: 'openrouter/free',
    presetModels: ['openrouter/free', 'meta-llama/llama-3.3-70b-instruct:free'],
    keyUrl: 'https://openrouter.ai/',
    keyPlaceholder: 'sk-or-...',
    requiresKey: true,
    chinaDirect: false,
    isFreeFriendly: true,
    name: {
      'zh-CN': 'OpenRouter',
      'zh-TW': 'OpenRouter',
      en: 'OpenRouter',
      ja: 'OpenRouter',
      ko: 'OpenRouter',
      es: 'OpenRouter',
    },
    badge: {
      'zh-CN': '免费模型路由',
      'zh-TW': '免費模型路由',
      en: 'Free Model Router',
      ja: '無料モデル自動選択',
      ko: '무료 모델 라우터',
      es: 'Router gratuito',
    },
    guide: {
      'zh-CN': '点右侧登录 OpenRouter → 点右上角头像进入「Keys」创建密钥。默认 openrouter/free 会自动挑选可用免费模型。',
      'zh-TW': '點右側登入 OpenRouter → 點右上角頭像進入「Keys」建立金鑰。預設 openrouter/free 會自動切換可用免費模型。',
      en: 'Sign in to OpenRouter, open the top-right avatar menu -> "Keys" to create a key. Defaults to openrouter/free.',
      ja: 'OpenRouter にログイン後、右上のアイコンから「Keys」を開いて作成します。openrouter/free が無料モデルを自動選択します。',
      ko: 'OpenRouter에 로그인한 뒤 우측 상단 프로필 메뉴의 "Keys"에서 키를 생성하세요. 기본값은 openrouter/free입니다.',
      es: 'Inicia sesión en OpenRouter y ve al menú de tu avatar -> "Keys". Usa openrouter/free por defecto.',
    },
  },
  {
    id: 'groq',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    origin: 'https://api.groq.com/*',
    defaultModel: 'llama-3.3-70b-versatile',
    presetModels: ['llama-3.3-70b-versatile', 'qwen/qwen3-32b'],
    keyUrl: 'https://console.groq.com/',
    keyPlaceholder: 'gsk_...',
    requiresKey: true,
    chinaDirect: false,
    isFreeFriendly: true,
    name: {
      'zh-CN': 'Groq',
      'zh-TW': 'Groq',
      en: 'Groq',
      ja: 'Groq',
      ko: 'Groq',
      es: 'Groq',
    },
    badge: {
      'zh-CN': '极速免费额度',
      'zh-TW': '極速免費額度',
      en: 'Ultra-Fast Free Tier',
      ja: '超高速・無料枠あり',
      ko: '초고속 무료 한도',
      es: 'Ultra rápido · Gratis',
    },
    guide: {
      'zh-CN': '点右侧登录 Groq 控制台 → 点左侧「API Keys」创建密钥。速度极快、有免费额度（需海外网络）。',
      'zh-TW': '點右側登入 Groq 控制台 → 點左側「API Keys」建立金鑰。推論速度極快且有免費額度。',
      en: 'Sign in to Groq Console, then open "API Keys" in the left sidebar. Ultra-fast inference with a free tier.',
      ja: 'Groq コンソールにログインし、左メニューの「API Keys」から作成します。超高速で無料枠あり。',
      ko: 'Groq 콘솔에 로그인한 뒤 왼쪽 "API Keys"에서 키를 생성하세요. 응답이 매우 빠릅니다.',
      es: 'Inicia sesión en Groq Console y abre "API Keys" en el menú izquierdo. Inferencia ultrarrápida con nivel gratis.',
    },
  },
  {
    id: 'ollama',
    endpoint: 'http://localhost:11434/v1/chat/completions',
    origin: 'http://localhost/*',
    defaultModel: 'qwen2.5:7b',
    presetModels: ['qwen2.5:7b', 'deepseek-r1:7b'],
    keyUrl: 'https://ollama.com/download',
    keyPlaceholder: 'http://localhost:11434',
    requiresKey: false,
    chinaDirect: true,
    isFreeFriendly: true,
    name: {
      'zh-CN': '本地 Ollama',
      'zh-TW': '本機 Ollama',
      en: 'Local Ollama',
      ja: 'ローカル Ollama',
      ko: '로컬 Ollama',
      es: 'Ollama Local',
    },
    badge: {
      'zh-CN': '完全免费离线',
      'zh-TW': '完全免費離線',
      en: '100% Free & Offline',
      ja: '完全無料・オフライン',
      ko: '완전 무료 오프라인',
      es: '100% gratis y offline',
    },
    guide: {
      'zh-CN': '在你自己电脑运行开源模型（如 deepseek-r1:7b 或 qwen2.5:7b），无需 API Key、数据不出本机。',
      'zh-TW': '在你的電腦本機執行開源模型，不需 API Key，完全離線隱私安全。',
      en: 'Run open-source models like qwen2.5:7b or deepseek-r1:7b locally with zero API keys and full privacy.',
      ja: 'PC 上で qwen2.5:7b や deepseek-r1:7b を実行。API キー不要でオフライン対応。',
      ko: '내 PC에서 API 키 없이 qwen2.5:7b 또는 deepseek-r1:7b를 오프라인으로 실행합니다.',
      es: 'Ejecuta modelos locales como qwen2.5:7b o deepseek-r1:7b sin clave API y con privacidad total.',
    },
  },
];

export function getAIProviderMeta(id: BYOKConfig['provider']): AIProviderMeta {
  return AI_PROVIDERS.find((p) => p.id === id) || AI_PROVIDERS[0];
}
