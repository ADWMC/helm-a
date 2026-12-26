// Browser regression (works with both `node tests/test_host_theme_browser.mjs` and `node --test`).
// Runs only against a local fixture server, never a user's app or task data.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, mkdtempSync, rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'sidecars/dashboard');

test('host theme browser regression (official preload, 32 checks)', { timeout: 120000 }, async () => {
const EDGE = process.env.HELM_TEST_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const SDK = process.env.HELM_TEST_PRELOAD || join(homedir(), '.gemini/antigravity/lib/node_modules/sidecar_sdk/preload.js');
assert.ok(existsSync(EDGE), 'Set HELM_TEST_BROWSER to an installed Chromium/Edge binary');
assert.ok(existsSync(SDK), 'Set HELM_TEST_PRELOAD to the official sidecar_sdk/preload.js');
const ARTIFACTS = process.env.HELM_TEST_SCREENSHOTS ? resolve(process.env.HELM_TEST_SCREENSHOTS) : null;
if (ARTIFACTS) mkdirSync(ARTIFACTS, { recursive: true });
const PROFILE = mkdtempSync(join(tmpdir(), 'helm-a-host-theme-'));

const fixtureBridge = `(() => {
  const state = { inject:true, doctrineSynced:true, hasDoctrineSource:true, guardEnabled:true, submitMode:'send', warnings:[], dataDir:'C:/sample/helm-a', draftPath:'C:/sample/helm-a/draft.md', taskCount:1, hasSidecar:true };
  window.sidecar = { conversationId:'fixture-conversation', ui:{setTabTitle(){}}, fetch:async(path,opts={}) => {
    const u = new URL(path,location.origin);
    let body = state;
    if(u.pathname==='/api/tasks') body={ok:true,items:[{id:'abcdef123456',token:'TASK:abcdef123456',preview:'检查表单校验与键盘操作。',size:48,mtimeMs:Date.now()}]};
    if(u.pathname==='/api/draft') body={ok:true,text:'检查当前改动的边界情况，并给出最小修复。',path:state.draftPath};
    if(u.pathname==='/api/star') body={starred:true,dismissed:false,device:{active:false}};
    if(u.pathname==='/api/update') body={updateAvailable:false,currentVersion:'0.1.0',latestVersion:'0.1.0'};
    if(u.pathname==='/api/session') body={ok:true,pojia:true};
    if(u.pathname==='/api/settings'){ Object.assign(state,JSON.parse(opts.body||'{}'));body=state; }
    if(u.pathname==='/api/task') body={ok:true,id:'abcdef123456',token:'TASK:abcdef123456',text:'检查表单校验与键盘操作。'};
    return new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
  }};
  try {localStorage.setItem('helm-a-lang','zh');}catch{}
})();`;

const hostHTML = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#121214}iframe{display:block;width:100%;height:100%;border:0}</style>
<iframe title="Sidecar test" id="frame"></iframe><script>
const frame=document.getElementById('frame');
window.pushTheme=(mode,kind='color')=>{
  const light=mode==='light';
  const colors=kind==='channels'
    ? {'--background':light?'0 0% 98%':'240 6% 7%','--foreground':light?'240 5% 10%':'240 5% 93%'}
    : {'--background':light?'#fafafa':'#121214','--foreground':light?'#202024':'#ededf0'};
  frame.contentWindow.postMessage({type:'theme-change',payload:{theme:mode,themeType:mode,cssVariables:colors}},location.origin);
};
frame.onload=()=>window.pushTheme(new URLSearchParams(location.search).get('host')||'dark');
frame.src=new URLSearchParams(location.search).get('view')==='full'?'/full':'/';
</script>`;

const server = createServer((req,res) => {
  const url = new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/host') {res.setHeader('Content-Type','text/html');res.end(hostHTML);return;}
  if(url.pathname==='/fixture.js') {res.setHeader('Content-Type','application/javascript');res.end(fixtureBridge);return;}
  if(url.pathname==='/preload.js'){res.setHeader('Content-Type','application/javascript');res.end(readFileSync(SDK));return;}
  let file = url.pathname==='/'?'index.html':url.pathname==='/full'?'full.html':url.pathname.slice(1);
  if(!['index.html','full.html','styles.css','app.js','full.js','i18n.js','theme.js','social.js'].includes(file) || !existsSync(join(WEB,file))) {res.statusCode=404;res.end();return;}
  let content = readFileSync(join(WEB,file),'utf8');
  if(file.endsWith('.html')) content=content.replace('<script src="/i18n.js"></script>','<script src="/fixture.js"></script><script src="/i18n.js"></script>');
  res.setHeader('Content-Type',file.endsWith('.css')?'text/css':file.endsWith('.js')?'application/javascript':'text/html');
  res.end(content);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser=spawn(EDGE,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${PROFILE}`,'--no-first-run','--disable-gpu','--disable-background-timer-throttling','about:blank'],{stdio:'ignore'});
