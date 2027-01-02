import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

function worker(settings={}, granted=false) {
  const calls=[];
  let listener;
  const chrome={
    runtime:{onMessage:{addListener:fn=>{listener=fn}}},
    permissions:{contains:async()=>granted},
    storage:{local:{get:async()=>({muggle_settings_v1: settings})}}
  };
  vm.runInNewContext(readFileSync('dist/background.js','utf8'),{
    chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout,setTimeout,
    fetch:async(url,opt)=>{
      calls.push({url,opt});
      return {ok:true,status:200,json:async()=>url.includes('translate.googleapis.com') ? [[['Hola']]] : {choices:[{message:{content:'summary'}}]}};
    }
  });
  return {calls,send:message=>new Promise(resolve=>listener(message,{},resolve))};
}
test('Worker blocks translation unless setting AND permission are active',async()=>{
  for (const enabled of [true,false]) for(const grant of [true,false]){
    const w=worker({webTranslation:enabled},grant);
    const r=await w.send({type:'MUGGLE_FREE_TRANSLATE',text:'hello',targetLang:'es'});
    assert.equal(w.calls.length,enabled&&grant?1:0);assert.equal(r.ok,enabled&&grant);
  }
});
test('Fresh install with undefined settings defaults webTranslation to enabled',async()=>{
  const w=worker(undefined,true);
  const r=await w.send({type:'MUGGLE_FREE_TRANSLATE',text:'hello',targetLang:'es'});
  assert.equal(r.ok,true);
  assert.equal(w.calls.length,1);
});
test('Worker limits authenticated GitHub requests to supported HTTPS endpoints',async()=>{
  const w=worker({githubToken:'fixture'});
  for(const url of ['https://raw.githubusercontent.com/a/b','http://api.github.com/repos/a/b','https://api.github.com/user','https://example.org/repos/a/b']){
    assert.equal((await w.send({type:'MUGGLE_FETCH_GITHUB',url})).ok,false);
  }
  assert.equal(w.calls.length,0);
  await w.send({type:'MUGGLE_FETCH_GITHUB',url:'https://api.github.com/repos/a/b/releases/latest'});
  assert.equal(w.calls[0].opt.headers.Authorization,'Bearer fixture');
  assert.equal(w.calls[0].opt.credentials,'omit');assert.equal(w.calls[0].opt.redirect,'error');
});
test('Model requests require matching provider, explicit enablement and permission',async()=>{
  const byok={enabled:true,provider:'groq',apiKey:'fixture',model:'demo'};
  for(const grant of [false,true]){
    const w=worker({byok},grant);
    await w.send({type:'MUGGLE_SUMMARY',provider:'gemini',prompt:'test'});
    assert.equal(w.calls.length,0);
    await w.send({type:'MUGGLE_SUMMARY',provider:'groq',prompt:'test'});
    assert.equal(w.calls.length,grant?1:0);
    if(grant){assert.equal(new URL(w.calls[0].url).host,'api.groq.com');assert.equal(w.calls[0].opt.redirect,'error');}
  }
  const w=worker({byok:{...byok,enabled:false}},true);
  await w.send({type:'MUGGLE_SUMMARY',provider:'groq',prompt:'test'});assert.equal(w.calls.length,0);
});

test('New providers (siliconflow, zhipu, deepseek) enforce permissions and route strictly', async () => {
  const cases = [
    ['siliconflow', 'api.siliconflow.cn', 'deepseek-ai/DeepSeek-R1-Distill-Qwen-7B'],
    ['zhipu', 'open.bigmodel.cn', 'glm-4.7-flash'],
    ['deepseek', 'api.deepseek.com', 'deepseek-flash'],
  ];
  for (const [provider, expectedHost, model] of cases) {
    const byok = { enabled: true, provider, apiKey: 'fixture', model, ollamaUrl: '' };
    const blocked = worker({ byok }, false);
    assert.equal(await blocked.send({ type: 'MUGGLE_SUMMARY', provider, prompt: 'test' }), null);
    assert.equal(blocked.calls.length, 0);

    const allowed = worker({ byok }, true);
    const out = await allowed.send({ type: 'MUGGLE_SUMMARY', provider, prompt: 'test' });
    assert.equal(out, 'summary');
    assert.equal(allowed.calls.length, 1);
    assert.equal(new URL(allowed.calls[0].url).host, expectedHost);
    assert.equal(allowed.calls[0].opt.redirect, 'error');
    assert.equal(allowed.calls[0].opt.credentials, 'omit');
  }
});

