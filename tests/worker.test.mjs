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
