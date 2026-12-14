#!/usr/bin/env node
/* eslint-disable no-console */
/* ============================================================================
 * SANDBOX TÀI CHÍNH — test đầu-cuối toàn bộ API tài chính
 *
 * Chạy MỘT server riêng ở cổng 3999, trỏ MONGODB_URI sang database `crabor_sbx`
 * trên cùng cluster Atlas. Database production `crabor` không bị đụng.
 *
 * Chạy:  node -r dotenv/config sandbox/finance-sandbox.js
 * ==========================================================================*/
'use strict';
const { spawn } = require('child_process');
const { loginViaEmailOtp } = require('./_otp-login');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');

const ROOT = path.resolve(__dirname, '..');
// Nạp .env theo ĐƯỜNG DẪN TUYỆT ĐỐI. dotenv mặc định đọc ./.env theo cwd,
// mà cwd lúc chạy script có thể là thư mục khác → MONGODB_URI undefined.
require('dotenv').config({ path: path.join(ROOT, '.env') });
const SBX = 'crabor_sbx';
const PORT = 3999;
const PW = 'Test@12345';
// Secret webhook riêng cho sandbox. Server sandbox được đặt lại đúng secret
// này nên test ký thật, đúng cách SePay gửi — không bypass xác thực.
const SBX_SEPAY_SECRET = 'sandbox-sepay-webhook-secret';

