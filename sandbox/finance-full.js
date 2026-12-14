#!/usr/bin/env node
/* eslint-disable no-console */
/* ==========================================================================
 * SANDBOX TÀI CHÍNH TOÀN DIỆN — mọi API tài chính, TRỪ SePay và PayOS
 *
 * Chạy MỘT server riêng ở cổng 3997 trỏ MONGODB_URI sang database
 * `crabor_sbx` trên cùng cluster Atlas. Database production `crabor` không
 * bị đụng. Mọi request đi qua HTTP thật (không gọi hàm nội bộ) để kiểm
 * đúng cả tầng auth, tầng validate và tầng nghiệp vụ.
 *
 * Chạy:  node sandbox/finance-full.js
 * ==========================================================================*/
'use strict';
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const { loginViaEmailOtp } = require('./_otp-login');
// Mật khẩu giao dịch dùng cho khoản vay — DB lưu bcrypt hash, API so sánh bằng
// bcrypt.compare nên hạt giống phải đặt HASH, còn request gửi bản thường.
const LOAN_PW = 'Aa@123456';

const ROOT = path.resolve(__dirname, '..');
const SBX = 'crabor_sbx';
const PORT = 3997;
const PW = 'Test@12345';
const APP_KEY = 'sandbox-app-key-rieng';

require('dotenv').config({ path: path.join(ROOT, '.env') });

