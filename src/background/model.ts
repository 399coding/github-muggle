import type { BYOKConfig } from '../types';
import { getAIProviderMeta } from '../core/aiProviders';
import { modelOrigins, localModelUrl } from '../core/services';

function resolveRequest(config: BYOKConfig): {
  endpoint: string;
  headers: Record<string, string>;
  model: string;
} | null {
  if (config.provider !== 'ollama' && !config.apiKey.trim()) return null;

  const meta = getAIProviderMeta(config.provider);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let endpoint = meta.endpoint;
  const model = config.model.trim() || meta.defaultModel;

  if (config.provider === 'ollama') {
    const local = localModelUrl(config.ollamaUrl);
    if (!local) return null;
    endpoint = local;
  } else {
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    if (config.provider === 'openrouter') {
      headers['X-Title'] = 'GitHub Muggle';
    }
  }

  return { endpoint, headers, model };
}

function buildModelExtraParams(config: BYOKConfig, model: string): Record<string, unknown> {
  // Zhipu GLM-4.x models enable thinking mode by default, causing long waits or empty content.
  // Never send thinking:disabled to GLM-5+ models, which mandate thinking mode.
  if (config.provider === 'zhipu' && /^glm-4(?:\.|$|-)/i.test(model)) {
    return { thinking: { type: 'disabled' } };
  }
  return {};
}

async function extractHttpError(res: Response): Promise<string> {
  let detail = `HTTP ${res.status}`;
  try {
    const errBody = await res.json();
    const msg = errBody?.error?.message;
    if (typeof msg === 'string' && msg.trim()) {
      detail = `${detail}: ${msg.trim().slice(0, 80)}`;
    }
  } catch {
    // Ignore JSON parse failure
  }
  return detail;
}

export async function callBYOKLLMDetail(
  prompt: string,
  config: BYOKConfig
): Promise<{ ok: boolean; content?: string; error?: string }> {
  if (!config.enabled || !(await chrome.permissions.contains({ origins: [modelOrigins[config.provider]] }))) {
    return { ok: false, error: 'Permission not granted' };
  }
  const req = resolveRequest(config);
  if (!req) {
    return { ok: false, error: config.provider === 'ollama' ? 'Invalid Ollama URL' : 'Missing API Key' };
  }

  try {
    const res = await fetch(req.endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(30000),
      headers: req.headers,
      body: JSON.stringify({
        model: req.model,
        temperature: 0.3,
        ...buildModelExtraParams(config, req.model),
        messages: [
          {
            role: 'system',
            content:
              'You explain GitHub projects to complete non-programmers in ultra-concise, plain everyday language with zero developer jargon. NEVER leave untranslated English sentences when writing in another language. Always return ONLY valid JSON with keys: oneLiner (1 short sentence <= 40 chars saying what this is), plainAnalogy (1 vivid short analogy <= 30 chars), whoIsItFor (1 short sentence <= 30 chars), highlights (array of 3 ultra-short benefits <= 22 chars each), howToStart (1 concrete short sentence <= 35 chars), caveats (1 short gotcha <= 35 chars or empty string).',
          },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!res.ok) {
      return { ok: false, error: await extractHttpError(res) };
    }
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || '').trim();
    if (!content) {
      return { ok: false, error: 'Empty model response' };
    }
    return { ok: true, content };
  } catch {
    return { ok: false, error: 'Network error or timeout' };
  }
}

export async function callBYOKLLM(prompt: string, config: BYOKConfig): Promise<string | null> {
  const res = await callBYOKLLMDetail(prompt, config);
  return res.ok && res.content ? res.content : null;
}

export async function translateWithBYOKLLM(
  text: string,
  targetLangName: string,
  config: BYOKConfig
): Promise<{ ok: boolean; translated?: string; error?: string }> {
  if (!config.enabled || !(await chrome.permissions.contains({ origins: [modelOrigins[config.provider]] }))) {
    return { ok: false, error: 'Permission not granted' };
  }
  const req = resolveRequest(config);
  if (!req) {
    return { ok: false, error: config.provider === 'ollama' ? 'Invalid Ollama URL' : 'Missing API Key' };
  }

  try {
    const res = await fetch(req.endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(25000),
      headers: req.headers,
      body: JSON.stringify({
        model: req.model,
        temperature: 0.2,
        ...buildModelExtraParams(config, req.model),
        messages: [
          {
            role: 'system',
            content:
              'You are a precise translator. Translate the user text naturally into ' +
              targetLangName +
              '. Preserve line breaks. Keep the EXACT same number of lines as the input (one translated line per input line). Output ONLY the translated text without commentary or code fences.',
          },
          { role: 'user', content: text },
        ],
      }),
    });
    if (!res.ok) {
      return { ok: false, error: await extractHttpError(res) };
    }
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content || '');
    const translated = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!translated) {
      return { ok: false, error: 'Empty model response' };
    }
    return { ok: true, translated };
  } catch {
    return { ok: false, error: 'Network error or timeout' };
  }
}

