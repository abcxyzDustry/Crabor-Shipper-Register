// Test lớp "rate limit chặt + phát hiện bất thường" trên server sandbox thật.
//
// Nguyên tắc: test gọi HTTP thật vào server chạy với NODE_ENV=test, không
// giả lập lại logic trong file — giống bài học đã nêu ở test-security-hardening.
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PORT = 3991;
const SBX = 'crabor_guard';

require('dotenv').config({ path: path.join(ROOT, '.env') });

function req(method, p, body, headers, cookie) {
  return new Promise((resolve) => {
    let path_ = p;
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port: PORT, path: path_, method, timeout: 20000,
      headers: {
        ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}),
        ...(cookie ? { cookie } : {}),
        ...(headers || {}),
      },
    }, res => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        let j = null; try { j = JSON.parse(buf); } catch { j = { raw: String(buf).slice(0, 150) }; }
        const sc = res.headers['set-cookie'];
        resolve({ status: res.statusCode, body: j, cookie: sc ? sc.map(c => c.split(';')[0]).join('; ') : null });
      });
    });
    r.on('error', e => resolve({ status: 0, body: { error: e.message } }));
    r.on('timeout', () => { r.destroy(); resolve({ status: 0, body: { error: 'timeout' } }); });
    if (data) r.write(data);
    r.end();
  });
}

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { console.log(`  [PASS] ${name}`); pass++; }
  else { console.log(`  [FAIL] ${name}${extra ? ' — ' + extra : ''}`); fail++; }
}

(async () => {
  const env = { ...process.env, NODE_ENV: 'test', PORT: String(PORT), HOST: '127.0.0.1', SBX_DB: SBX };
  const p = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  p.stdout.on('data', d => log += d);
  p.stderr.on('data', d => log += d);

  for (let i = 0; i < 60; i++) {
    await new Promise(r => setTimeout(r, 1000));
    if (log.includes('server') && /\blisten|\b300|\b3991|ready|started/i.test(log)) break;
    const h = await req('GET', '/api/health');
    if (h.status === 200) break;
  }

  console.log('\n════ 1. RATE LIMIT CHẶT CHO ENDPOINT NHẠY CẢM ════');

  // admin-login: giới hạn 5 lần / 10 phút
  const rl = [];
  for (let i = 0; i < 8; i++) {
    rl.push(await req('POST', '/api/auth/admin-login', { username: 'x', password: 'y' }));
  }
  const codes = rl.map(r => r.status);
  console.log('  mã trả về: ' + codes.join(', '));
  check('admin-login bị chặn sau 5 lần', rl.filter(r => r.status === 429).length >= 1,
        'không có 429 nào');
  check('5 lần đầu chưa bị 429', rl[4].status !== 429, 'lần thứ 5 đã bị chặn');

  console.log('\n════ 2. VERIFY-OTP CHẶT ════');
  const otp = [];
  for (let i = 0; i < 13; i++) otp.push(await req('POST', '/api/auth/verify-otp', { phone: '0912345678', code: '000000' }));
  check('verify-otp bị chặn sau 10 lần', otp.filter(r => r.status === 429).length >= 1,
        'mã: ' + otp.map(r => r.status).join(','));

  console.log('\n════ 3. KHÔNG ĐỤNG VÀO ENDPOINT THƯỜNG ════');
  const okPages = [];
  for (let i = 0; i < 20; i++) okPages.push(await req('GET', '/api/health'));
  check('20 lần gọi /api/health vẫn 200 (không bị chặn nhầm)',
        okPages.every(r => r.status === 200), 'mã: ' + [...new Set(okPages.map(r => r.status))].join(','));

  console.log('\n════ 4. PHÁT HIỆN DÒ ID ════');
  // Dò id: nhiều id không tồn tại -> server 404/401
  for (let i = 0; i < 35; i++) {
    await req('GET', '/api/orders/' + 'a1b2c3d4e5f6' + String(i).padStart(4, '0'));
  }
  await new Promise(r => setTimeout(r, 500));
  check('server ghi nhận cảnh báo dò ID', /\[ANOMALY\] idProbe/.test(log),
        'chưa thấy dòng [ANOMALY] idProbe trong log');

  console.log('\n════ 5. PHÁT HIỆN QUÉT ENDPOINT ════');
  for (let i = 0; i < 45; i++) await req('GET', '/api/probe-path-' + i);
  await new Promise(r => setTimeout(r, 500));
  check('server ghi nhận cảnh báo quét endpoint', /\[ANOMALY\] distinctPaths/.test(log));

  console.log('\n════ 6. KHÔNG LỘ CẢNH BÁO RA NGOÀI ════');
  const leak = await req('GET', '/api/admin/security-alerts');
  check('security-alerts trả 403 khi thiếu app key', leak.status === 403, 'HTTP ' + leak.status);

  console.log('\n════ 7. TIN NHẬN LOG CHỈ BẮN 1 LẦN ════');
  const idHits = (log.match(/\[ANOMALY\] idProbe/g) || []).length;
  check('idProbe không log tràn mỗi request', idHits <= 2, 'so dong log = ' + idHits);

  console.log('\n════════════════════════════════════════════');
  console.log(`  PASS: ${pass}    FAIL: ${fail}`);
  if (fail) console.log('\n  CAN XEM LAI:\n' + (log.match(/\[ANOMALY\][^\n]*/g) || []).slice(0, 8).map(s => '    ' + s).join('\n'));

  p.kill();
  await new Promise(r => setTimeout(r, 800));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('  LOI:', e); process.exit(1); });