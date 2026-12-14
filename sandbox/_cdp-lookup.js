const WebSocket = require('ws');
const http = require('http');
const { spawn } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');

const EDGE = path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe');
const URL_ = 'https://crabor.asia/register.html';
const Q = process.argv[2] || '0796438068';
const PORT = 9333;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-'));

const proc = spawn(EDGE, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--no-first-run',
  '--disable-extensions', '--remote-debugging-port=' + PORT,
  '--user-data-dir=' + profile, URL_,
], { stdio: 'ignore' });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const getJSON = p => new Promise((res, rej) => {
  http.get({ host: '127.0.0.1', port: PORT, path: p }, r => {
    let b = ''; r.on('data', d => b += d); r.on('end', () => { try { res(JSON.parse(b)); } catch (e) { rej(e); } });
  }).on('error', rej);
});

(async () => {
  let targets = null;
  for (let i = 0; i < 40; i++) {
    try { targets = await getJSON('/json/list'); if (targets.find(t => t.type === 'page' && t.url.includes('register.html'))) break; } catch (e) {}
    await sleep(500);
  }
  const t = targets && targets.find(t => t.type === 'page' && t.url.includes('register.html'));
  if (!t) { console.log('KHONG ket noi duoc trang'); proc.kill(); process.exit(1); }

  const ws = new WebSocket(t.webSocketDebuggerUrl, { perMessageDeflate: false });
  let id = 0;
  const pending = new Map();
  const events = [];

  ws.on('message', raw => {
    const m = JSON.parse(raw);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      events.push('EXCEPTION: ' + (d.exception && d.exception.description || d.text) +
        '  @dòng ' + d.lineNumber + ':' + d.columnNumber);
    }
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) {
      events.push(m.params.type.toUpperCase() + ': ' + m.params.args.map(a => a.value || a.description || a.type).join(' '));
    }
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') {
      events.push('LOG: ' + m.params.entry.text + '  ' + (m.params.entry.url || ''));
    }
    if (m.method === 'Network.responseReceived' && m.params.response.url.includes('/api/register/lookup')) {
      events.push('NET: ' + m.params.response.status + '  ' + m.params.response.url);
    }
    if (m.method === 'Network.loadingFailed') {
      events.push('NET-FAIL: ' + m.params.errorText + '  ' + (m.params.type || ''));
    }
  });

  const send = (method, params = {}) => new Promise(res => {
    const mid = ++id; pending.set(mid, res);
    ws.send(JSON.stringify({ id: mid, method, params }));
  });

  await new Promise(r => ws.on('open', r));
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send('Page.enable');
  await sleep(4000);

  events.length = 0;
  events.push('--- goi lookupProfile() truc tiep tren trang that ---');

  const r = await send('Runtime.evaluate', {
    expression: `(async () => {
      const inp = document.getElementById('lookupInput');
      const out = document.getElementById('lookupResult');
      if (!inp) return 'KHONG co #lookupInput';
      if (typeof lookupProfile !== 'function') return 'KHONG co ham lookupProfile';
      inp.value = ${JSON.stringify(Q)};
      try { await lookupProfile(); } catch (e) { return 'lookupProfile nem loi: ' + e.message + ' | ' + e.stack; }
      await new Promise(r => setTimeout(r, 800));
      return 'HIEN THI >> ' + (out.innerText || '(rong)');
    })()`,
    awaitPromise: true, returnByValue: true,
  });

  const val = r.result && r.result.result ? r.result.result.value : JSON.stringify(r.result);
  console.log(val);
  console.log('\n--- su kien console/network ---');
  if (!events.length) console.log('  (khong co loi nao)');
  else [...new Set(events)].forEach(e => console.log('  ' + e));

  ws.close(); proc.kill();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch (e) {}
  process.exit(0);
})().catch(e => { console.log('LOI: ' + e.message); proc.kill(); process.exit(1); });