let pass = 0, fail = 0;
const failures = [];
const log = s => console.log(s);
const ok = (n, d = '') => { pass++; log(`  [PASS] ${n}${d ? '  — ' + d : ''}`); };
const bad = (n, d = '') => { fail++; failures.push(`${n} — ${d}`); log(`  [FAIL] ${n}${d ? '  — ' + d : ''}`); };
const section = t => log(`\n${'='.repeat(74)}\n${t}\n${'='.repeat(74)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const vnd = n => (n || 0).toLocaleString('vi-VN') + 'đ';

function req(method, p, { body, cookie, headers } = {}) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port: PORT, path: p, method, timeout: 30000,
      headers: {
        'content-type': 'application/json',
        ...(data ? { 'content-length': Buffer.byteLength(data) } : {}),
        ...(cookie ? { cookie } : {}),
        ...(headers || {}),
      },
    }, res => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        let j = null;
        try { j = JSON.parse(buf); } catch { j = { raw: buf.slice(0, 200) }; }
        const sc = res.headers['set-cookie'];
        resolve({ status: res.statusCode, body: j,
          cookie: sc ? sc.map(c => c.split(';')[0]).join('; ') : null });
      });
    });
    r.on('error', e => resolve({ status: 0, body: { error: e.message } }));
    r.on('timeout', () => { r.destroy(); resolve({ status: 0, body: { error: 'timeout' } }); });
    if (data) r.write(data);
    r.end();
  });
}

const sbxUri = () => process.env.MONGODB_URI.replace(/\/([^/?]*)([?]|$)/, '/' + SBX + '$2');

async function resetAndSeed() {
  const cli = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db = cli.db(SBX);
  const cols = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name);
  for (const c of cols) await db.collection(c).deleteMany({});

  const hash = bcrypt.hashSync(PW, 10);
  const ids = {
    user: new ObjectId(), shipper: new ObjectId(),
    p1: new ObjectId(), p2: new ObjectId(), admin: new ObjectId(),
  };
  await db.collection('users').insertOne({
    _id: ids.user, phone: '0900000001', email: 'sbx@crabor.asia', fullName: 'SBX Khach',
    password: hash, walletBalance: 500000, totalSpent: 10000000, trustScore: 90,
    bnplActivationStatus: 'approved', bnplLimitLevel: 3, bnplOnTimePaid: 500000, loyaltyPts: 0,
  });
  await db.collection('shippers').insertOne({
    _id: ids.shipper, phone: '0900000002', email: 'sbxship@crabor.asia',
    fullName: 'SBX Shipper', password: hash, walletBalance: 500000,
  });
  // hai quan cung so dien thoai -> dung co che vi GOP
  await db.collection('food_partners').insertOne({
    _id: ids.p1, phone: '0900000003', email: 'p1@crabor.asia', fullName: 'Quan A',
    password: hash, walletBalance: 300000,
  });
  await db.collection('giatla_partners').insertOne({
    _id: ids.p2, phone: '0900000003', email: 'p2@crabor.asia', fullName: 'Quan B',
    password: hash, walletBalance: 200000,
  });
  await db.collection('admins').insertOne({
    _id: ids.admin, username: 'sbxadmin', password: hash, role: 'superadmin',
  });
  await cli.close();
  // Ghi 1 dòng ledger "số dư mở đầu" cho mỗi ví đã seed.
  // Nếu không, TEST 6 sẽ báo lệch ngay từ đầu dù mọi API đều đúng — vì số
  // dư seed được đặt thẳng bằng updateOne chứ không đi qua WalletTx.
  const cli2 = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db2 = cli2.db(SBX);
  const seedW = [
    ['users', ids.user, 'user', 500000],
    ['shippers', ids.shipper, 'shipper', 500000],
    ['food_partners', ids.p1, 'partner', 300000],
    ['giatla_partners', ids.p2, 'partner', 200000],
  ];
  for (const [col, id, ownerType, amount] of seedW) {
    await db2.collection('wallettxes').insertOne({
      ownerId: id, ownerType, type: 'credit', amount,
      balance: amount, ref: 'OPENING_BALANCE',
      note: 'So du mo dau (du an seed)', createdAt: new Date(), updatedAt: new Date(),
    });
  }
  await cli2.close();
  return {
    user: String(ids.user), shipper: String(ids.shipper),
    p1: String(ids.p1), p2: String(ids.p2), admin: String(ids.admin),
  };
}

function startServer() {
  const env = { ...process.env };
  env.NODE_ENV = 'test'; env.PORT = String(PORT); env.HOST = '127.0.0.1';
  env.MONGODB_URI = sbxUri();
  env.RESEND_API_KEY = ''; env.SMTP_USER = ''; env.SMTP_PASS = ''; env.OTP_DEBUG_LOG = '';
  env.REQUIRE_PREAUTH = '0';   // tắt lớp OTP để test được logic tiền
  env.SEPAY_WEBHOOK_SECRET = SBX_SEPAY_SECRET;
  env.SEPAY_API_TOKEN = '';  // tắt polling để test chỉ đi qua webhook
  env.SEPAY_WEBHOOK_API_KEY = '';
  env.TRUST_PROXY_HOPS = '0'; env.SESSION_COOKIE_SECURE = '0';
  env.SESSION_SECRET = 'sandbox-secret-rieng-co-production-khong-anh-huong';
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', d => {
    const s = d.toString();
    if (/\[DB\]|listening|connected|POOLDBG/i.test(s))
      s.trim().split('\n').forEach(l => log('    [srv] ' + l.slice(0, 200)));
  });
  p.stderr.on('data', d => {
    const s = d.toString();
    if (/error|Error/i.test(s)) log('    [srv!] ' + s.trim().split('\n')[0].slice(0, 130));
  });
  return p;
}

async function waitReady(ms = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if ((await req('GET', '/api/health')).status === 200) return true;
    await sleep(2000);
  }
  return false;
}

// ── Gửi webhook SePay THẬT, có chữ ký đúng chuẩn verifySePayWebhook() ──
// Server ký HMAC-SHA256(`${timestamp}.${rawBody}`) rồi gửi kèm 2 header.
// Gửi thiếu/sai chữ ký sẽ bị 401 — đó cũng là 1 test cần phải đạt.
function postSePayWebhook(bodyObj) {
  const raw = JSON.stringify(bodyObj);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = 'sha256=' + crypto.createHmac('sha256', SBX_SEPAY_SECRET)
    .update(`${ts}.${raw}`).digest('hex');
  return new Promise((resolve) => {
    const r = http.request({
      host: '127.0.0.1', port: PORT, path: '/api/webhook/sepay', method: 'POST',
      timeout: 30000,
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(raw),
        'x-sepay-timestamp': ts,
        'x-sepay-signature': sig,
      },
    }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve({ status: res.statusCode, body: b })); });
    r.on('error', e => resolve({ status: 0, body: e.message }));
    r.write(raw); r.end();
  });
}

// ── Gửi webhook KHÔNG có chữ ký — phải bị chặn 401 ──
function postSePayWebhookUnsigned(bodyObj) {
  const raw = JSON.stringify(bodyObj);
  return new Promise((resolve) => {
    const r = http.request({
      host: '127.0.0.1', port: PORT, path: '/api/webhook/sepay', method: 'POST',
      timeout: 15000,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(raw) },
    }, res => { let b = ''; res.on('data', c => b += c); res.on('end', () => resolve({ status: res.statusCode, body: b })); });
    r.on('error', e => resolve({ status: 0, body: e.message }));
    r.write(raw); r.end();
  });
}

// ── Phiên đăng nhập THẬT qua API (không giả mạo cookie).
//    express-session tự trả cookie qua header Set-Cookie nên ta lấy luôn.
//    Partner/shipper cần OTP nên sandbox bật REQUIRE_PREAUTH=0 (đã test lớp OTP
//    riêng ở production trước đó; test này chỉ kiểm tra logic tiền).
async function loginCustomer() {
  return loginViaEmailOtp(req, '0900000001');
}
async function loginPartner() {
  const r = await req('POST', '/api/partner/login', { body: { phone: '0900000003', password: PW } });
  if (!r.cookie) throw new Error('đăng nhập partner không trả cookie: ' + JSON.stringify(r.body));
  return r.cookie;
}
function adminHeaders() {
  const h = {};
  if (process.env.ADMIN_APP_KEY)   h['x-app-key']   = process.env.ADMIN_APP_KEY;
  if (process.env.ADMIN_SECRET_KEY) h['x-admin-key'] = process.env.ADMIN_SECRET_KEY;
  return h;
}

async function main() {
  section('SANDBOX TÀI CHÍNH — crabor_sbx @ cổng ' + PORT);
  log('  Database production (crabor) KHÔNG bị đụng.\n');

  log('[1] Dọn + seed database sandbox...');
  const ids = await resetAndSeed();
  log('    xong: user=' + ids.user + '\n');

  log('[2] Khởi động server sandbox...');
  const srv = startServer();
  if (!await waitReady()) { bad('server sandbox không khởi động'); srv.kill(); process.exit(1); }
  ok('server sandbox sẵn sàng');

  const cli = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db = cli.db(SBX);
  const U = new ObjectId(ids.user), S = new ObjectId(ids.shipper);
  const P1 = new ObjectId(ids.p1), P2 = new ObjectId(ids.p2);
  // _id trong Mongo là ObjectId — phải truyền ObjectId, truyền string sẽ
  // không match document nào và âm thầm trả 0 (dễ gây kết luận sai).
  const balOf = async (col, id) => {
    const d = await db.collection(col).findOne({ _id: new ObjectId(String(id)) });
    return d?.walletBalance ?? 0;
  };

  try {
    // ──────────────────────────────────────────────────────────────
    section('TEST 1 — RÚT 3 LẦN SONG SONG, số dư 500.000đ');
    // Số dư lấy đúng từ lúc seed, KHÔNG set tay — để TEST 6 đối soát luôn đúng.
    const cUser = await loginCustomer();
    log('    phiên customer: OK');

    const payload = { amount: 500000, bankName: 'TestBank', accountNo: '123456', accountName: 'Nguyen Van A' };
    const r = await Promise.all([1, 2, 3].map(() =>
      req('POST', '/api/wallet/withdraw', { body: payload, cookie: cUser })));
    r.forEach((x, i) => log(`      #${i + 1}: HTTP ${x.status}  ${String(x.body.message || x.body.error || '').slice(0, 70)}`));
    const s200 = r.filter(x => x.status === 200).length;
    const after1 = await balOf('users', ids.user);
    log(`  → ${s200} thành công, số dư còn ${vnd(after1)}`);
    if (s200 === 0) bad('0 request thành công — chưa chứng minh được', 'kiểm tra phiên hoặc rate limit');
    else if (after1 < 0) bad('SỐ DƯ ÂM', vnd(after1));
    else if (after1 === 0) ok('không âm: chỉ rút được đúng 1 lần', `còn ${vnd(after1)}, ${s200} thành công`);
    else bad('kết quả lạ', `còn ${vnd(after1)}`);

    // ──────────────────────────────────────────────────────────────
    section('TEST 2 — RÚT TỪ VÍ GỘP 2 QUÁN, số dư gộp 500.000đ');
    const cPartner = await loginPartner();
    log('    phiên partner: OK');
    const rp = await Promise.all([1, 2, 3].map(() =>
      req('POST', '/api/partner/wallet/withdraw', { body: payload, cookie: cPartner })));
    rp.forEach((x, i) => log(`      #${i + 1}: HTTP ${x.status}  ${String(x.body.message || x.body.error || '').slice(0, 70)}`));
    const b1 = await balOf('food_partners', ids.p1), b2 = await balOf('giatla_partners', ids.p2);
    const tot = b1 + b2;
    const pOk = rp.filter(x => x.status === 200).length;
    log(`  → ${pOk} thành công · Quan A ${vnd(b1)} + Quan B ${vnd(b2)} = ${vnd(tot)}`);
    if (pOk === 0) bad('0 request thành công — chưa chứng minh được', 'kiểm tra phiên partner');
    else if (tot < 0) bad('VÍ GỘP ÂM', vnd(tot));
    else if (tot === 0) ok('ví gộp không âm', `gộp còn ${vnd(tot)}, ${pOk} lần rút thành công`);
    else bad('kết quả lạ', `còn ${vnd(tot)}`);

    // ──────────────────────────────────────────────────────────────
    section('TEST 3 — NẠP TIỀN QUA WEBHOOK THẬT (2 lần, cùng số tiền)');

    // 3a. Webhook không chữ ký phải bị chặn — nếu lọt thì ai cũng nạp tiền được
    const bad = await postSePayWebhookUnsigned({
      id: 900001, content: 'CRTOPUP' + ids.user.slice(-8).toUpperCase() + 'AAAAAA',
      transferAmount: 500000, transferType: 'in', referenceCode: 'BAD0001',
    });
    if (bad.status === 401) ok('webhook thiếu chữ ký bị chặn', `HTTP ${bad.status}`);
    else bad('webhook không chữ ký vẫn lọt', `HTTP ${bad.status} — bất kỳ ai cũng nạp tiền được`);

    // 3b. Hai lần nạp qua đúng luồng thật: prepare → webhook
    const txs = [];
    for (let i = 1; i <= 2; i++) {
      const pr = await req('POST', '/api/wallet/topup/prepare',
        { body: { amount: 500000 }, cookie: cUser });
      if (pr.status !== 200) { bad(`prepare lần ${i} lỗi`, `HTTP ${pr.status}`); break; }
      const ref = pr.body.sePayRef;
      log(`    lần ${i}: ref = ${ref}`);
      const wh = await postSePayWebhook({
        id: 900100 + i, content: ref, transferAmount: 500000,
        transferType: 'in', referenceCode: 'R' + i,
      });
      log(`      webhook → HTTP ${wh.status}`);
      txs.push(ref);
    }

    const after3 = await balOf('users', ids.user);
    const refs = new Set(txs);
    log(`  → ${refs.size} ref khác nhau, ví = ${vnd(after3)}`);
    if (after3 === 1000000) ok('2 lần nạp cùng số tiền đều được ghi nhận', `ví = ${vnd(after3)}`);
    else if (after3 === 500000) bad('BỎ SÓT 1 lần nạp', `chỉ vào ${vnd(after3)} — mất 500.000đ của khách`);
    else bad('số dư lạ', vnd(after3));

    // 3c. Gửi LẠI cùng giao dịch (SePay retry / polling chạy song song) → phải bị chặn
    if (txs.length === 2) {
      const replay = await postSePayWebhook({
        id: 900101, content: txs[0], transferAmount: 500000,
        transferType: 'in', referenceCode: 'R1',
      });
      await sleep(600);
      const afterReplay = await balOf('users', ids.user);
      if (afterReplay === 1000000) ok('gửi lại cùng giao dịch không cộng đúp', `vẫn ${vnd(afterReplay)} (HTTP ${replay.status})`);
      else bad('CỘNG ĐÚP khi retry webhook', `tăng lên ${vnd(afterReplay)}`);
    }

    // ──────────────────────────────────────────────────────────────
    section('TEST 4 — DUYỆT RÚT TIỀN 2 LẦN ĐỒNG THỜI');
    // Tạo yêu cầu rút qua API thật (đã trừ tiền ở TEST 1 nên giờ ví = 0,
    // không đủ 200.000 nên nạp thêm qua webhook rồi rút ở bước này).
    const pr4 = await req('POST', '/api/wallet/topup/prepare',
      { body: { amount: 500000 }, cookie: cUser });
    await postSePayWebhook({
      id: 900200, content: pr4.body.sePayRef, transferAmount: 500000,
      transferType: 'in', referenceCode: 'R4',
    });
    await sleep(400);
    const wrRes = await req('POST', '/api/wallet/withdraw',
      { body: { ...payload, amount: 250000 }, cookie: cUser });
    log(`  tạo yêu cầu rút 250.000đ → HTTP ${wrRes.status}`);
    if (wrRes.status !== 200) bad('không tạo được yêu cầu rút', `HTTP ${wrRes.status} — bỏ qua TEST 4`);

    const wr = (await db.collection('withdrawrequests')
      .findOne({ ownerId: U, status: 'pending' }, { sort: { createdAt: -1 } }))?._id;
    if (!wr) bad('không tìm thấy yêu cầu rút trong DB', 'bỏ qua TEST 4');

    if (wr) {
      const cAdmin = { cookie: null, h: adminHeaders() };
      const before4 = await balOf('users', ids.user);
      const ra = await Promise.all([1, 2].map(() =>
        req('PATCH', `/api/admin/withdraws/${wr}`, {
          body: { status: 'rejected', adminNote: 'test tu choi' },
          cookie: cAdmin.cookie, headers: cAdmin.h,
        })));
      ra.forEach((x, i) => log(`      #${i + 1}: HTTP ${x.status}  ${String(x.body.message || '').slice(0, 70)}`));
      const after4 = await balOf('users', ids.user);
      const diff4 = after4 - before4;
      const okCount = ra.filter(x => x.status === 200).length;
      log(`  → trước ${vnd(before4)} → sau ${vnd(after4)} (thay đổi ${vnd(diff4)}), ${okCount} request 200`);
      if (diff4 === 250000 && okCount === 1) ok('chỉ hoàn tiền 1 lần', `+${vnd(diff4)}, 1 thành công / 1 bị từ chối`);
      else if (diff4 === 500000) bad('HOÀN TIỀN 2 LẦN', `+${vnd(diff4)}`);
      else bad('kết quả lạ', `thay đổi ${vnd(diff4)}, ok ${okCount}`);
    }

    // ──────────────────────────────────────────────────────────────
    section('TEST 5 — ENDPOINT ĐÃ GỠ');
    const b1r = await req('POST', '/api/bnpl/use', { body: { orderId: 'x', amount: 1 }, cookie: cUser });
    if (b1r.status === 410) ok('POST /api/bnpl/use → 410 Gone', String(b1r.body.message || '').slice(0, 58));
    else bad('bnpl/use chưa chặn', `HTTP ${b1r.status}`);
    const s1r = await req('POST', '/api/sepay/test', { body: { content: 'BNPLZZZZZZ', transferAmount: 99999999 } });
    if (s1r.status === 410) ok('POST /api/sepay/test → 410 Gone', String(s1r.body.message || '').slice(0, 58));
    else bad('sepay/test chưa chặn', `HTTP ${s1r.status}`);

    // ──────────────────────────────────────────────────────────────
    section('TEST 6 — ĐỐI SOÁT: số dư phải khớp ledger');
    const agg = await db.collection('wallettxes').aggregate([
      { $group: {
          _id: '$ownerId',
          vao: { $sum: { $cond: [{ $in: ['$type', ['credit', 'refund', 'loan_receive']] }, '$amount', 0] } },
          ra:  { $sum: { $cond: [{ $in: ['$type', ['debit', 'withdraw', 'loan_repay', 'bnpl_pay']] }, '$amount', 0] } },
      }},
    ]).toArray();
    for (const c of agg) {
      let actual = null, label = '';
      for (const col of ['users', 'shippers', 'food_partners', 'giatla_partners']) {
        const d = await db.collection(col).findOne({ _id: c._id });
        if (d) { actual = d.walletBalance; label = col; break; }
      }
      const ledger = c.vao - c.ra;
      const d = (actual ?? 0) - ledger;
      const tag = `${label}/${String(c._id).slice(-6)}: vào ${vnd(c.vao)} − ra ${vnd(c.ra)} = ${vnd(ledger)} | số dư ${vnd(actual)}`;
      if (d === 0) ok('khớp ledger', tag);
      else bad('LỆCH ' + vnd(d), tag);
    }

  } catch (e) {
    bad('lỗi trong quá trình test', e.message);
    console.error(e);
  }

  section('KẾT QUẢ');
  log(`  PASS: ${pass}    FAIL: ${fail}`);
  if (failures.length) { log('\n  Cần xem lại:'); failures.forEach(f => log('    - ' + f)); }

  await cli.close();
  srv.kill();
  await sleep(1500);
  log('\n  Đã tắt server sandbox.');
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });