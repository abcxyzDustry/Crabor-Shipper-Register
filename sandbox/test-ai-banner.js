// ============================================================================
//  KIỂM THỬ /api/admin/ai/banner-image
//
//  Chạy một server riêng ở cổng 3998 trên database crabor_sbx (KHÔNG chạm
//  production). Kiểm tra: chặn đúng khi thiếu quyền, chặn input rác, và gọi
//  thật Puter một lần để chắc chắn đường đi đúng.
// ============================================================================
require('dotenv').config();
const { spawn } = require('child_process');
const path = require('path');

const PORT = 3998;
const base = `http://127.0.0.1:${PORT}`;
const ADMIN_KEY = 'sandbox-app-key-rieng';
const ADMIN_USER = 'sbxadmin';
const ADMIN_PASS = 'SbX@2026!';

let pass = 0, fail = 0;
const ok = (t, d = '') => { pass++; console.log(`  [PASS] ${t}${d ? '  — ' + d : ''}`); };
const bad = (t, d = '') => { fail++; console.log(`  [FAIL] ${t}${d ? '  — ' + d : ''}`); };

async function req(m, u, { body, headers, cookie } = {}) {
  const h = { 'Content-Type': 'application/json', ...(headers || {}) };
  if (cookie) h.Cookie = cookie;
  try {
    const r = await fetch(base + u, { method: m, headers: h, body: body ? JSON.stringify(body) : undefined });
    const setC = r.headers.get('set-cookie');
    const txt = await r.text();
    let j = null; try { j = JSON.parse(txt); } catch (_) {}
    return { status: r.status, body: j, raw: txt, cookie: setC ? setC.split(';')[0] : null };
  } catch (e) {
    return { status: 0, body: null, raw: String(e.message || e), cookie: null };
  }
}

(async () => {
  console.log('=== KIỂM THỬ /api/admin/ai/banner-image ===\n');

  // QUAN TRỌNG: đổi tên database sang crabor_sbx để không bao giờ chạm production
  const sbxUri = process.env.MONGODB_URI.replace(/\/([^/?]*)([?]|$)/, '/crabor_sbx$2');
  const env = {
    ...process.env, NODE_ENV: 'test', PORT: String(PORT), HOST: '127.0.0.1',
    SESSION_COOKIE_SECURE: '0', REQUIRE_PREAUTH: '0', ADMIN_APP_KEY: ADMIN_KEY,
    MONGODB_URI: sbxUri, AUTO_APPROVE_BOT: '0',
  };
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')],
    { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  srv.stdout.on('data', d => { out += d.toString(); });
  srv.stderr.on('data', d => { out += d.toString(); });

  let up = false;
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const h = await req('GET', '/api/health');
    if (h.status === 200) { up = true; break; }
  }
  if (!up) {
    console.log('  [FAIL] server sandbox khong len. Log server:');
    console.log(out.split('\n').slice(-16).map(l => '        ' + l).join('\n'));
    srv.kill(); process.exit(1);
  }
  ok('server sandbox len', `cổng ${PORT} · db crabor_sbx`);

  try {
    // 1. Thiếu app key
    let r = await req('POST', '/api/admin/ai/banner-image', { body: { prompt: 'x' } });
    if (r.status === 401 || r.status === 403) ok('thiếu app key bị chặn', `HTTP ${r.status}`);
    else bad('thiếu app key lọt', `HTTP ${r.status}`);

    // 2. Có app key nhưng chưa đăng nhập
    r = await req('POST', '/api/admin/ai/banner-image', { body: { prompt: 'x' }, headers: { 'x-app-key': ADMIN_KEY } });
    if (r.status === 401 || r.status === 403) ok('chưa đăng nhập admin bị chặn', `HTTP ${r.status}`);
    else bad('chưa đăng nhập lọt', `HTTP ${r.status}`);

    // 3. Tạo admin trong DB sandbox rồi đăng nhập
    const { MongoClient } = require('mongodb');
    const bcrypt = require('bcryptjs');
    const cli = await MongoClient.connect(sbxUri, { dbName: 'crabor_sbx' });
    await cli.db('crabor_sbx').collection('admins').deleteMany({ username: ADMIN_USER });
    await cli.db('crabor_sbx').collection('admins').insertOne({
      username: ADMIN_USER, password: bcrypt.hashSync(ADMIN_PASS, 10),
      role: 'superadmin', createdAt: new Date(),
    });
    await cli.close();

    const login = await req('POST', '/api/auth/admin-login',
      { body: { username: ADMIN_USER, password: ADMIN_PASS }, headers: { 'x-app-key': ADMIN_KEY } });
    const cookie = login.cookie;
    if (cookie) ok('đăng nhập admin', login.body?.admin?.username || '');
    else bad('đăng nhập admin lỗi', login.raw.slice(0, 140));

    const H = { 'x-app-key': ADMIN_KEY };

    // 4. Trạng thái cấu hình token
    const st = await req('GET', '/api/admin/ai/status', { headers: H, cookie });
    if (st.status === 200) ok('GET /api/admin/ai/status', `token đã cấu hình=${st.body.tokens} · sẵn sàng=${st.body.ready}`);
    else bad('ai/status lỗi', `HTTP ${st.status}`);

    // 5. Input rác
    r = await req('POST', '/api/admin/ai/banner-image', { body: {}, headers: H, cookie });
    if (r.status === 400) ok('thiếu prompt → 400', r.body?.message || '');
    else bad('thiếu prompt không bị chặn', `HTTP ${r.status}`);

    r = await req('POST', '/api/admin/ai/banner-image', { body: { prompt: 'a'.repeat(5000) }, headers: H, cookie });
    if (r.status === 400) ok('prompt quá dài → 400', r.body?.message || '');
    else bad('prompt quá dài không bị chặn', `HTTP ${r.status}`);

    // 6. Gọi thật Puter (tốn quota — chỉ 1 lần)
    if (st.body?.ready) {
      r = await req('POST', '/api/admin/ai/banner-image', {
        body: { prompt: 'Flat vector promo banner for a food delivery app, coral and cream colours, no text' },
        headers: H, cookie });
      const img = r.body?.image;
      if (r.status === 200 && typeof img === 'string' && img.startsWith('data:image/') && img.length > 5000)
        ok('sinh ảnh thật qua Puter', `HTTP 200 · ${Math.round(img.length / 1024)}KB base64 · ${img.slice(0, 22)}…`);
      else bad('sinh ảnh lỗi', `HTTP ${r.status} · ${(r.body?.message || r.raw).slice(0, 150)}`);
    } else {
      console.log('  [BỎ QUA] chưa có PUTER_TOKENS trong .env nên không gọi thật');
    }
  } finally {
    srv.kill();
    await new Promise(r => setTimeout(r, 1500));
  }

  console.log(`\n  PASS: ${pass}  FAIL: ${fail}`);
  process.exit(fail ? 1 : 0);
})();