import type { BYOKConfig } from '../types';
import { modelOrigins, localModelUrl } from '../core/services';

export async function callBYOKLLM(prompt: string, config: BYOKConfig): Promise<string | null> {
  if (!config.enabled || !(await chrome.permissions.contains({ origins: [modelOrigins[config.provider]] }))) return null;
  if (config.provider !== 'ollama' && !config.apiKey.trim()) return null;

  let endpoint = '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  let model = config.model.trim();

  if (config.provider === 'gemini') {
    endpoint = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    model = model || 'gemini-2.5-flash';
  } else if (config.provider === 'groq') {
    endpoint = 'https://api.groq.com/openai/v1/chat/completions';
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    model = model || 'llama-3.3-70b-versatile';
  } else if (config.provider === 'openrouter') {
    endpoint = 'https://openrouter.ai/api/v1/chat/completions';
    headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    headers['X-Title'] = 'GitHub Muggle';
    model = model || 'meta-llama/llama-3.3-70b-instruct:free';
  } else if (config.provider === 'ollama') {
    const local = localModelUrl(config.ollamaUrl);
    if (!local) return null;
    endpoint = local;
    model = model || 'qwen2.5:7b';
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST', redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(30000),
      headers,
      body: JSON.stringify({
        model,
        temperature: 0.3,
        messages: [
          {
            role: 'system',
            content:
              'You explain GitHub projects to complete non-programmers in clear, friendly everyday language. Always return valid JSON with keys: oneLiner (string), highlights (array of 3 short strings), howToStart (string).',
          },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content || null;
  } catch {
    return null;
  }
}