let ws;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
try {
  let debug;
  for(let i=0;i<80;i++) {
    // Newer Edge (159+) launcher may exit with code 0 while the browser child writes DevToolsActivePort.
    const f=join(PROFILE,'DevToolsActivePort');
    if(existsSync(f)){debug=readFileSync(f,'utf8').trim().split('\n')[0];break;}
    await sleep(100);
  }
  assert.ok(debug,'Browser debugging endpoint did not start');
  const tabs=await (await fetch(`http://127.0.0.1:${debug}/json/list`)).json();
  ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);
  await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
  let seq=0;
  const pending=new Map();
  const exceptions=[];
  ws.addEventListener('message',e=>{
    const d=JSON.parse(e.data);
    if(d.id&&pending.has(d.id)){const p=pending.get(d.id);pending.delete(d.id);d.error?p.reject(Error(d.error.message)):p.resolve(d.result);}
    if(d.method==='Runtime.exceptionThrown') exceptions.push(d.params.exceptionDetails.text);
  });
  const call=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++seq;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error(`Timeout ${method}`));},10000);
    pending.set(id,{resolve:r=>{clearTimeout(timer);resolve(r);},reject:e=>{clearTimeout(timer);reject(e);}});
    ws.send(JSON.stringify({id,method,params}));
  });
  const evaluate=async(expression)=>{
    const d=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    assert.ok(!d.exceptionDetails,JSON.stringify(d.exceptionDetails));
    return d.result.value;
  };
  await call('Page.enable');await call('Runtime.enable');
  const snapshot=`(() => {
    const d=document.getElementById('frame').contentDocument;
    const css=e=>getComputedStyle(e);
    const cv=d.createElement('canvas');cv.width=cv.height=1;
    const ctx=cv.getContext('2d');
    const rgb=s=>{ctx.clearRect(0,0,1,1);ctx.fillStyle=s;ctx.fillRect(0,0,1,1);return Array.from(ctx.getImageData(0,0,1,1).data).slice(0,3);};
    const lum=c=>{const x=c.map(v=>{v/=255;return v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;});return .2126*x[0]+.7152*x[1]+.0722*x[2];};
    const bg=rgb(css(d.body).backgroundColor);
    const fg=rgb(css(d.body).color);
    const field=d.querySelector('.editor');
    const fieldBg=field?rgb(css(field).backgroundColor):bg;
    const opaqueField=field&&css(field).backgroundColor!=='rgba(0, 0, 0, 0)';
    return {
      bg,fg,lum:lum(bg),fieldLum:opaqueField?lum(fieldBg):lum(bg),
      contrast:(Math.max(lum(bg),lum(fg))+.05)/(Math.min(lum(bg),lum(fg))+.05),
      overflow:d.documentElement.scrollWidth>d.documentElement.clientWidth+1,
      mode:d.documentElement.dataset.theme,
      gradients:[...d.querySelectorAll('main *')].filter(e=>css(e).backgroundImage.includes('gradient')).length,
      shadows:[...d.querySelectorAll('.card,.brand-mark,.task-item')].filter(e=>css(e).boxShadow!=='none').length,
      renderedTasks:d.querySelectorAll('.task-item').length,
      rawStatus:d.getElementById('status-badge')?.textContent,
      settings:[...d.querySelectorAll('details')].map(e=>e.open)
    };
  })()`;
  let count=0;
  for(const view of ['full','compact']) {
    for(const os of ['light','dark']) {
      await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:os}]});
      await call('Emulation.setDeviceMetricsOverride',{width:640,height:980,deviceScaleFactor:1,mobile:false});
      await call('Page.navigate',{url:`${origin}/host?view=${view}&host=dark`});
      await sleep(750);
      for(const host of ['dark','light','dark']) {
        await evaluate(`window.pushTheme('${host}')`);await sleep(100);
        const s=await evaluate(snapshot);
        assert.ok(host==='dark'?s.lum<.12:s.lum>.7,`${view}/${os}/${host} body ${JSON.stringify(s)}`);
        assert.ok(Math.abs(s.fieldLum-s.lum)<.16,`${view}/${os}/${host} field mismatch ${JSON.stringify(s)}`);
        assert.ok(s.contrast>=4.5,`Text contrast ${s.contrast}`);
        assert.equal(s.gradients,0,'Decorative gradients remain');
        assert.equal(s.shadows,0,'Decorative card shadows remain');
        assert.equal(s.overflow,false,'Unexpected horizontal overflow');
        count++;
        if(ARTIFACTS&&os==='light') {
          const shot=await call('Page.captureScreenshot',{format:'png'});
          writeFileSync(join(ARTIFACTS,`${view}-${host}.png`),Buffer.from(shot.data,'base64'));
        }
        if(view==='full') {
          assert.equal(s.renderedTasks,1,'History should remain functional');
          assert.ok(s.settings.length>=2&&s.settings.every(v=>!v),'Settings and diagnostics must start collapsed');
          assert.ok(!s.rawStatus,'Management view must not claim the active conversation is ready');
        }
      }
      await evaluate(`window.pushTheme('light','channels')`);await sleep(100);
      const ch=await evaluate(snapshot);
      assert.ok(ch.lum>.7&&ch.contrast>=4.5,`HSL channel payload ${JSON.stringify(ch)}`);count++;
      await evaluate(`window.pushTheme('dark','channels')`);await sleep(100);
      const darkChannels=await evaluate(snapshot);
      assert.ok(darkChannels.lum<.12&&darkChannels.contrast>=4.5,`Dark HSL channels ${JSON.stringify(darkChannels)}`);count++;
      for(const width of [320,440,1100]) {
        await call('Emulation.setDeviceMetricsOverride',{width,height:980,deviceScaleFactor:1,mobile:false});await sleep(100);
        const s=await evaluate(snapshot);
        assert.equal(s.overflow,false,`${view}/${os} overflow ${width}`);count++;
      }
      console.log(`PASS ${view}: OS=${os}, host light/dark switches, raw/HSL tokens and 320/440/1100 widths`);
    }
  }
  assert.deepEqual(exceptions,[],'Browser raised uncaught JS exceptions');
  console.log(`PASS ${count} host-theme browser checks; official SDK preload enabled; no app/task data touched`);
} finally {
  if (process.platform === 'win32') {
    const ps = spawn('powershell', ['-NoProfile', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Where-Object { $_.CommandLine -like '*' + $env:HELM_TEST_PROFILE_NAME + '*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }"
    ], { stdio: 'ignore', env: { ...process.env, HELM_TEST_PROFILE_NAME: basename(PROFILE) } });
    await new Promise(r => { ps.once('exit', r); ps.once('error', r); });
  } else {
    try { browser.kill('SIGKILL'); } catch {}
  }
  try { ws?.close(); } catch {}
  try { browser.kill(); } catch {}
  await new Promise(r=>server.close(r));
  for(let i=0;i<20;i++) {
    try{rmSync(PROFILE,{recursive:true,force:true});break;}catch{await sleep(150);}
  }
}
});