export async function callGeminiWithGoogleSearch(
  systemPrompt: string,
  userPrompt: string,
  config: BYOKConfig
): Promise<{
  ok: boolean;
  content?: string;
  webGrounded?: boolean;
  sources?: Array<{ title: string; url: string }>;
  error?: string;
}> {
  if (
    !config.enabled ||
    config.provider !== 'gemini' ||
    !(await chrome.permissions.contains({ origins: [modelOrigins.gemini] }))
  ) {
    return { ok: false, error: 'Permission not granted' };
  }
  const key = config.apiKey.trim();
  if (!key) {
    return { ok: false, error: 'Missing API Key' };
  }
  const meta = getAIProviderMeta('gemini');
  const model = config.model.trim() || meta.defaultModel;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(30000),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': key,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
        tools: [{ google_search: {} }],
        generationConfig: { temperature: 0.25 },
      }),
    });
    if (!res.ok) {
      return { ok: false, error: await extractHttpError(res) };
    }
    const data = await res.json();
    const candidate = data?.candidates?.[0];
    const parts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];
    const raw = parts
      .map((p: { text?: unknown }) => (typeof p?.text === 'string' ? p.text : ''))
      .join('\n');
    const content = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!content) {
      return { ok: false, error: 'Empty model response' };
    }

    const rawChunks = Array.isArray(candidate?.groundingMetadata?.groundingChunks)
      ? candidate.groundingMetadata.groundingChunks
      : [];
    const sources: Array<{ title: string; url: string }> = [];
    const seenUrls = new Set<string>();
    for (const chunk of rawChunks) {
      const uri = typeof chunk?.web?.uri === 'string' ? chunk.web.uri.trim() : '';
      if (!uri.startsWith('https://') || seenUrls.has(uri)) continue;
      seenUrls.add(uri);
      const title =
        typeof chunk?.web?.title === 'string' && chunk.web.title.trim()
          ? chunk.web.title.trim().slice(0, 60)
          : uri;
      sources.push({ title, url: uri });
      if (sources.length >= 5) break;
    }

    const webQueries = Array.isArray(candidate?.groundingMetadata?.webSearchQueries)
      ? candidate.groundingMetadata.webSearchQueries
      : [];
    const webGrounded = sources.length > 0 || webQueries.length > 0;
    return { ok: true, content, webGrounded, sources };
  } catch {
    return { ok: false, error: 'Network error or timeout' };
  }
}

export async function callBYOKChatJson(
  systemPrompt: string,
  userPrompt: string,
  config: BYOKConfig,
  enableWebSearch = false
): Promise<{
  ok: boolean;
  content?: string;
  webGrounded?: boolean;
  sources?: Array<{ title: string; url: string }>;
  error?: string;
}> {
  if (!config.enabled || !(await chrome.permissions.contains({ origins: [modelOrigins[config.provider]] }))) {
    return { ok: false, error: 'Permission not granted' };
  }
  if (enableWebSearch && config.provider === 'gemini') {
    const grounded = await callGeminiWithGoogleSearch(systemPrompt, userPrompt, config);
    if (grounded.ok && grounded.content) {
      return grounded;
    }
  }
  const req = resolveRequest(config);
  if (!req) {
    return { ok: false, error: config.provider === 'ollama' ? 'Invalid Ollama URL' : 'Missing API Key' };
  }

  try {
    const res = await fetch(req.endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(30000),
      headers: req.headers,
      body: JSON.stringify({
        model: req.model,
        temperature: 0.25,
        ...buildModelExtraParams(config, req.model),
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      return { ok: false, error: await extractHttpError(res) };
    }
    const data = await res.json();
    const raw = String(data?.choices?.[0]?.message?.content || '');
    const content = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!content) {
      return { ok: false, error: 'Empty model response' };
    }
    return { ok: true, content };
  } catch {
    return { ok: false, error: 'Network error or timeout' };
  }
}

export async function testBYOKLLM(config: BYOKConfig): Promise<{ ok: boolean; reply?: string; error?: string }> {
  if (!config.enabled || !(await chrome.permissions.contains({ origins: [modelOrigins[config.provider]] }))) {
    return { ok: false, error: 'Permission not granted' };
  }
  const req = resolveRequest(config);
  if (!req) {
    return { ok: false, error: config.provider === 'ollama' ? 'Invalid Ollama URL' : 'Missing API Key' };
  }

  try {
    const res = await fetch(req.endpoint, {
      method: 'POST',
      redirect: 'error',
      credentials: 'omit',
      signal: AbortSignal.timeout(20000),
      headers: req.headers,
      body: JSON.stringify({
        model: req.model,
        temperature: 0,
        max_tokens: 64,
        ...buildModelExtraParams(config, req.model),
        messages: [{ role: 'user', content: 'Reply with OK only.' }],
      }),
    });
    if (!res.ok) {
      return { ok: false, error: await extractHttpError(res) };
    }
    const data = await res.json();
    const content = String(data?.choices?.[0]?.message?.content || 'OK').trim();
    return { ok: true, reply: content.slice(0, 40) };
  } catch {
    return { ok: false, error: 'Network error or timeout' };
  }
}