test('MUGGLE_TEST_AI blocks when disabled/unpermitted and succeeds when permitted', async () => {
  const byok = { enabled: true, provider: 'siliconflow', apiKey: 'fixture', model: 'Qwen/Qwen2.5-7B-Instruct', ollamaUrl: '' };
  const unpermitted = worker({ byok }, false);
  assert.equal((await unpermitted.send({ type: 'MUGGLE_TEST_AI', provider: 'siliconflow' })).ok, false);
  assert.equal(unpermitted.calls.length, 0);

  const disabled = worker({ byok: { ...byok, enabled: false } }, true);
  assert.equal((await disabled.send({ type: 'MUGGLE_TEST_AI', provider: 'siliconflow' })).ok, false);
  assert.equal(disabled.calls.length, 0);

  const okWorker = worker({ byok }, true);
  const res = await okWorker.send({ type: 'MUGGLE_TEST_AI', provider: 'siliconflow' });
  assert.equal(res.ok, true);
  assert.equal(okWorker.calls.length, 1);
  assert.equal(new URL(okWorker.calls[0].url).host, 'api.siliconflow.cn');
});

test('MUGGLE_VERIFY_GITHUB_TOKEN checks only rate_limit and handles 200 and 401', async () => {
  function tokenWorker(status, body) {
    const calls = [];
    let listener;
    const chrome = {
      runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
      permissions: { contains: async () => true },
      storage: { local: { get: async () => ({ muggle_settings_v1: { githubToken: 'ghp_fixture' } }) } },
    };
    vm.runInNewContext(readFileSync('dist/background.js', 'utf8'), {
      chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout, setTimeout,
      fetch: async (url, opt) => {
        calls.push({ url, opt });
        return { ok: status >= 200 && status < 300, status, json: async () => body };
      },
    });
    return { calls, send: (msg) => new Promise((r) => listener(msg, {}, r)) };
  }

  const good = tokenWorker(200, { resources: { core: { limit: 5000, remaining: 4999 } } });
  const r1 = await good.send({ type: 'MUGGLE_VERIFY_GITHUB_TOKEN' });
  assert.equal(r1.ok, true);
  assert.equal(r1.limit, 5000);
  assert.equal(r1.remaining, 4999);
  assert.equal(good.calls[0].url, 'https://api.github.com/rate_limit');
  assert.equal(good.calls[0].opt.credentials, 'omit');
  assert.equal(good.calls[0].opt.redirect, 'error');

  const bad = tokenWorker(401, { message: 'Bad credentials' });
  const r2 = await bad.send({ type: 'MUGGLE_VERIFY_GITHUB_TOKEN' });
  assert.equal(r2.ok, false);
  assert.equal(r2.invalid, true);
});

test('MUGGLE_FETCH_README_DOC validates inputs and fetches rendered GitHub HTML strictly', async () => {
  const calls = [];
  let listener;
  const chrome = {
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({ muggle_settings_v1: {} }) } },
  };
  vm.runInNewContext(readFileSync('dist/background.js', 'utf8'), {
    chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout, setTimeout,
    fetch: async (url, opt) => {
      calls.push({ url, opt });
      return { ok: true, status: 200, text: async () => '<article class="markdown-body"><h1>你好</h1></article>' };
    },
  });
  const send = (msg) => new Promise((r) => listener(msg, {}, r));

  // Unsafe inputs blocked
  assert.equal((await send({ type: 'MUGGLE_FETCH_README_DOC', owner: 'a', repo: 'b', path: '../secret.md' })).ok, false);
  assert.equal((await send({ type: 'MUGGLE_FETCH_README_DOC', owner: 'a', repo: 'b', path: 'src/index.ts' })).ok, false);
  assert.equal((await send({ type: 'MUGGLE_FETCH_README_DOC', owner: 'a/b', repo: 'c', path: 'README.md' })).ok, false);
  assert.equal(calls.length, 0);

  // Valid localized README fetch
  const res = await send({ type: 'MUGGLE_FETCH_README_DOC', owner: 'ayangweb', repo: 'BongoCat', path: 'docs/README.zh-CN.md', ref: 'master' });
  assert.equal(res.ok, true);
  assert.ok(res.html.includes('你好'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/repos/ayangweb/BongoCat/contents/docs/README.zh-CN.md?ref=master');
  assert.equal(calls[0].opt.headers.Accept, 'application/vnd.github.html+json');
  assert.equal(calls[0].opt.credentials, 'omit');
  assert.equal(calls[0].opt.redirect, 'error');
});