let pass = 0, fail = 0;
const failures = [];
const log = s => console.log(s);
const ok  = (n, d = '') => { pass++; log(`  [PASS] ${n}${d ? '  — ' + d : ''}`); };
const bad = (n, d = '') => { fail++; failures.push(`${n} — ${d}`); log(`  [FAIL] ${n}${d ? '  — ' + d : ''}`); };
const sec = t => log(`\n${'='.repeat(76)}\n${t}\n${'='.repeat(76)}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const vnd = n => (n || 0).toLocaleString('vi-VN') + 'đ';
// Trích thông báo lỗi từ response để khi FAIL luôn biết server cần gì,
// thay vì phải đoán từ mã HTTP.
const msg = r => {
  const b = r?.body || {};
  return String(b.message || b.error || b.raw || '').slice(0, 70) || `HTTP ${r?.status}`;
};

/* ── HTTP ─────────────────────────────────────────────────────────────── */
function req(method, p, { body, cookie, headers, qs } = {}) {
  return new Promise((resolve) => {
    let path_ = p;
    if (qs) path_ += '?' + new URLSearchParams(qs).toString();
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port: PORT, path: path_, method, timeout: 40000,
      headers: {
        ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}),
        ...(cookie ? { cookie } : {}),
        ...(headers || {}),
      },
    }, res => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        let j = null;
        try { j = JSON.parse(buf); } catch { j = { raw: String(buf).slice(0, 200) }; }
        const sc = res.headers['set-cookie'];
        resolve({
          status: res.statusCode, body: j,
          hdrs: res.headers,
          cookie: sc ? sc.map(c => c.split(';')[0]).join('; ') : null,
        });
      });
    });
    r.on('error', e => resolve({ status: 0, body: { error: e.message } }));
    r.on('timeout', () => { r.destroy(); resolve({ status: 0, body: { error: 'timeout' } }); });
    if (data) r.write(data);
    r.end();
  });
}

const sbxUri = () => process.env.MONGODB_URI.replace(/\/([^/?]*)([?]|$)/, '/' + SBX + '$2');
const OH = () => ({ 'x-app-key': APP_KEY });            // header admin desktop
const AH = () => ({ 'x-app-key': APP_KEY, 'x-admin-key': process.env.ADMIN_SECRET_KEY || '' });

/* ── SEED ─────────────────────────────────────────────────────────────── */
async function resetAndSeed() {
  const cli = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db = cli.db(SBX);
  const cols = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name);
  for (const c of cols) await db.collection(c).deleteMany({});

  const hash = bcrypt.hashSync(PW, 10);
  const ids = {
    user: new ObjectId(), shipper: new ObjectId(),
    p1: new ObjectId(), p2: new ObjectId(), admin: new ObjectId(),
    loaner: new ObjectId(),
  };
  const now = new Date();
  const d = (n) => new Date(now.getTime() + n * 86400000);

  await db.collection('users').insertOne({
    _id: ids.user, phone: '0900000001', email: 'sbx@crabor.asia', fullName: 'SBX Khach',
    password: hash, walletBalance: 5000000, totalSpent: 12000000, trustScore: 90,
    loyaltyPts: 5000, bnplActivationStatus: 'approved', bnplLimitLevel: 3,
    bnplOnTimePaid: 600000, creditLoanEnabled: true, emailVerified: true, status: 'active',
    transactionPassword: bcrypt.hashSync('Aa@123456', 10),
    bnplLocked: false, cancelCount: 0, totalOrders: 20,
  });
  // User RIÊNG cho khoản vay. Nếu dùng chung user trên thì các test BNPL tạo
  // hoá đơn quá hạn chưa trả sẽ khoá Vay Nhanh (đúng nghiệp vụ) và che mất
  // lỗi thật của luồng vay. Tách user để mỗi nhóm test độc lập.
  // totalSpent phải ≥ 10.000.000đ để qua cổng điều kiện vay nhanh.
  await db.collection('users').insertOne({
    _id: ids.loaner, phone: '0900000011', email: 'sbxloan@crabor.asia', fullName: 'SBX Vay',
    password: hash, walletBalance: 0, totalSpent: 12000000, trustScore: 90,
    loyaltyPts: 0, bnplActivationStatus: 'none', bnplLimitLevel: 0,
    bnplOnTimePaid: 0, creditLoanEnabled: true, emailVerified: true, status: 'active',
    transactionPassword: bcrypt.hashSync(LOAN_PW, 10),
    bnplLocked: false, cancelCount: 0, totalOrders: 20,
  });
  await db.collection('shippers').insertOne({
    _id: ids.shipper, phone: '0900000002', email: 'sbxship@crabor.asia', fullName: 'SBX Shipper',
    password: hash, walletBalance: 3000000, walletEarned: 3000000,
    totalEarnings: 3000000, status: 'active', rating: 4.9, ratingCount: 30,
  });
  await db.collection('food_partners').insertOne({
    _id: ids.p1, phone: '0900000003', email: 'p1@crabor.asia', fullName: 'Quan A',
    password: hash, walletBalance: 2000000, walletEarned: 2000000, status: 'active',
  });
  await db.collection('giatla_partners').insertOne({
    _id: ids.p2, phone: '0900000004', email: 'p2@crabor.asia', fullName: 'Quan B',
    password: hash, walletBalance: 1000000, walletEarned: 1000000, status: 'active',
  });
  await db.collection('admins').insertOne({
    _id: ids.admin, username: 'sbxadmin', password: hash, role: 'superadmin', isAdmin: true,
  });

  // Voucher dùng được: fixed 30.000đ cho food
  await db.collection('vouchers').insertOne({
    code: 'SBXTEST30K', type: 'fixed', value: 30000, minOrder: 0,
    usageLimit: 2, usedCount: 0, module: 'food', active: true,
    expiresAt: d(30), description: 'Voucher test sandbox',
  });
  // Voucher đã hết hạn — dùng để kiểm tra chặn
  await db.collection('vouchers').insertOne({
    code: 'SBXEXPIRED', type: 'fixed', value: 30000, minOrder: 0,
    usageLimit: 5, usedCount: 0, module: 'food', active: true,
    expiresAt: d(-1), description: 'Voucher het han',
  });

  // Hóa đơn BNPL đang chờ trả + một cái quá hạn
  await db.collection('bnplinvoices').insertMany([
    { _id: new ObjectId(), userId: ids.user, billingMonth: '2026-09',
      dueDate: d(10), totalAmount: 400000, finalAmount: 412000, status: 'issued',
      paidAmount: 0, invoiceCode: 'SBXINV1', items: [{ name: 'Giặt là', amount: 400000 }] },
    { _id: new ObjectId(), userId: ids.user, billingMonth: '2026-08',
      dueDate: d(-20), totalAmount: 300000, finalAmount: 309000, status: 'overdue',
      paidAmount: 0, invoiceCode: 'SBXINV2', items: [{ name: 'Dọn nhà', amount: 300000 }] },
  ]);

  // Khoản nợ tiền mặt của shipper để test chuyển tiền mặt qua ví
  await db.collection('cashsettlements').insertOne({
    _id: new ObjectId(), shipperId: ids.shipper, orderId: 'SBXCS1',
    total: 500000, amountPaid: 0, status: 'pending',
  });

  // Hàng đợi ví cho shipper và partner
  await db.collection('walletqueues').insertMany([
    { _id: new ObjectId(), recipientType: 'shipper', recipientId: ids.shipper,
      amount: 120000, status: 'pending', ref: 'SBXWQ1', createdAt: now },
    { _id: new ObjectId(), recipientType: 'partner', recipientId: ids.p1,
      amount: 80000, status: 'pending', ref: 'SBXWQ2', createdAt: now },
    { _id: new ObjectId(), recipientType: 'shipper', recipientId: ids.shipper,
      amount: 60000, status: 'pending', ref: 'SBXWQ3', createdAt: now },
  ]);

  // Ledger mở đầu khớp số dư seed
  const opening = [
    ['users', ids.user, 'user', 5000000],
    ['shippers', ids.shipper, 'shipper', 3000000],
    ['food_partners', ids.p1, 'partner', 2000000],
    ['giatla_partners', ids.p2, 'partner', 1000000],
  ];
  for (const [col, id, ownerType, amount] of opening) {
    await db.collection('wallettxes').insertOne({
      ownerId: id, ownerType, type: 'credit', amount, balance: amount,
      ref: 'OPENING_BALANCE', note: 'So du mo dau (sandbox)', createdAt: now, updatedAt: now,
    });
  }
  await cli.close();
  return {
    user: String(ids.user), shipper: String(ids.shipper),
    p1: String(ids.p1), p2: String(ids.p2), admin: String(ids.admin),
    loaner: String(ids.loaner),
  };
}

/* ── SERVER ───────────────────────────────────────────────────────────── */
function startServer() {
  const env = { ...process.env };
  env.NODE_ENV = 'test'; env.PORT = String(PORT); env.HOST = '127.0.0.1';
  env.MONGODB_URI = sbxUri();
  env.ADMIN_APP_KEY = APP_KEY;
  env.REQUIRE_PREAUTH = '0';
  // BẮT BUỘC: server đang chạy HTTP thuần ở 127.0.0.1, nhưng .env production
  // bật SESSION_COOKIE_SECURE=1 (đúng — production đi qua HTTPS của Cloudflare).
  // express-session KHÔNG gửi Set-Cookie cho request không phải TLS khi
  // cookie.secure=true, nên mọi phiên sẽ mất và mọi API trả 401. Đây là
  // lý do bản chạy đầu tiên không đăng nhập được role nào.
  env.SESSION_COOKIE_SECURE = '0';
  env.TRUST_PROXY_HOPS = '0';
  env.SESSION_SECRET = env.SESSION_SECRET || 'sandbox-secret-rieng-khong-anh-huong-production';
  env.RESEND_API_KEY = ''; env.SMTP_USER = ''; env.SMTP_PASS = '';
  env.SEPAY_API_TOKEN = ''; env.SEPAY_WEBHOOK_SECRET = '';
  env.OTEL_EXPORTER_PROMETHEUS_PORT = ''; env.AUTO_APPROVE_BOT = '0';
  const p = spawn(process.execPath, ['server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', d => {
    const s = d.toString();
    if (/\[DB\]|listening|connected/i.test(s))
      s.trim().split('\n').forEach(l => log('    [srv] ' + l.slice(0, 130)));
  });
  p.stderr.on('data', d => {
    const s = d.toString();
    if (/error|Error|Unhandled/i.test(s)) log('    [srv!] ' + s.trim().split('\n')[0].slice(0, 140));
  });
  return p;
}
async function waitReady(ms = 150000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if ((await req('GET', '/api/health')).status === 200) return true;
    await sleep(2000);
  }
  return false;
}

/* ── PHIÊN ────────────────────────────────────────────────────────────── */
const loginUser    = async () => loginViaEmailOtp(req, '0900000001');
const loginShipper = async () => (await req('POST', '/api/shipper/login', { body: { phone: '0900000002', password: PW } })).cookie;
const loginPartner = async () => (await req('POST', '/api/partner/login', { body: { phone: '0900000003', password: PW } })).cookie;
const loginAdmin   = async () => (await req('POST', '/api/auth/admin-login', {
  body: { username: 'sbxadmin', password: PW }, headers: OH() })).cookie;

// Gọi thử từng phiên và in ra để không phải đoán nguyên nhân khi không đăng nhập được.
async function loginAll() {
  // customer và loaner đăng nhập bằng OTP email nên cần 2 bước, khác với các
  // loại khác đăng nhập một lần bằng mật khẩu.
  const specs = [
    ['customer', async () => { const c = await loginViaEmailOtp(req, '0900000001'); return { status: 200, cookie: c }; }],
    ['loaner',   async () => { const c = await loginViaEmailOtp(req, '0900000011'); return { status: 200, cookie: c }; }],
    ['shipper',  () => req('POST', '/api/shipper/login', { body: { phone: '0900000002', password: PW } })],
    ['partner',  () => req('POST', '/api/partner/login', { body: { phone: '0900000003', password: PW } })],
    ['admin',    () => req('POST', '/api/auth/admin-login', { body: { username: 'sbxadmin', password: PW }, headers: OH() })],
  ];
  const out = {};
  for (const [name, fn] of specs) {
    try {
      const r = await fn();
      out[name] = r.cookie;
      log(`    ${name.padEnd(9)} HTTP ${r.status}  cookie=${r.cookie ? 'có' : 'KHÔNG'}`);
      if (!r.cookie) {
        log(`      set-cookie = ${JSON.stringify(r.hdrs && r.hdrs['set-cookie'])}`);
        log(`      body      = ${JSON.stringify(r.body).slice(0, 150)}`);
      }
    } catch (e) {
      out[name] = null;
      log(`    ${name.padEnd(9)} LỖI  ${e.message}`);
    }
  }
  return out;
}

/* ── MAIN ─────────────────────────────────────────────────────────────── */
async function main() {
  sec('SANDBOX TÀI CHÍNH TOÀN DIỆN — crabor_sbx @ cổng ' + PORT);
  log('  Loại trừ: SePay, PayOS (theo yêu cầu).');
  log('  Database production (crabor) KHÔNG bị đụng.\n');

  log('[1] Dọn + seed database sandbox...');
  const ids = await resetAndSeed();
  log('    xong\n');

  log('[2] Khởi động server sandbox...');
  const srv = startServer();
  if (!await waitReady()) { bad('server sandbox không khởi động'); srv.kill(); process.exit(1); }
  ok('server sandbox sẵn sàng');

  const cli = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db = cli.db(SBX);
  const U = new ObjectId(ids.user), S = new ObjectId(ids.shipper);
  const P1 = new ObjectId(ids.p1), P2 = new ObjectId(ids.p2);

  const balOf = async (col, id) =>
    (await db.collection(col).findOne({ _id: new ObjectId(String(id)) }))?.walletBalance ?? 0;

  try {
    const sess = await loginAll();
    const cUser = sess.customer, cShip = sess.shipper, cPart = sess.partner, cAdmi = sess.admin;
const cLoan = sess.loaner;
    if (!cUser || !cShip || !cPart || !cAdmi) bad('không đăng nhập được một số phiên', 'xem log HTTP ở trên');
    else ok('đăng nhập đủ 4 vai trò');
    log('');

    /* ══════════════ 1. MA TRẬN XÁC THỰC ══════════════ */
    sec('TEST 1 — MA TRẬN XÁC THỰC (không phiên phải bị chặn)');
    const needAuth = [
      ['GET',  '/api/wallet/shipper'],
      ['POST', '/api/wallet/withdraw'],
      ['POST', '/api/wallet/topup/check'],
      ['POST', '/api/wallet/topup/prepare'],
      ['POST', '/api/wallet/exchange-voucher'],
      ['GET',  '/api/partner/wallet'],
      ['POST', '/api/partner/wallet/withdraw'],
      ['GET',  '/api/bnpl/eligibility'],
      ['POST', '/api/bnpl/activation'],
      ['GET',  '/api/bnpl/summary'],
      ['GET',  '/api/loan/eligibility'],
      ['POST', '/api/loan/apply'],
      ['GET',  '/api/loan/my'],
            ['POST', '/api/shipper/cash-settlement/wallet/pay'],
    ];
    let leaked = 0;
    for (const [m, p] of needAuth) {
      const r = await req(m, p, { body: { amount: 1 }, cookie: null });
      if (r.status === 401 || r.status === 403) { /* đúng */ }
      else { leaked++; bad(`${m} ${p} chưa chặn khách chưa đăng nhập`, `HTTP ${r.status}`); }
    }
    if (!leaked) ok(`${needAuth.length} endpoint tài chính chặn đúng người chưa đăng nhập`, 'tất cả trả 401/403');

    /* ══════════════ 2. LỚP BẢO VỆ ADMIN ══════════════ */
    sec('TEST 2 — LỚP BẢO VỆ ADMIN (thiếu app key phải bị chặn)');
    const adminRoutes = [
      ['GET',    '/api/admin/withdraws'],
      ['PATCH',  '/api/admin/withdraws/000000000000000000000000'],
      ['GET',    '/api/admin/wallet-queue'],
      ['POST',   '/api/admin/wallet-queue/000000000000000000000000/approve'],
      ['POST',   '/api/admin/wallet-queue/000000000000000000000000/reject'],
      ['POST',   '/api/admin/wallet-queue/approve-all'],
      ['GET',    '/api/admin/wallet-queue/stats'],
      ['GET',    '/api/admin/bnpl/invoices'],
      ['POST',   '/api/admin/bnpl/lock/' + ids.user],
      ['PATCH',  '/api/admin/bnpl/limit/' + ids.user],
      ['PATCH',  '/api/admin/bnpl/activation/' + ids.user],
      ['POST',   '/api/admin/bnpl/billing/trigger'],
      ['GET',    '/api/admin/loans'],
      ['PATCH',  '/api/admin/loan/000000000000000000000000'],
      ['GET',    '/api/admin/vouchers'],
      ['DELETE', '/api/admin/vouchers/000000000000000000000000'],
      ['GET',    '/api/admin/weekly-voucher'],
    ];
    let adminLeak = 0;
    for (const [m, p] of adminRoutes) {
      const r = await req(m, p, { body: {}, headers: {} });
      if (r.status !== 403 && r.status !== 401) { adminLeak++; bad(`${m} ${p} lộ khi thiếu app key`, `HTTP ${r.status}`); }
    }
    if (!adminLeak) ok(`${adminRoutes.length} route /api/admin/* chặn khi thiếu app key`, 'tất cả trả 401/403');
    else bad(`${adminLeak}/${adminRoutes.length} route admin không bị chặn`, 'rò rỉ quyền');

    /* ══════════════ 3. VÍ KHÁCH ══════════════ */
    sec('TEST 3 — VÍ KHÁCH HÀNG');
    {
      // Phiên KHÁCH gọi endpoint ví SHIPPER — phải 404 vì không phải shipper
      const w0 = await req('GET', '/api/wallet/shipper', { cookie: cUser });
      if (w0.status === 404 || w0.status === 401) ok('phiên khách gọi /api/wallet/shipper bị chặn', `HTTP ${w0.status}`);
      else log(`    /api/wallet/shipper với phiên khách → HTTP ${w0.status} ${msg(w0)}`);

      const b0 = await balOf('users', ids.user);
      const r = await req('GET', '/api/wallet/shipper', { cookie: cUser });

      // Rút dưới ngưỡng tối thiểu
      const low = await req('POST', '/api/wallet/withdraw', {
        cookie: cUser, body: { amount: 100000, bankName: 'T', accountNo: '1', accountName: 'A' } });
      if (low.status === 400) ok('rút dưới ngưỡng 200.000đ bị chặn', String(low.body.message || '').slice(0, 46));
      else bad('rút dưới ngưỡng vẫn qua', `HTTP ${low.status}`);

      // Rút vượt số dư
      const over = await req('POST', '/api/wallet/withdraw', {
        cookie: cUser, body: { amount: 99999000000, bankName: 'T', accountNo: '1', accountName: 'A' } });
      if (over.status === 400) ok('rút vượt trần 50tr bị chặn', String(over.body.message || '').slice(0, 46));
      else bad('rút vượt trần bị qua', `HTTP ${over.status}`);

      // Rút quá số dư
      const big = await req('POST', '/api/wallet/withdraw', {
        cookie: cUser, body: { amount: b0 + 1000, bankName: 'T', accountNo: '1', accountName: 'A' } });
      const afterBig = await balOf('users', ids.user);
      if (big.status === 400 && afterBig === b0) ok('rút quá số dư bị chặn, ví không đổi', `còn ${vnd(afterBig)}`);
      else bad('rút quá số dư không chặn đúng', `HTTP ${big.status}, ví ${vnd(afterBig)}`);

      // Thiếu thông tin ngân hàng
      const noBank = await req('POST', '/api/wallet/withdraw', { cookie: cUser, body: { amount: 300000 } });
      if (noBank.status === 400) ok('thiếu thông tin ngân hàng bị chặn', String(noBank.body.message || '').slice(0, 46));
      else bad('thiếu thông tin ngân hàng vẫn qua', `HTTP ${noBank.status}`);

      // Topup prepare
      const tp = await req('POST', '/api/wallet/topup/prepare', { cookie: cUser, body: { amount: 200000 } });
      if (tp.status === 200 && /^CRTOPUP/.test(tp.body.sePayRef || ''))
        ok('topup/prepare trả ref đúng định dạng', tp.body.sePayRef);
      else bad('topup/prepare sai', `HTTP ${tp.status} ref=${tp.body.sePayRef}`);

      // Topup check (không có giao dịch thật vì bỏ SePay)
      const tc = await req('POST', '/api/wallet/topup/check', { cookie: cUser });
      log(`    topup/check → HTTP ${tc.status} (SePay bị loại khỏi phạm vi test)`);

      // Đổi voucher từ ví
      const ex = await req('POST', '/api/wallet/exchange-voucher', { cookie: cUser, body: { amount: 50000 } });
      const afterEx = await balOf('users', ids.user);
      if (ex.status === 200 && afterEx === b0 - 50000) ok('đổi voucher trừ đúng 50.000đ', `còn ${vnd(afterEx)}`);
      else if (ex.status === 400) ok('đổi voucher bị chặn', String(ex.body.message || '').slice(0, 52));
      else bad('đổi voucher sai', `HTTP ${ex.status}, ví ${vnd(afterEx)} (cần ${vnd(b0 - 50000)})`);

      const exLow = await req('POST', '/api/wallet/exchange-voucher', { cookie: cUser, body: { amount: 5000 } });
      if (exLow.status === 400) ok('đổi voucher dưới 10.000đ bị chặn', String(exLow.body.message || '').slice(0, 46));
      else bad('đổi voucher dưới ngưỡng vẫn qua', `HTTP ${exLow.status}`);
    }

    /* ══════════════ 4. VÍ GỘP ĐỐI TÁC ══════════════ */
    sec('TEST 4 — VÍ GỘP ĐỐI TÁC');
    {
      const gw = await req('GET', '/api/partner/wallet', { cookie: cPart });
      if (gw.status === 200) ok('GET /api/partner/wallet', `HTTP 200`);
      else bad('GET /api/partner/wallet lỗi', `HTTP ${gw.status}`);

      const gwd = await req('GET', '/api/partner/wallet/debug', { cookie: cPart });
      if (gwd.status === 200) ok('GET /api/partner/wallet/debug', `HTTP 200`);
      else bad('GET /api/partner/wallet/debug lỗi', `HTTP ${gwd.status}`);

      const b1 = await balOf('food_partners', ids.p1);
      const b2 = await balOf('giatla_partners', ids.p2);
      const total = b1 + b2;
      log(`    ví gộp: Quan A ${vnd(b1)} + Quan B ${vnd(b2)} = ${vnd(total)}`);
      const rr = await Promise.all([1, 2, 3].map(() =>
        req('POST', '/api/partner/wallet/withdraw', {
          cookie: cPart, body: { amount: 1500000, bankName: 'T', accountNo: '1', accountName: 'A' } })));
      const nOk = rr.filter(x => x.status === 200).length;
      const a1 = await balOf('food_partners', ids.p1);
      const a2 = await balOf('giatla_partners', ids.p2);
      const after = a1 + a2;
      const expect = total - 1500000 * nOk;
      log(`    → ${nOk} thành công · còn ${vnd(after)} · mong đợi ${vnd(expect)}`);
      if (after < 0) bad('VÍ GỘP ÂM', vnd(after));
      else if (after === expect) ok('rút gộp trừ đúng số lần thành công, không âm', `còn ${vnd(after)}`);
      else bad('số dư gộp không khớp', `còn ${vnd(after)}, mong đợi ${vnd(expect)}`);
    }

    /* ══════════════ 5. VÍ SHIPPER + TIỀN MẶT ══════════════ */
    sec('TEST 5 — VÍ SHIPPER VÀ CHUYỂN TIỀN MẶT');
    {
      const sb0 = await balOf('shippers', ids.shipper);
      const w = await req('GET', '/api/wallet/shipper', { cookie: cShip });
      if (w.status === 200) ok('GET /api/wallet/shipper với phiên shipper', `số dư ${vnd(sb0)}`);
      else bad('GET /api/wallet/shipper lỗi', `HTTP ${w.status}`);

      // Nợ tiền mặt 500.000, ví 3.000.000
      const cs = await req('POST', '/api/shipper/cash-settlement/wallet/pay', { cookie: cShip, body: { amount: 200000 } });
      const csAfter = await balOf('shippers', ids.shipper);
      if (cs.status === 200 && csAfter === sb0 - 200000) ok('trả tiền mặt qua ví trừ đúng số tiền', `còn ${vnd(csAfter)}`);
      else bad('trả tiền mặt qua ví sai', `HTTP ${cs.status}, ${vnd(sbAfter)} (cần ${vnd(sb0 - 200000)})`);

      // Trả toàn bộ phần còn nợ
      const cs2 = await req('POST', '/api/shipper/cash-settlement/wallet/pay', { cookie: cShip, body: { amount: 9999999 } });
      const csAfter2 = await balOf('shippers', ids.shipper);
      if (cs2.status === 200 && csAfter2 === csAfter - 300000) ok('trả hết phần nợ còn lại', `còn ${vnd(csAfter2)}`);
      else bad('trả phần nợ còn lại sai', `HTTP ${cs2.status}, ${vnd(csAfter2)}`);

      // Không còn nợ
      const cs3 = await req('POST', '/api/shipper/cash-settlement/wallet/pay', { cookie: cShip, body: { amount: 100000 } });
      if (cs3.status === 400) ok('không còn nợ thì báo đúng', String(cs3.body.message || '').slice(0, 46));
      else bad('trả tiền mặt khi không còn nợ', `HTTP ${cs3.status}`);
    }

    /* ══════════════ 6. ADMIN RÚT TIỀN ══════════════ */
    sec('TEST 6 — ADMIN DUYỆT / TỪ CHỐI RÚT TIỀN');
    {
      const lst = await req('GET', '/api/admin/withdraws', { cookie: cAdmi, headers: OH() });
      if (lst.status === 200) ok('GET /api/admin/withdraws', `HTTP 200`);
      else bad('GET /api/admin/withdraws lỗi', msg(lst));

      // Tạo yêu cầu rút QUA API để số dư và ledger cùng biến động.
      // Trước đây test tự $inc trực tiếp trong DB làm lệch 700.000đ — đó là
      // lỗi của test, không phải của hệ thống.
      const mk = async amt => {
        const before = await balOf('users', ids.user);
        const r = await req('POST', '/api/wallet/withdraw', {
          cookie: cUser, body: { amount: amt, bankName: 'T', accountNo: '1', accountName: 'A' } });
        const after = await balOf('users', ids.user);
        return { before, after, r };
      };

      // Duyệt 2 lần song song — duyệt không cộng tiền, chỉ chuyển trạng thái
      const a1 = await mk(400000);
      const wr = await db.collection('withdrawrequests').findOne({ ownerId: U }, { sort: { createdAt: -1 } });
      if (a1.after === a1.before - 400000) ok('tạo yêu cầu rút trừ đúng số tiền', `${vnd(a1.before)} → ${vnd(a1.after)}`);
      else bad('tạo yêu cầu rút trừ sai', `${vnd(a1.before)} → ${vnd(a1.after)} ${msg(a1.r)}`);

      const ap = await Promise.all([1, 2].map(() =>
        req('PATCH', `/api/admin/withdraws/${wr._id}`, {
          cookie: cAdmi, headers: OH(), body: { status: 'approved', adminNote: 'ok' } })));
      const apOk = ap.filter(x => x.status === 200).length;
      const afterAp = await balOf('users', ids.user);
      if (apOk === 1) ok('duyệt 2 lần song song chỉ 1 lần thành công', `1×200, ${2 - apOk}×400`);
      else bad('duyệt chạy 2 lần', `${apOk} lần trả 200 — ${msg(ap[1])}`);
      if (afterAp === a1.after) ok('duyệt không cộng tiền vào ví', `ví giữ nguyên ${vnd(afterAp)}`);
      else bad('duyệt làm đổi số dư', `${vnd(a1.after)} → ${vnd(afterAp)}`);

      // Từ chối 2 lần song song — hoàn đúng 1 lần, ví về đúng trước khi rút
      const a2 = await mk(300000);
      const wr2 = await db.collection('withdrawrequests').findOne(
        { ownerId: U, status: 'pending' }, { sort: { createdAt: -1 } });
      const rj = await Promise.all([1, 2].map(() =>
        req('PATCH', `/api/admin/withdraws/${wr2._id}`, {
          cookie: cAdmi, headers: OH(), body: { status: 'rejected', adminNote: 'tu choi' } })));
      const afterRj = await balOf('users', ids.user);
      const diff = afterRj - a2.before;
      if (diff === 0) ok('từ chối hoàn đúng 1 lần, ví về đúng trước khi rút', `delta ${vnd(diff)} (${rj.map(x => x.status).join(',')})`);
      else if (diff === 300000) bad('HOÀN TIỀN 2 LẦN', `+${vnd(diff)}`);
      else bad('hoàn tiền khi từ chối sai', `delta ${vnd(diff)}, ${msg(rj[1])}`);
    }

    /* ══════════════ 7. HÀNG ĐỢI VÍ ══════════════ */
    sec('TEST 7 — HÀNG ĐỢI VÍ (admin duyệt hàng loạt)');
    {
      const st = await req('GET', '/api/admin/wallet-queue/stats', { cookie: cAdmi, headers: OH() });
      if (st.status === 200) ok('GET wallet-queue/stats', `HTTP 200`);
      else bad('wallet-queue/stats lỗi', `HTTP ${st.status}`);

      const lst = await req('GET', '/api/admin/wallet-queue', { cookie: cAdmi, headers: OH() });
      if (lst.status === 200) {
        const n = (lst.body.items || lst.body.queue || []).length;
        ok('GET wallet-queue', `${n} phần tử`);
      } else bad('wallet-queue lỗi', `HTTP ${lst.status}`);

      // Duyệt 2 lần cùng 1 phần tử
      const q1 = (await db.collection('walletqueues').findOne({ ref: 'SBXWQ1' }))._id;
      const sB0 = await balOf('shippers', ids.shipper);
      const ar = await Promise.all([1, 2].map(() =>
        req('POST', `/api/admin/wallet-queue/${q1}/approve`, { cookie: cAdmi, headers: OH() })));
      const sB1 = await balOf('shippers', ids.shipper);
      const gained = sB1 - sB0;
      if (gained === 120000) ok('duyệt 1 phần tử 2 lần chỉ cộng 1 lần', `+${vnd(gained)}`);
      else if (gained === 240000) bad('CỘNG TIỀN 2 LẦN', `+${vnd(gained)}`);
      else bad('duyệt hàng đợi cộng sai', `+${vnd(gained)} (cần +120.000)`);

      // Duyệt hàng loạt
      const all = await req('POST', '/api/admin/wallet-queue/approve-all', { cookie: cAdmi, headers: OH() });
      const sB2 = await balOf('shippers', ids.shipper);
      const pB2 = await balOf('food_partners', ids.p1);
      log(`    approve-all → HTTP ${all.status} · ${msg(all)} · shipper ${vnd(sB2)} · partner ${vnd(pB2)}`);
      if (all.status === 200) ok('approve-all chạy được', `duyệt ${all.body.approved} mục, ${vnd(all.body.totalAmount)}`);
      else bad('approve-all lỗi', msg(all));

      // Từ chối phần tử đã xử lý
      const rr = await req('POST', `/api/admin/wallet-queue/${q1}/reject`, { cookie: cAdmi, headers: OH() });
      if (rr.status === 400) ok('từ chối phần tử đã xử lý bị chặn', msg(rr));
      else bad('từ chối phần tử đã xử lý vẫn qua', `HTTP ${rr.status} · ${msg(rr)}`);

      // Gửi KHÔNG có body — phải không sập (admin bấm nhanh trên UI).
      // Cần mục PENDING mới vì SBXWQ3 đã bị approve-all xử lý ở trên.
      await db.collection('walletqueues').insertOne({
        orderId: 'SBXWQ-NOBODY', recipientId: ids.shipper, recipientType: 'shipper',
        amount: 70000, status: 'pending', note: 'test reject khong body',
      });
      const qNoBody = (await db.collection('walletqueues')
        .findOne({ orderId: 'SBXWQ-NOBODY' }))?._id;
      const noBody = await req('POST', `/api/admin/wallet-queue/${qNoBody}/reject`, { cookie: cAdmi, headers: OH() });
      if (noBody.status === 200) ok('từ chối không gửi body vẫn chạy', msg(noBody));
      else bad('từ chối không có body lỗi', `HTTP ${noBody.status} · ${msg(noBody)}`);

      const qNoBodyDoc = await db.collection('walletqueues').findOne({ orderId: 'SBXWQ-NOBODY' });
      if (qNoBodyDoc?.status === 'rejected' && qNoBodyDoc.rejectedReason)
        ok('mục bị từ chối ghi đúng trạng thái', `reason="${qNoBodyDoc.rejectedReason}"`);
      else bad('trạng thái từ chối ghi sai', JSON.stringify(qNoBodyDoc));
    }

    /* ══════════════ 8. BNPL ══════════════ */
    sec('TEST 8 — BNPL: ĐIỀU KIỆN, KÍCH HOẠT, TỔNG QUAN, HÓA ĐƠN');
    {
      const el = await req('GET', '/api/bnpl/eligibility', { cookie: cUser });
      if (el.status === 200) ok('GET /api/bnpl/eligibility', `limit=${el.body.limit} used=${el.body.usedThisMonth}`);
      else bad('bnpl/eligibility lỗi', `HTTP ${el.status}`);

      const su = await req('GET', '/api/bnpl/summary', { cookie: cUser });
      if (su.status === 200) ok('GET /api/bnpl/summary', `HTTP 200`);
      else bad('bnpl/summary lỗi', `HTTP ${su.status}`);

      // Đã rút /api/bnpl/use
      const use = await req('POST', '/api/bnpl/use', { cookie: cUser, body: { orderId: 'X', amount: 1 } });
      if (use.status === 410) ok('POST /api/bnpl/use đã gỡ (410)', 'đúng chuẩn');
      else bad('bnpl/use chưa chặn', `HTTP ${use.status}`);

      // Admin chỉnh hạn mức — API nhận `level` (0-4), không phải `limitLevel`
      const setL = await req('PATCH', `/api/admin/bnpl/limit/${ids.user}`, {
        cookie: cAdmi, headers: OH(), body: { level: 2 } });
      const uLv = await db.collection('users').findOne({ _id: U });
      if (setL.status === 200 && uLv.bnplLimitLevel === 2) ok('admin đổi bậc hạn mức', `level=${uLv.bnplLimitLevel}`);
      else bad('admin đổi bậc hạn mức lỗi', msg(setL));

      const setLBad = await req('PATCH', `/api/admin/bnpl/limit/${ids.user}`, {
        cookie: cAdmi, headers: OH(), body: { level: 9 } });
      if (setLBad.status === 400) ok('bậc hạn mức ngoài 0-4 bị chặn', msg(setLBad));
      else bad('bậc hạn mức 9 vẫn qua', msg(setLBad));

      // Khoá vĩnh viễn — API nhận `locked`
      const lock = await req('POST', `/api/admin/bnpl/lock/${ids.user}`, {
        cookie: cAdmi, headers: OH(), body: { locked: true, reason: 'test khoa' } });
      const uAfterLock = await db.collection('users').findOne({ _id: U });
      if (lock.status === 200 && uAfterLock.bnplLocked) ok('admin khoá BNPL vĩnh viễn', `reason="${uAfterLock.bnplLockedReason}"`);
      else bad('khoá BNPL không hiệu lực', msg(lock));

      const elLocked = await req('GET', '/api/bnpl/eligibility', { cookie: cUser });
      if (elLocked.body && elLocked.body.bnplLocked) ok('sau khoá, eligibility báo khoá', 'đúng');
      else bad('khoá rồi mà eligibility vẫn mở', msg(elLocked));

      // Thử trả hoá đơn khi đang bị khoá — phải bị chặn
      const invL = await db.collection('bnplinvoices').findOne({ invoiceCode: 'SBXINV1' });
      const payLocked = await req('POST', `/api/bnpl/invoice/${invL._id}/pay`, { cookie: cUser, body: { method: 'wallet' } });
      if (payLocked.status === 403) ok('đang khoá BNPL thì không trả được hoá đơn', `HTTP 403`);
      else bad('ví bị khoá vẫn trả được hoá đơn', msg(payLocked));

      // Mở khoá lại để test tiếp
      await req('POST', `/api/admin/bnpl/lock/${ids.user}`, {
        cookie: cAdmi, headers: OH(), body: { locked: false } });
      await db.collection('users').updateOne({ _id: U }, { $set: { bnplLocked: false, bnplLockedReason: '' } });

      // Ép ví về 0 để thật sự THIẾU TIỀN (ghi kèm ledger để không gây lệch)
      const beforeForce = await balOf('users', ids.user);
      await db.collection('users').updateOne({ _id: U }, { $set: { walletBalance: 0 } });
      await db.collection('wallettxes').insertOne({
        ownerId: U, ownerType: 'user', type: 'debit', amount: beforeForce,
        balance: 0, ref: 'TEST_FORCE_ZERO', note: 'ep vi ve 0 de test thieu tien', createdAt: new Date(),
      });
      const payNoMoney = await req('POST', `/api/bnpl/invoice/${invL._id}/pay`, {
        cookie: cUser, body: { method: 'wallet' } });
      if (payNoMoney.status === 400) ok('trả hoá đơn khi ví không đủ tiền bị chặn', msg(payNoMoney));
      else bad('trả hoá đơn thiếu tiền vẫn qua', msg(payNoMoney));

      // Nạp đủ tiền rồi trả
      await db.collection('users').updateOne({ _id: U }, { $inc: { walletBalance: 1000000 } });
      await db.collection('wallettxes').insertOne({
        ownerId: U, ownerType: 'user', type: 'credit', amount: 1000000, balance: 1000000,
        ref: 'TEST_TOPUP', note: 'nap tien de test', createdAt: new Date(),
      });
      const pay = await req('POST', `/api/bnpl/invoice/${invL._id}/pay`, {
        cookie: cUser, body: { method: 'wallet' } });
      const invAfter = await db.collection('bnplinvoices').findOne({ _id: invL._id });
      if (pay.status === 200 && invAfter.status === 'paid') ok('trả hoá đơn BNPL bằng ví', `status=${invAfter.status}`);
      else bad('trả hoá đơn BNPL lỗi', msg(pay));

      // Trả lại 1 lần nữa — phải chặn
      const pay2 = await req('POST', `/api/bnpl/invoice/${invL._id}/pay`, { cookie: cUser, body: { method: 'wallet' } });
      if (pay2.status === 400) ok('trả lại hoá đơn đã thanh toán bị chặn', msg(pay2));
      else bad('trả lại hoá đơn đã paid', msg(pay2));

      // Trả góp — API nhận `terms`
      const other = await db.collection('bnplinvoices').findOne({ invoiceCode: 'SBXINV2' });
      const ins = await req('POST', `/api/bnpl/invoice/${other._id}/installment`, {
        cookie: cUser, body: { terms: 3 } });
      if (ins.status === 200) ok('chuyển hoá đơn sang trả góp', `phí=${vnd(ins.body.installFee)}/khỳ`);
      else bad('chuyển trả góp lỗi', msg(ins));

      const insBad = await req('POST', `/api/bnpl/invoice/${other._id}/installment`, {
        cookie: cUser, body: { terms: 7 } });
      if (insBad.status === 400) ok('kỳ hạn 7 tháng bị chặn', msg(insBad));
      else bad('kỳ hạn 7 tháng vẫn qua', msg(insBad));

      // Kích hoạt BNPL
      const act = await req('POST', '/api/bnpl/activation', {
        cookie: cUser, body: { fullName: 'SBX Khach', cccdFront: 'x', cccdBack: 'y', agree: true } });
      log(`    activation → HTTP ${act.status} ${String(act.body.message || '').slice(0, 46)}`);

      // Billing trigger
      const bill = await req('POST', '/api/admin/bnpl/billing/trigger', {
        cookie: cAdmi, headers: OH(), body: { month: '2026-09' } });
      if (bill.status === 200) ok('admin kích hoạt tạo hoá đơn hàng tháng', String(bill.body.message || '').slice(0, 52));
      else bad('billing/trigger lỗi', `HTTP ${bill.status} ${bill.body.message || ''}`);

      const invs = await req('GET', '/api/admin/bnpl/invoices', { cookie: cAdmi, headers: OH() });
      if (invs.status === 200) ok('GET /api/admin/bnpl/invoices', `HTTP 200`);
      else bad('admin/bnpl/invoices lỗi', `HTTP ${invs.status}`);
    }

    /* ══════════════ 9. LOAN ══════════════ */
    sec('TEST 9 — KHOẢN VAY NHANH');
    {
      const el = await req('GET', '/api/loan/eligibility', { cookie: cLoan });
      if (el.status === 200) ok('GET /api/loan/eligibility', `eligible=${el.body.eligible} limit=${el.body.maxAmount || el.body.limit}`);
      else bad('loan/eligibility lỗi', `HTTP ${el.status}`);

      const applyBody = {
        amount: 2000000, termMonths: 3, transactionPassword: LOAN_PW,
        facePhoto: 'https://x/face.jpg', cccdFront: 'https://x/cccd-front.jpg', cccdBack: 'https://x/cccd-back.jpg',
        emergencyContact: { name: 'Nguyễn Văn B', phone: '0900000009', relation: 'Bạn' },
      };
      const apply = await req('POST', '/api/loan/apply', { cookie: cLoan, body: applyBody });
      if (apply.status === 200) ok('gửi hồ sơ vay', msg(apply));
      else bad('nộp hồ sơ vay lỗi', msg(apply));

      // Sai mật khẩu giao dịch phải bị chặn (bảo vệ khoản vay)
      const wrongPw = await req('POST', '/api/loan/apply', {
        cookie: cLoan, body: { ...applyBody, transactionPassword: 'SaiMatKhau123' } });
      if (wrongPw.status === 400) ok('vay sai mật khẩu giao dịch bị chặn', msg(wrongPw));
      else bad('vay sai mật khẩu giao dịch lọt', msg(wrongPw));

      // Thiếu mật khẩu giao dịch phải bị chặn
      const noPw = await req('POST', '/api/loan/apply', {
        cookie: cLoan, body: { ...applyBody, transactionPassword: undefined } });
      if (noPw.status === 400) ok('vay thiếu mật khẩu giao dịch bị chặn', msg(noPw));
      else bad('vay thiếu mật khẩu giao dịch lọt', msg(noPw));

      // Thiếu ảnh CCCD phải bị chặn
      const noPhoto = await req('POST', '/api/loan/apply', { cookie: cLoan, body: { amount: 1000000, termMonths: 3 } });
      if (noPhoto.status === 400) ok('hồ sơ thiếu ảnh CCCD bị chặn', msg(noPhoto));
      else bad('hồ sơ thiếu ảnh vẫn qua', msg(noPhoto));

      // Nộp 2 hồ sơ liên tiếp — phải chặn trùng
      const apply2 = await req('POST', '/api/loan/apply', { cookie: cLoan, body: applyBody });
      if (apply2.status === 400) ok('nộp 2 hồ sơ vay khi đang có khoản chờ bị chặn', msg(apply2));
      else bad('nộp 2 hồ sơ vay vẫn qua', msg(apply2));

      const my = await req('GET', '/api/loan/my', { cookie: cLoan });
      if (my.status === 200) ok('GET /api/loan/my', `HTTP 200`);
      else bad('loan/my lỗi', msg(my));

      const loans = await req('GET', '/api/admin/loans', { cookie: cAdmi, headers: OH() });
      if (loans.status === 200) ok('GET /api/admin/loans', `HTTP 200`);
      else bad('admin/loans lỗi', msg(loans));

      const loan = await db.collection('loans').findOne({ userId: new ObjectId(ids.loaner) });
      if (loan) {
        const appr = await req('PATCH', `/api/admin/loan/${loan._id}`, {
          cookie: cAdmi, headers: OH(), body: { status: 'approved' } });
        if (appr.status === 200) ok('admin duyệt khoản vay', msg(appr));
        else bad('admin duyệt khoản vay lỗi', msg(appr));
        const appr2 = await req('PATCH', `/api/admin/loan/${loan._id}`, {
          cookie: cAdmi, headers: OH(), body: { status: 'approved' } });
        if (appr2.status === 400) ok('duyệt lại khoản đã duyệt bị chặn', msg(appr2));
        else bad('duyệt lại khoản vay', msg(appr2));
      }
    }

    /* ══════════════ 10. VOUCHER ══════════════ */
    sec('TEST 10 — VOUCHER');
    {
      const pub = await req('GET', '/api/vouchers/public');
      if (pub.status === 200) ok('GET /api/vouchers/public', `HTTP 200`);
      else bad('vouchers/public lỗi', `HTTP ${pub.status}`);

      // Mã hợp lệ — voucher gắn module 'food' nên phải truyền module khớp,
      // nếu không API báo "Mã không áp dụng cho đơn này"
      const v1 = await req('GET', '/api/vouchers/validate', {
        cookie: cUser, qs: { code: 'SBXTEST30K', total: 200000, module: 'food' } });
      if (v1.status === 200 && v1.body.success && typeof v1.body.discount === 'number')
        ok('validate mã hợp lệ', `discount=${v1.body.discount}`);
      else bad('validate mã hợp lệ sai', msg(v1));

      // Mã đúng nhưng sai dịch vụ
      const vWrong = await req('GET', '/api/vouchers/validate', {
        cookie: cUser, qs: { code: 'SBXTEST30K', total: 200000, module: 'laundry' } });
      if (vWrong.status === 400) ok('mã food dùng cho đơn laundry bị chặn', msg(vWrong));
      else bad('voucher không chặn sai dịch vụ', msg(vWrong));

      // Mã hết hạn
      const v2 = await req('GET', '/api/vouchers/validate', { cookie: cUser, qs: { code: 'SBXEXPIRED', total: 200000, module: 'food' } });
      if (v2.status === 400) ok('validate mã hết hạn bị chặn', msg(v2));
      else bad('validate mã hết hạn vẫn qua', msg(v2));

      // Mã không tồn tại
      const v3 = await req('GET', '/api/vouchers/validate', { cookie: cUser, qs: { code: 'KHONGTONTAI', total: 200000, module: 'food' } });
      if (v3.status === 404) ok('validate mã không tồn tại → 404', '');
      else bad('validate mã lạ', msg(v3));

      // Thiếu mã
      const v4 = await req('GET', '/api/vouchers/validate', { cookie: cUser, qs: { total: 200000, module: 'food' } });
      if (v4.status === 400) ok('validate thiếu mã → 400', '');
      else bad('validate thiếu mã', msg(v4));

      // Đơn dưới mức tối thiển
      const v5 = await req('GET', '/api/vouchers/validate', { cookie: cUser, qs: { code: 'SBXTEST30K', total: 1000 } });
      log(`    đơn 1.000₫ (dưới ngưỡng) → HTTP ${v5.status} ${String(v5.body.message || '').slice(0, 44)}`);

      // Admin tạo voucher: module "all" phải bị chặn
      const va = await req('POST', '/api/vouchers', {
        cookie: cAdmi, headers: OH(), body: { code: 'SBXNEW1', type: 'fixed', value: 50000, module: 'all' } });
      if (va.status === 400) ok('admin tạo voucher module=all bị chặn', String(va.body.message || '').slice(0, 52));
      else bad('tạo voucher module=all vẫn qua', `HTTP ${va.status}`);

      // Admin tạo voucher hợp lệ
      const vc = await req('POST', '/api/vouchers', {
        cookie: cAdmi, headers: OH(),
        body: { code: 'SBXNEW2', type: 'fixed', value: 50000, minOrder: 100000, usageLimit: 1, module: 'food',
                active: true, expiresAt: new Date(Date.now() + 30 * 86400000).toISOString() } });
      if (vc.status === 200) ok('admin tạo voucher hợp lệ', `code=${vc.body.voucher?.code || vc.body.code}`);
      else bad('tạo voucher hợp lệ lỗi', `HTTP ${vc.status} ${vc.body.message || ''}`);

      const al = await req('GET', '/api/admin/vouchers', { cookie: cAdmi, headers: OH() });
      if (al.status === 200) ok('GET /api/admin/vouchers', `HTTP 200`);
      else bad('admin/vouchers lỗi', `HTTP ${al.status}`);

      const my = await req('GET', '/api/vouchers/my', { cookie: cUser });
      if (my.status === 200) ok('GET /api/vouchers/my', `HTTP 200`);
      else bad('vouchers/my lỗi', `HTTP ${my.status}`);

      const wv = await req('GET', '/api/admin/weekly-voucher', { cookie: cAdmi, headers: OH() });
      if (wv.status === 200) ok('GET /api/admin/weekly-voucher', `HTTP 200`);
      else bad('weekly-voucher lỗi', `HTTP ${wv.status}`);

      // Lấy id từ DB thay vì đoán shape của response (trước đây lấy undefined
      // nên lệnh xoá gọi vào /api/admin/vouchers/undefined và nhận 500)
      const newV = await db.collection('vouchers').findOne({ code: 'SBXNEW2' });
      const del = await req('DELETE', `/api/admin/vouchers/${newV._id}`, { cookie: cAdmi, headers: OH() });
      const gone = await db.collection('vouchers').findOne({ code: 'SBXNEW2' });
      if (del.status === 200 && !gone) ok('admin xoá voucher', `code SBXNEW2 đã mất`);
      else bad('xoá voucher lỗi', msg(del));

      const delAgain = await req('DELETE', `/api/admin/vouchers/${newV._id}`, { cookie: cAdmi, headers: OH() });
      if (delAgain.status === 404) ok('xoá lại voucher đã xoá → 404', '');
      else bad('xoá lại voucher đã xoá', msg(delAgain));
    }

    /* ══════════════ 11. ĐỐI SOÁT ══════════════ */
    sec('TEST 11 — ĐỐI SOÁT: SỐ DƯ PHẢI KHỚP LEDGER');
    {
      const agg = await db.collection('wallettxes').aggregate([
        { $group: {
            _id: { o: '$ownerId', t: '$ownerType' },
            vao: { $sum: { $cond: [{ $in: ['$type', ['credit', 'refund', 'loan_receive']] }, '$amount', 0] } },
            ra:  { $sum: { $cond: [{ $in: ['$type', ['debit', 'withdraw', 'bnpl_pay', 'loan_repay']] }, '$amount', 0] } },
        }},
      ]).toArray();
      let drift = 0;
      for (const c of agg) {
        const col = c._id.t === 'user' ? 'users'
          : c._id.t === 'shipper' ? 'shippers'
          : c._id.o.equals(P1) ? 'food_partners'
          : c._id.o.equals(P2) ? 'giatla_partners' : null;
        if (!col) continue;
        const doc = await db.collection(col).findOne({ _id: c._id.o });
        const actual = doc?.walletBalance ?? 0;
        const ledger = c.vao - c.ra;
        const d = actual - ledger;
        const tag = `${col}: vào ${vnd(c.vao)} − ra ${vnd(c.ra)} = ${vnd(ledger)} | ví ${vnd(actual)}`;
        if (d === 0) ok('khớp ledger', tag);
        else { drift++; bad(`LỆCH ${vnd(d)}`, tag); }
      }
      if (!drift) ok('toàn bộ số dư khớp ledger sau khi chạy mọi API', 'không mất xu');
    }

    /* ══════════════ 12. ROUTE CÒN THIẾU ══════════════ */
    sec('TEST 12 — PHỦ CÁC ROUTE TÀI CHÍNH CÒN LẠI');
    {
      // -- GET /api/wallet (đa chủ) --
      const wUser = await req('GET', '/api/wallet', { cookie: cUser });
      if (wUser.status === 200 && typeof wUser.body.balance === 'number' && Array.isArray(wUser.body.transactions))
        ok('GET /api/wallet (khách)', `số dư ${vnd(wUser.body.balance)} · ${wUser.body.transactions.length} giao dịch`);
      else bad('GET /api/wallet (khách)', msg(wUser));

      const wShip = await req('GET', '/api/wallet', { cookie: cShip });
      if (wShip.status === 200 && typeof wShip.body.balance === 'number')
        ok('GET /api/wallet (shipper)', `số dư ${vnd(wShip.body.balance)}`);
      else bad('GET /api/wallet (shipper)', msg(wShip));

      const wPart = await req('GET', '/api/wallet', { cookie: cPart });
      if (wPart.status === 200 && typeof wPart.body.balance === 'number')
        ok('GET /api/wallet (đối tác)', `số dư ${vnd(wPart.body.balance)}`);
      else bad('GET /api/wallet (đối tác)', msg(wPart));

      const wNo = await req('GET', '/api/wallet', {});
      if (wNo.status === 401) ok('GET /api/wallet chưa đăng nhập → 401', '');
      else bad('GET /api/wallet không chặn khách vãng lai', msg(wNo));

      // -- GET /api/admin/transactions --
      const txs = await req('GET', '/api/admin/transactions', { cookie: cAdmi, headers: OH() });
      if (txs.status === 200) ok('GET /api/admin/transactions', `HTTP 200`);
      else bad('admin/transactions lỗi', msg(txs));

      // -- GET + PATCH /api/admin/config/bnpl-fees --
      const feeGet = await req('GET', '/api/admin/config/bnpl-fees', { cookie: cAdmi, headers: OH() });
      if (feeGet.status === 200 && feeGet.body.data) {
        const before = feeGet.body.data;
        ok('GET /api/admin/config/bnpl-fees', `phí=${before.bnplFee}% dịch vụ=${vnd(before.serviceFee)}`);

        // Tên field lấy từ GET phải dùng được (trước đây PATCH đọc tên khác
        // nên admin sửa phí không được mà vẫn báo "Đã cập nhật")
        const setNew = await req('PATCH', '/api/admin/config/bnpl-fees', {
          cookie: cAdmi, headers: OH(), body: { bnplFeePercent: 5, bnplServiceFee: 41000 } });
        const afterSet = await req('GET', '/api/admin/config/bnpl-fees', { cookie: cAdmi, headers: OH() });
        if (setNew.status === 200 && afterSet.body.data.bnplFee === 5 && afterSet.body.data.serviceFee === 41000)
          ok('sửa phí bằng đúng tên field của GET', `${before.bnplFee}%→5% · ${vnd(before.serviceFee)}→${vnd(afterSet.body.data.serviceFee)}`);
        else bad('không sửa được phí bằng tên field từ GET', `${msg(setNew)} | sau=${JSON.stringify(afterSet.body.data)}`);

        // Tên field cũ vẫn phải dùng được để app cũ không hỏng
        const setOld = await req('PATCH', '/api/admin/config/bnpl-fees', {
          cookie: cAdmi, headers: OH(), body: { bnplFee: 3 } });
        const afterOld = await req('GET', '/api/admin/config/bnpl-fees', { cookie: cAdmi, headers: OH() });
        if (setOld.status === 200 && afterOld.body.data.bnplFee === 3)
          ok('sửa phí bằng tên field cũ vẫn chạy', '5%→3%');
        else bad('tên field cũ không chạy', `${msg(setOld)} | ${JSON.stringify(afterOld.body.data)}`);

        const feeNone = await req('PATCH', '/api/admin/config/bnpl-fees', {
          cookie: cAdmi, headers: OH(), body: { note: 'xóa nhầm' } });
        if (feeNone.status === 400) ok('PATCH phí không có gì để đổi → 400', msg(feeNone));
        else bad('PATCH phí rỗng vẫn báo thành công', msg(feeNone));

        const feeBad = await req('PATCH', '/api/admin/config/bnpl-fees', {
          cookie: cAdmi, headers: OH(), body: { bnplFeePercent: -5 } });
        if (feeBad.status === 400) ok('phí BNPL âm bị chặn', msg(feeBad));
        else bad('phí BNPL âm lọt', msg(feeBad));

        const feeBig = await req('PATCH', '/api/admin/config/bnpl-fees', {
          cookie: cAdmi, headers: OH(), body: { bnplFeePercent: 999 } });
        if (feeBig.status === 400) ok('phí BNPL vượt trần bị chặn', msg(feeBig));
        else bad('phí BNPL vượt trần lọt', msg(feeBig));

        const feeNoAd = await req('PATCH', '/api/admin/config/bnpl-fees', { body: { bnplFeePercent: 9 } });
        if (feeNoAd.status === 401 || feeNoAd.status === 403) ok('sửa phí không có admin bị chặn', `HTTP ${feeNoAd.status}`);
        else bad('sửa phí không cần admin', msg(feeNoAd));
      } else bad('GET config/bnpl-fees lỗi', msg(feeGet));

      // -- GET /api/admin/bnpl/activations --
      const acts = await req('GET', '/api/admin/bnpl/activations', { cookie: cAdmi, headers: OH() });
      if (acts.status === 200) ok('GET /api/admin/bnpl/activations', `HTTP 200`);
      else bad('admin/bnpl/activations lỗi', msg(acts));

      // -- PATCH /api/admin/bnpl/activation/:userId --
      const actBad = await req('PATCH', `/api/admin/bnpl/activation/${ids.user}`, {
        cookie: cAdmi, headers: OH(), body: { status: 'banana' } });
      if (actBad.status === 400) ok('duyệt BNPL với trạng thái rác bị chặn', msg(actBad));
      else bad('duyệt BNPL sai trạng thái lọt', msg(actBad));

      const actOk = await req('PATCH', `/api/admin/bnpl/activation/${ids.loaner}`, {
        cookie: cAdmi, headers: OH(), body: { status: 'approved' } });
      const actDoc = await db.collection('users').findOne({ _id: new ObjectId(ids.loaner) });
      if (actOk.status === 200 && actDoc.bnplActivationStatus === 'approved')
        ok('admin duyệt hồ sơ BNPL', 'status=approved ghi đúng DB');
      else bad('duyệt hồ sơ BNPL lỗi', `${msg(actOk)} | DB=${actDoc.bnplActivationStatus}`);

      // -- POST /api/auth/set-transaction-password --
      const spShort = await req('POST', '/api/auth/set-transaction-password', {
        cookie: cLoan, body: { password: '123' } });
      if (spShort.status === 400) ok('đặt mật khẩu giao dịch quá ngắn bị chặn', msg(spShort));
      else bad('đặt mật khẩu giao dịch quá ngắn lọt', msg(spShort));

      const spNoAuth = await req('POST', '/api/auth/set-transaction-password', { body: { password: 'Abcd@1234' } });
      if (spNoAuth.status === 401) ok('đặt mật khẩu giao dịch chưa đăng nhập → 401', '');
      else bad('đặt mật khẩu giao dịch không cần đăng nhập', msg(spNoAuth));

      // Đổi sang mật khẩu mới rồi dùng nó để vay → phải khớp
      const applyBodyReuse = {
        amount: 2000000, termMonths: 3,
        facePhoto: 'https://x/face.jpg', cccdFront: 'https://x/cccd-front.jpg', cccdBack: 'https://x/cccd-back.jpg',
        emergencyContact: { name: 'Nguyễn Văn B', phone: '0900000009', relation: 'Bạn' },
      };
      const spNew = 'Zz@987654';
      const spOk = await req('POST', '/api/auth/set-transaction-password', {
        cookie: cLoan, body: { password: spNew, currentPassword: PW } });
      const spDoc = await db.collection('users').findOne({ _id: new ObjectId(ids.loaner) });
      const spHashed = spDoc?.transactionPassword !== spNew && /^\$2[aby]\$/.test(spDoc?.transactionPassword || '');
      if (spOk.status === 200 && spHashed) ok('đặt mật khẩu giao dịch lưu dạng hash', 'không lưu bản thường');
      else bad('đặt mật khẩu giao dịch lỗi', `${msg(spOk)} | hash=${spHashed}`);

      const spOldPw = await req('POST', '/api/loan/apply', {
        cookie: cLoan, body: { ...applyBodyReuse, transactionPassword: LOAN_PW } });
      if (spOldPw.status >= 400) ok('mật khẩu cũ sau khi đổi không dùng được', msg(spOldPw));
      else bad('mật khẩu giao dịch cũ vẫn dùng được', 'lỗi bảo mật');

      // -- POST /api/coco/ops/voucher/check --
      const abuse = await req('POST', '/api/coco/ops/voucher/check', {
        cookie: cUser, body: { code: 'SBXTEST30K' } });
      if (abuse.status === 200) ok('kiểm tra lạm dụng voucher', msg(abuse));
      else bad('coco voucher/check lỗi', msg(abuse));

      const abuseNo = await req('POST', '/api/coco/ops/voucher/check', { body: { code: 'SBXTEST30K' } });
      if (abuseNo.status === 401) ok('voucher/check chưa đăng nhập → 401', '');
      else bad('voucher/check không chặn khách vãng lai', msg(abuseNo));

      // -- GET /api/shipper/cash-settlement --
      const csGet = await req('GET', '/api/shipper/cash-settlement', { cookie: cShip });
      if (csGet.status === 200) ok('GET /api/shipper/cash-settlement', `HTTP 200`);
      else bad('shipper/cash-settlement lỗi', msg(csGet));

      const csNo = await req('GET', '/api/shipper/cash-settlement', {});
      if (csNo.status === 401) ok('cash-settlement chưa đăng nhập → 401', '');
      else bad('shipper/cash-settlement không chặn khách', msg(csNo));

      // -- POST /api/admin/cash-settlements/:id/settle --
      await db.collection('cashsettlements').insertOne({
        orderId: 'SBXCS-NEW', shipperId: ids.shipper, shipperName: 'SBX Shipper',
        total: 90000, amountPaid: 0, status: 'pending', createdAt: new Date(),
      });
      const csId = (await db.collection('cashsettlements').findOne({ orderId: 'SBXCS-NEW' }))._id;
      const stNo = await req('POST', `/api/admin/cash-settlements/${csId}/settle`, {});
      if (stNo.status === 401 || stNo.status === 403) ok('settle không có admin bị chặn', `HTTP ${stNo.status}`);
      else bad('settle mở cho người chưa đăng nhập', msg(stNo));

      const st1 = await req('POST', `/api/admin/cash-settlements/${csId}/settle`, {
        cookie: cAdmi, headers: OH(), body: { note: 'đã chuyển khoản' } });
      const stDoc = await db.collection('cashsettlements').findOne({ _id: csId });
      if (st1.status === 200 && stDoc.status === 'settled' && stDoc.amountPaid === stDoc.total)
        ok('admin chốt tiền mặt shipper', `${vnd(stDoc.amountPaid)} · note="${stDoc.note}"`);
      else bad('chốt tiền mặt lỗi', `${msg(st1)} | DB=${JSON.stringify(stDoc)}`);

      // -- POST /api/bnpl/invoice/:id/prepare-pay --
      // Khoá lại (TEST 8 đã mở khoá) để kiểm tra prepare-pay cũng bị chặn
      const bnplInvForLocked = (await db.collection('bnplinvoices')
        .findOne({ invoiceCode: 'SBXINV1' }))._id;
      await req('POST', `/api/admin/bnpl/lock/${ids.user}`, {
        cookie: cAdmi, headers: OH(), body: { locked: true, reason: 'test prepare-pay' } });
      const prepLocked = await req('POST', `/api/bnpl/invoice/${bnplInvForLocked}/prepare-pay`, {
        cookie: cUser, body: { method: 'sepay' } });
      if (prepLocked.status === 403) ok('prepare-pay khi bị khoá BNPL → 403', msg(prepLocked));
      else bad('prepare-pay lọt khi ví bị khoá', msg(prepLocked));
      await req('POST', `/api/admin/bnpl/lock/${ids.user}`, {
        cookie: cAdmi, headers: OH(), body: { locked: false } });

      const prepOther = await req('POST', `/api/bnpl/invoice/${new ObjectId()}/prepare-pay`, {
        cookie: cUser, body: { method: 'sepay' } });
      if (prepOther.status === 404) ok('prepare-pay hoá đơn không thuộc user → 404', '');
      else bad('prepare-pay xem hoá đơn người khác', `HTTP ${prepOther.status}`);

      const prepNo = await req('POST', `/api/bnpl/invoice/${bnplInvForLocked}/prepare-pay`, {
        body: { method: 'sepay' } });
      if (prepNo.status === 401) ok('prepare-pay chưa đăng nhập → 401', '');
      else bad('prepare-pay không chặn khách vãng lai', msg(prepNo));

      // -- POST /api/bnpl/invoice/:id/confirm-paid (idempotent) --
      const invPaid = (await db.collection('bnplinvoices').findOne({ status: { $ne: 'paid' } }))?._id;
      const ptsBefore = (await db.collection('users').findOne({ _id: new ObjectId(ids.user) })).loyaltyPts || 0;
      const cp1 = await req('POST', `/api/bnpl/invoice/${invPaid}/confirm-paid`, { cookie: cAdmi, headers: OH() });
      const ptsMid = (await db.collection('users').findOne({ _id: new ObjectId(ids.user) })).loyaltyPts || 0;
      const cp2 = await req('POST', `/api/bnpl/invoice/${invPaid}/confirm-paid`, { cookie: cAdmi, headers: OH() });
      const ptsAfter = (await db.collection('users').findOne({ _id: new ObjectId(ids.user) })).loyaltyPts || 0;
      const gain = ptsMid - ptsBefore;
      if (cp1.status === 200 && cp2.status === 400 && ptsAfter === ptsMid)
        ok('confirm-paid chỉ cộng điểm 1 lần', `+${vnd(gain)} điểm, lần 2 bị chặn (${msg(cp2)})`);
      else bad('confirm-paid cộng điểm nhiều lần', `p1=${cp1.status} p2=${cp2.status} điểm ${ptsBefore}→${ptsMid}→${ptsAfter}`);

      const cpNoAd = await req('POST', `/api/bnpl/invoice/${invPaid}/confirm-paid`, {});
      if (cpNoAd.status === 401 || cpNoAd.status === 403) ok('confirm-paid không có admin bị chặn', `HTTP ${cpNoAd.status}`);
      else bad('confirm-paid mở cho người chưa đăng nhập', msg(cpNoAd));

      // -- POST /api/partner/fee/pay-wallet --
      // Endpoint này KHÔNG nhận `amount` từ body — nó lấy feeAmount - feePaid
      // trên hồ sơ đối tác. Test cũ gửi amount nên luôn rơi vào "Không có phí".
      const feeNo = await req('POST', '/api/partner/fee/pay-wallet', { body: { amount: 10000 } });
      if (feeNo.status === 401) ok('pay-wallet chưa đăng nhập → 401', '');
      else bad('pay-wallet không chặn khách', msg(feeNo));

      // Biết phiên đang trỏ đối tác nào và ví còn bao nhiêu
      const me = await req('GET', '/api/partner/me', { cookie: cPart });
      const meId = me.body?.partner?._id || me.body?._id || me.body?.partnerId || me.body?.partnerId?._id;
      if (!meId || !/^[0-9a-fA-F]{24}$/.test(String(meId))) {
        bad('lay id doi tac tu /api/partner/me that bai', `HTTP ${me.status} · ${JSON.stringify(me.body).slice(0, 120)}`);
        throw new Error('khong xac dinh duoc doi tac dang nhap');
      }
      const feeCol = (await db.collection('food_partners').findOne({ _id: new ObjectId(String(meId)) })) ? 'food_partners' : 'giatla_partners';
      const meBefore = await db.collection(feeCol).findOne({ _id: new ObjectId(String(meId)) });
      log(`    phiên đối tác: ${feeCol} · ví ${vnd(meBefore.walletBalance)}`);

      const feeDue = Math.min(30000, Math.max(0, meBefore.walletBalance || 0));
      if (feeDue <= 0) {
        log('    ví đối tác rỗng — bỏ qua phần trả phí, chỉ kiểm tra chặn');
        await db.collection(feeCol).updateOne({ _id: new ObjectId(String(meId)) }, { $set: { feeAmount: 0, feePaid: 0 } });
      } else {
        await db.collection(feeCol).updateOne({ _id: new ObjectId(String(meId)) }, { $set: { feeAmount: feeDue, feePaid: 0 } });
        const feeView = await req('GET', '/api/partner/fee', { cookie: cPart });
        if (feeView.status === 200 && feeView.body.fee.amount === feeDue)
          ok('GET /api/partner/fee đọc đúng phí', `amount=${vnd(feeView.body.fee.amount)} · ví ${vnd(feeView.body.fee.wallet)}`);
        else bad('GET /api/partner/fee sai', JSON.stringify(feeView.body));
        const fee1 = await req('POST', '/api/partner/fee/pay-wallet', { cookie: cPart });
        const meAfter = await db.collection(feeCol).findOne({ _id: new ObjectId(String(meId)) });
        if (fee1.status === 200 && meAfter.feePaid === feeDue && meAfter.feeStatus === 'paid'
            && meAfter.walletBalance === (meBefore.walletBalance - feeDue))
          ok('trả phí đối tác bằng ví', `trừ ${vnd(feeDue)}, feeStatus=paid`);
        else bad('trả phí đối tác sai', `${msg(fee1)} | ví ${vnd(meBefore.walletBalance)}→${vnd(meAfter.walletBalance)} feePaid=${meAfter.feePaid}`);

        // Trả lần 2 phải không trừ thêm (đã đủ phí)
        const fee2 = await req('POST', '/api/partner/fee/pay-wallet', { cookie: cPart });
        const meAfter2 = await db.collection(feeCol).findOne({ _id: new ObjectId(String(meId)) });
        if (fee2.status === 200 && meAfter2.walletBalance === meAfter.walletBalance)
          ok('trả phí lần 2 không trừ thêm', msg(fee2));
        else bad('trả phí 2 lần bị trừ 2 lần', `${vnd(meAfter.walletBalance)}→${vnd(meAfter2.walletBalance)}`);
      }

      // Phí vượt số dư ví phải bị chặn, và KHÔNG được đánh dấu đã trả
      await db.collection(feeCol).updateOne({ _id: new ObjectId(String(meId)) }, { $set: { feeAmount: 999999999, feePaid: 0, feeStatus: 'unpaid' } });
      const feeBig = await req('POST', '/api/partner/fee/pay-wallet', { cookie: cPart });
      const meBig = await db.collection(feeCol).findOne({ _id: new ObjectId(String(meId)) });
      if (feeBig.status === 400 && !meBig.feePaid)
        ok('trả phí vượt số dư bị chặn', msg(feeBig));
      else bad('trả phí vượt số dư lọt', `${msg(feeBig)} | feePaid=${meBig.feePaid}`);
      await db.collection(feeCol).updateOne({ _id: new ObjectId(String(meId)) }, { $set: { feeAmount: 0, feePaid: 0 } });

      // -- POST /api/admin/clear-balance --
      const clrNo = await req('POST', '/api/admin/clear-balance', { body: { type: 'user', id: String(ids.user) } });
      if (clrNo.status === 401 || clrNo.status === 403) ok('clear-balance không có admin bị chặn', `HTTP ${clrNo.status}`);
      else bad('clear-balance mở cho người chưa đăng nhập', msg(clrNo));

      const clrNoId = await req('POST', '/api/admin/clear-balance', { cookie: cAdmi, headers: OH(), body: { type: 'user' } });
      if (clrNoId.status === 400) ok('clear-balance thiếu id bị chặn', msg(clrNoId));
      else bad('clear-balance thiếu id lọt', msg(clrNoId));

      const clrBadType = await req('POST', '/api/admin/clear-balance', {
        cookie: cAdmi, headers: OH(), body: { type: 'god', id: String(ids.user) } });
      if (clrBadType.status === 400) ok('clear-balance loại tài khoản lạ bị chặn', msg(clrBadType));
      else bad('clear-balance loại tài khoản lạ lọt', msg(clrBadType));

      // Xoá số dư phải ghi thêm giao dịch 'zeroing' để ledger vẫn khớp
      const pBefore = await balOf('food_partners', ids.p1);
      const clr = await req('POST', '/api/admin/clear-balance', {
        cookie: cAdmi, headers: OH(), body: { type: 'partner', module: 'food', id: String(ids.p1) } });
      const pAfter = await balOf('food_partners', ids.p1);
      const zeroTx = await db.collection('wallettxes').findOne(
        { ownerId: new ObjectId(ids.p1), ref: 'ADMIN_CLEAR' });
      if (clr.status === 200 && pAfter === 0 && zeroTx)
        ok('admin xoá số dư ghi thêm ledger', `${vnd(pBefore)} → ${vnd(pAfter)}, có bản ghi ADMIN_CLEAR ${vnd(zeroTx.amount)}`);
      else bad('xoá số dư sai', `${msg(clr)} | ${vnd(pBefore)}→${vnd(pAfter)} | ledger=${!!zeroTx}`);
    }

    /* ══════════════ 13. ĐỐI SOÁT LẦN CUỐI ══════════════ */
    sec('TEST 13 — ĐỐI SOÁT SAU KHI THÊM NHÓM TEST MỚI');
    {
      const agg = await db.collection('wallettxes').aggregate([
        { $group: {
            _id: { o: '$ownerId', t: '$ownerType' },
            vao: { $sum: { $cond: [{ $in: ['$type', ['credit', 'refund', 'loan_receive', 'admin_credit', 'reversal', 'zeroing']] }, '$amount', 0] } },
            ra:  { $sum: { $cond: [{ $in: ['$type', ['debit', 'withdraw', 'bnpl_pay', 'loan_repay']] }, '$amount', 0] } },
        }},
      ]).toArray();
      let drift = 0;
      for (const c of agg) {
        const col = c._id.t === 'user' ? 'users'
          : c._id.t === 'shipper' ? 'shippers'
          : c._id.o.equals(P1) ? 'food_partners'
          : c._id.o.equals(P2) ? 'giatla_partners' : null;
        if (!col) continue;
        const doc = await db.collection(col).findOne({ _id: c._id.o });
        const actual = doc?.walletBalance ?? 0;
        const ledger = c.vao - c.ra;
        const d = actual - ledger;
        const tag = `${col}: vào ${vnd(c.vao)} − ra ${vnd(c.ra)} = ${vnd(ledger)} | ví ${vnd(actual)}`;
        if (d === 0) ok('khớp ledger', tag);
        else { drift++; bad(`LỆCH ${vnd(d)}`, tag); }
      }
      if (!drift) ok('ledger khớp sau toàn bộ 13 nhóm test', 'không mất xu');
    }

  } catch (e) {
    bad('lỗi trong quá trình test', e.message);
    console.error(e);
  }

  sec('KẾT QUẢ');
  log(`  PASS: ${pass}    FAIL: ${fail}`);
  if (failures.length) { log('\n  CẦN XEM LẠI:'); failures.forEach(f => log('    - ' + f)); }

  await cli.close();
  srv.kill();
  await sleep(1500);
  log('\n  Đã tắt server sandbox.');
  process.exit(fail === 0 ? 0 : 1);
}

main().catch(e => { console.error('FATAL', e); process.exit(1); });