test('Zhipu glm-4.7-flash disables thinking mode while glm-5 does not', async () => {
  const sendWith = async (model) => {
    const calls = [];
    let listener;
    const chrome = {
      runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
      permissions: { contains: async () => true },
      storage: { local: { get: async () => ({ muggle_settings_v1: { byok: { enabled: true, provider: 'zhipu', apiKey: 'fixture', model, ollamaUrl: '' } } }) } },
    };
    vm.runInNewContext(readFileSync('dist/background.js', 'utf8'), {
      chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout, setTimeout,
      fetch: async (url, opt) => {
        calls.push({ url, opt });
        return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '{"oneLiner":"ok"}' } }] }) };
      },
    });
    const send = (msg) => new Promise((r) => listener(msg, {}, r));
    await send({ type: 'MUGGLE_SUMMARY_DETAIL', provider: 'zhipu', prompt: 'hello' });
    return JSON.parse(calls[0].opt.body);
  };

  const glm4Body = await sendWith('glm-4.7-flash');
  assert.deepEqual(glm4Body.thinking, { type: 'disabled' });

  const glm5Body = await sendWith('glm-5');
  assert.equal(glm5Body.thinking, undefined);
});

test('MUGGLE_SUMMARY_DETAIL returns structured error on HTTP failure', async () => {
  let listener;
  const chrome = {
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({ muggle_settings_v1: { byok: { enabled: true, provider: 'siliconflow', apiKey: 'fixture', model: 'Qwen/Qwen2.5-7B-Instruct', ollamaUrl: '' } } }) } },
  };
  vm.runInNewContext(readFileSync('dist/background.js', 'utf8'), {
    chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout, setTimeout,
    fetch: async () => ({ ok: false, status: 429, json: async () => ({ error: { message: 'Rate limit exceeded' } }) }),
  });
  const res = await new Promise((r) => listener({ type: 'MUGGLE_SUMMARY_DETAIL', provider: 'siliconflow', prompt: 'test' }, {}, r));
  assert.equal(res.ok, false);
  assert.ok(res.error.includes('HTTP 429'));
  assert.ok(res.error.includes('Rate limit exceeded'));
});

test('MUGGLE_AI_TRANSLATE enforces permission, disables GLM-4 thinking, and strips <think> blocks', async () => {
  const byok = { enabled: true, provider: 'zhipu', apiKey: 'fixture', model: 'glm-4.7-flash', ollamaUrl: '' };

  const blocked = worker({ byok }, false);
  assert.equal((await blocked.send({ type: 'MUGGLE_AI_TRANSLATE', provider: 'zhipu', text: 'Hello', targetLangName: '简体中文' })).ok, false);
  assert.equal(blocked.calls.length, 0);

  const calls = [];
  let listener;
  const chrome = {
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({ muggle_settings_v1: { byok } }) } },
  };
  vm.runInNewContext(readFileSync('dist/background.js', 'utf8'), {
    chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout, setTimeout,
    fetch: async (url, opt) => {
      calls.push({ url, opt });
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '<think>translating</think>你好世界' } }] }) };
    },
  });
  const res = await new Promise((r) => listener({ type: 'MUGGLE_AI_TRANSLATE', provider: 'zhipu', text: 'Hello world', targetLangName: '简体中文' }, {}, r));
  assert.equal(res.ok, true);
  assert.equal(res.translated, '你好世界');
  assert.equal(calls[0].opt.redirect, 'error');
  assert.equal(calls[0].opt.credentials, 'omit');
  assert.deepEqual(JSON.parse(calls[0].opt.body).thinking, { type: 'disabled' });
});

test('Google Translate enters cooldown after network error to avoid repeated stalls', async () => {
  const calls = [];
  let listener;
  const chrome = {
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({ muggle_settings_v1: { webTranslation: true } }) } },
  };
  vm.runInNewContext(readFileSync('dist/background.js', 'utf8'), {
    chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout, setTimeout,
    fetch: async (url) => {
      calls.push(url);
      if (url.includes('translate.googleapis.com')) throw new Error('Network blocked');
      return { ok: true, status: 200, json: async () => ({ responseData: { translatedText: 'Hola' } }) };
    },
  });
  const send = (msg) => new Promise((r) => listener(msg, {}, r));

  await send({ type: 'MUGGLE_FREE_TRANSLATE', text: 'Hello', targetLang: 'es' });
  const googleFirst = calls.filter((u) => u.includes('translate.googleapis.com')).length;
  assert.equal(googleFirst, 1);

  await send({ type: 'MUGGLE_FREE_TRANSLATE', text: 'World', targetLang: 'es' });
  const googleSecond = calls.filter((u) => u.includes('translate.googleapis.com')).length;
  assert.equal(googleSecond, 1);
});

test('MUGGLE_AI_CHAT enforces permissions, disables GLM-4 thinking, and strips <think> blocks', async () => {
  const byok = { enabled: true, provider: 'zhipu', apiKey: 'fixture', model: 'glm-4.7-flash', ollamaUrl: '' };

  const blocked = worker({ byok }, false);
  assert.equal(
    (await blocked.send({ type: 'MUGGLE_AI_CHAT', provider: 'zhipu', systemPrompt: 'sys', userPrompt: 'hi' })).ok,
    false
  );
  assert.equal(blocked.calls.length, 0);

  const calls = [];
  let listener;
  const chrome = {
    runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
    permissions: { contains: async () => true },
    storage: { local: { get: async () => ({ muggle_settings_v1: { byok } }) } },
  };
  vm.runInNewContext(readFileSync('dist/background.js', 'utf8'), {
    chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout, setTimeout,
    fetch: async (url, opt) => {
      calls.push({ url, opt });
      return {
        ok: true,
        status: 200,
        json: async () => ({ choices: [{ message: { content: '<think>reasoning</think>{"queries":["web browser"]}' } }] }),
      };
    },
  });
  const res = await new Promise((r) =>
    listener({ type: 'MUGGLE_AI_CHAT', provider: 'zhipu', systemPrompt: 'sys', userPrompt: 'browser' }, {}, r)
  );
  assert.equal(res.ok, true);
  assert.equal(res.content, '{"queries":["web browser"]}');
  assert.equal(calls[0].opt.redirect, 'error');
  assert.equal(calls[0].opt.credentials, 'omit');
  assert.deepEqual(JSON.parse(calls[0].opt.body).thinking, { type: 'disabled' });
});

test('Gemini MUGGLE_AI_CHAT uses native google_search grounding and falls back on error', async () => {
  const byok = { enabled: true, provider: 'gemini', apiKey: 'AIzaFixture', model: 'gemini-2.5-flash', ollamaUrl: '' };

  const makeGeminiWorker = (nativeStatus) => {
    const calls = [];
    let listener;
    const chrome = {
      runtime: { onMessage: { addListener: (fn) => { listener = fn; } } },
      permissions: { contains: async () => true },
      storage: { local: { get: async () => ({ muggle_settings_v1: { byok } }) } },
    };
    vm.runInNewContext(readFileSync('dist/background.js', 'utf8'), {
      chrome, URL, AbortController, AbortSignal, TextEncoder, clearTimeout, setTimeout,
      fetch: async (url, opt) => {
        calls.push({ url, opt });
        if (url.includes(':generateContent')) {
          if (nativeStatus !== 200) {
            return { ok: false, status: nativeStatus, json: async () => ({ error: { message: 'quota' } }) };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              candidates: [{
                content: { parts: [{ text: '{"queries":["topic:web-browser"],"knownRepos":["zen-browser/desktop"]}' }] },
                groundingMetadata: {
                  webSearchQueries: ['best open source browser github'],
                  groundingChunks: [
                    { web: { uri: 'https://github.com/zen-browser/desktop', title: 'Zen Browser' } },
                    { web: { uri: 'http://insecure.example.com/', title: 'Skip' } },
                  ],
                },
              }],
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ choices: [{ message: { content: '{"queries":["fallback"]}' } }] }),
        };
      },
    });
    return {
      calls,
      send: (msg) => new Promise((r) => listener(msg, {}, r)),
    };
  };

  const wOk = makeGeminiWorker(200);
  const resOk = await wOk.send({
    type: 'MUGGLE_AI_CHAT',
    provider: 'gemini',
    systemPrompt: 'sys',
    userPrompt: 'browser',
    enableWebSearch: true,
  });
  assert.equal(resOk.ok, true);
  assert.equal(resOk.webGrounded, true);
  assert.equal(resOk.sources.length, 1);
  assert.equal(resOk.sources[0].title, 'Zen Browser');
  assert.equal(wOk.calls[0].url, 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
  assert.equal(wOk.calls[0].opt.headers['x-goog-api-key'], 'AIzaFixture');
  assert.deepEqual(JSON.parse(wOk.calls[0].opt.body).tools, [{ google_search: {} }]);
  assert.equal(wOk.calls[0].opt.redirect, 'error');
  assert.equal(wOk.calls[0].opt.credentials, 'omit');

  const wFb = makeGeminiWorker(429);
  const resFb = await wFb.send({
    type: 'MUGGLE_AI_CHAT',
    provider: 'gemini',
    systemPrompt: 'sys',
    userPrompt: 'browser',
    enableWebSearch: true,
  });
  assert.equal(resFb.ok, true);
  assert.equal(resFb.content, '{"queries":["fallback"]}');
  assert.equal(wFb.calls.length, 2);
});
