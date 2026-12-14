// ============================================================================
//  QUÉT TOÀN BỘ API — sandbox tự động
//
//  Đọc danh sách route thật từ server.js, dựng dữ liệu mẫu, rồi gọi TỪNG route
//  và tự kiểm tra. Hai lượt:
//
//    Lượt 1 — KHÔNG đăng nhập: route nào trả 200/2xx thì đáng ngờ (lộ quyền).
//    Lượt 2 — CÓ đăng nhập lần lượt theo vai trò: route nào trả 500 là lỗi.
//
//  Nguyên tắc: KHÔNG gửi chữ ký thanh toán hợp lệ, không gọi endpoint nguy hiểm
//  ngoài DB sandbox. Toàn bộ chạy trên database crabor_sbx, production không bị đụng.
// ============================================================================
require('dotenv').config();
const http = require('http');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const { loginViaEmailOtp } = require('./_otp-login');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');

const SBX = 'crabor_sbx';
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_KEY = 'sweep-app-key';
const sbxUri = () => process.env.MONGODB_URI.replace(/\/([^/?]*)([?]|$)/, '/' + SBX + '$2');

let pass = 0;
const fails = [];
const ok = (t, d = '') => { pass++; console.log(`  [PASS] ${t}${d ? '  — ' + d : ''}`); };
const bad = (t, d = '') => { fails.push(t + ' — ' + d); console.log(`  [FAIL] ${t}  — ${d}`); };
const log = (s = '') => console.log(s);
const sec = (s) => log(`\n${'='.repeat(78)}\n${s}\n${'='.repeat(78)}`);

// ── HTTP ────────────────────────────────────────────────────────────────────
function request(method, path_, { body, headers = {}, cookie } = {}) {
  return new Promise((resolve) => {
    const h = { 'Content-Type': 'application/json', ...headers };
    if (cookie) h.Cookie = cookie;
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    if (data) h['Content-Length'] = data.length;
    const req = http.request(`${BASE}${path_}`, { method, headers: h, timeout: 30000 }, (res) => {
      let buf = '';
      res.on('data', c => { buf += c; });
      res.on('end', () => {
        let j = null;
        try { j = JSON.parse(buf); } catch (_) {}
        resolve({
          status: res.statusCode, body: j, raw: buf.slice(0, 400),
          cookie: (res.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ') || null,
          ctype: res.headers['content-type'] || '',
        });
      });
    });
    req.on('error', e => resolve({ status: 0, body: null, raw: String(e.message), cookie: null }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: null, raw: 'TIMEOUT', cookie: null }); });
    if (data) req.write(data);
    req.end();
  });
}

const vnd = (n) => Number(n || 0).toLocaleString('vi-VN') + 'đ';

// ── Đọc route thật từ server.js ─────────────────────────────────────────────
function extractRoutes() {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const lines = src.split('\n');
  const out = [];
  const re = /app\.(get|post|patch|put|delete)\(\s*['"](\/api\/[^'"]+)['"]\s*,?\s*([^\n]{0,140})/;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    out.push({
      method: m[1].toUpperCase(),
      path: m[2],
      line: i + 1,
      guard: ['adminAuth', 'requireApp', 'requireAdmin', 'requireAuth'].filter(g => m[3].includes(g)),
      src: lines[i].trim().slice(0, 160),
    });
  }
  return out;
}

// ── Bơm tham số vào path ───────────────────────────────────────────────────
function fillPath(p, ids, query) {
  const out = p.replace(/:([A-Za-z0-9_]+)(\?)?/g, (m, name) => {
    const key = name.toLowerCase();
    if (/user|customer|uid/.test(key)) return ids.user;
    if (/shipper|driver/.test(key)) return ids.shipper;
    if (/partner|shop|store|merchant/.test(key)) return ids.partner;
    if (/admin/.test(key)) return ids.admin;
    if (/order/.test(key)) return ids.orderId;
    if (/product|item|dish|food/.test(key)) return ids.productId;
    if (/voucher|coupon|promo/.test(key)) return ids.voucherId;
    if (/banner/.test(key)) return ids.bannerId;
    if (/invoice/.test(key)) return ids.invoiceId;
    if (/loan/.test(key)) return ids.loanId;
    if (/settlement/.test(key)) return ids.settlementId;
    if (/queue/.test(key)) return ids.queueId;
    if (/address/.test(key)) return ids.addressId;
    if (/type|kind|category/.test(key)) return 'food';
    if (/status/.test(key)) return 'pending';
    return ids.anyId;
  });
  return query ? out + (out.includes('?') ? '&' : '?') + query : out;
}

// ── Thân request mặc định theo method ──────────────────────────────────────
function defaultBody(method, p) {
  const pl = p.toLowerCase();
  if (method === 'GET' || method === 'DELETE') return undefined;
  const looksLikeAuth = /password|otp|login|register|set-|verify|send-/.test(pl);
  if (looksLikeAuth) return {};
  if (/amount|topup|wallet|pay/.test(pl)) return { amount: 50000, method: 'wallet' };
  if (/status/.test(pl)) return { status: 'approved' };
  if (/query|search/.test(pl)) return { query: 'pho' };
  if (/chat|message/.test(pl)) return { message: 'xin chào' };
  if (/rating|review/.test(pl)) return { rating: 5, comment: 'ngon' };
  if (/bank/.test(pl)) return { bankName: 'MB', bankAccount: '123456789', bankAccountName: 'TEST' };
  if (/address/.test(pl)) return { label: 'Nhà', text: '1 Test', district: 'Q1' };
  return {};
}

// ── Fixture ────────────────────────────────────────────────────────────────
async function resetAndSeed() {
  const cli = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db = cli.db(SBX);
  const cols = (await db.listCollections({}, { nameOnly: true }).toArray()).map(c => c.name);
  for (const c of cols) await db.collection(c).deleteMany({});

  const hash = bcrypt.hashSync('Aa@123456', 10);
  const now = new Date();
  const d = (n) => new Date(now.getTime() + n * 86400000);
  const ids = {
    user: new ObjectId(), shipper: new ObjectId(), partner: new ObjectId(),
    p2: new ObjectId(), p3: new ObjectId(), p4: new ObjectId(), admin: new ObjectId(),
    orderId: 'ORD-SWEEP-0001', productId: new ObjectId(), voucherId: new ObjectId(),
    bannerId: new ObjectId(), invoiceId: new ObjectId(), loanId: new ObjectId(),
    settlementId: new ObjectId(), queueId: new ObjectId(), addressId: new ObjectId(),
    anyId: new ObjectId(),
  };

  await db.collection('users').insertOne({
    _id: ids.user, phone: '0900000001', email: 'sweep@crabor.asia', fullName: 'Sweep Khach',
    password: hash, walletBalance: 5000000, walletEarned: 5000000, totalSpent: 12000000,
    trustScore: 90, loyaltyPts: 5000, bnplActivationStatus: 'approved', bnplLimitLevel: 3,
    bnplOnTimePaid: 600000, creditLoanEnabled: true, emailVerified: true, status: 'active',
    transactionPassword: bcrypt.hashSync('Aa@123456', 10), bnplLocked: false,
    cancelCount: 0, totalOrders: 20, searchHistory: ['pha'], isNewUser: false,
    createdAt: now, updatedAt: now,
  });
  await db.collection('shippers').insertOne({
    _id: ids.shipper, phone: '0900000002', email: 'sweepship@crabor.asia', fullName: 'Sweep Shipper',
    password: hash, walletBalance: 3000000, walletEarned: 3000000, totalEarnings: 3000000,
    status: 'active', rating: 4.9, ratingCount: 30, isAccepting: true, createdAt: now,
  });
  const partners = [
    ['food_partners', ids.partner, '0900000003', 'Sweep Quan An', 2000000],
    ['giatla_partners', ids.p2, '0900000004', 'Sweep Giat La', 1000000],
    ['giupviec_partners', ids.p3, '0900000005', 'Sweep Giup Viec', 500000],
    ['chinashop_partners', ids.p4, '0900000006', 'Sweep China', 700000],
  ];
  for (const [col, _id, phone, bizName, bal] of partners) {
    await db.collection(col).insertOne({
      _id, phone, bizName, fullName: bizName, email: phone + '@crabor.asia',
      password: hash, walletBalance: bal, walletEarned: bal, totalSales: bal,
      status: 'approved', isAccepting: true, rating: 4.8, ratingCount: 20,
      commission: 20, district: 'Q1', address: '1 Test', createdAt: now,
    });
  }
  await db.collection('admins').insertOne({
    _id: ids.admin, username: 'sweepadmin', password: hash, role: 'superadmin', createdAt: now,
  });

  await db.collection('products').insertOne({
    _id: ids.productId, partnerId: ids.partner, name: 'Món Test', price: 50000,
    status: 'active', category: 'food', createdAt: now,
  });
  await db.collection('orders').insertOne({
    _id: ids.anyId, orderId: ids.orderId, customerId: ids.user, customerPhone: '0900000001',
    partnerId: ids.partner, shipperId: ids.shipper, items: [{ productId: ids.productId, name: 'Món Test', qty: 1, price: 50000 }],
    totalPrice: 50000, subtotal: 50000, shipFee: 0, status: 'pending', paymentMethod: 'wallet',
    address: { text: '1 Test', district: 'Q1' }, createdAt: now, updatedAt: now,
  });
  await db.collection('vouchers').insertOne({
    _id: ids.voucherId, code: 'SWEEPTEST', type: 'fixed', value: 10000, module: 'food',
    target: 'order', minOrder: 0, active: true, usedBy: [], usedCount: 0,
    expiresAt: d(30), createdAt: now,
  });
  await db.collection('aibanners').insertOne({
    _id: ids.bannerId, title: 'Banner Test', active: true, apps: ['customer'], createdAt: now,
  });
  await db.collection('bnplinvoices').insertOne({
    _id: ids.invoiceId, userId: ids.user, invoiceCode: 'SWEEPINV1', status: 'issued',
    totalAmount: 400000, dueDate: d(20), txs: [], createdAt: now,
  });
  await db.collection('loans').insertOne({
    _id: ids.loanId, userId: ids.user, amount: 1000000, termMonths: 3,
    status: 'pending', createdAt: now,
  });
  await db.collection('cashsettlements').insertOne({
    _id: ids.settlementId, orderId: ids.orderId, shipperId: ids.shipper, shipperName: 'Sweep Shipper',
    total: 90000, amountPaid: 0, status: 'pending', createdAt: now,
  });
  await db.collection('walletqueues').insertOne({
    _id: ids.queueId, orderId: ids.orderId, recipientId: ids.shipper, recipientType: 'shipper',
    amount: 70000, status: 'pending', createdAt: now,
  });
  await db.collection('users').updateOne({ _id: ids.user },
    { $set: { addresses: [{ _id: ids.addressId, label: 'Nhà', text: '1 Test', district: 'Q1' }] } });

  await cli.close();
  return ids;
}

// ── Chạy server sandbox ────────────────────────────────────────────────────
function startServer() {
  const env = {
    ...process.env, NODE_ENV: 'test', PORT: String(PORT), HOST: '127.0.0.1',
    SESSION_COOKIE_SECURE: '0', REQUIRE_PREAUTH: '0', ADMIN_APP_KEY: ADMIN_KEY,
    MONGODB_URI: sbxUri(), AUTO_APPROVE_BOT: '0', SEPAY_API_KEY: '', PAYOS_CLIENT_ID: '',
  };
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  // Giu 60 dong cuoi cua stderr. Truoc day bo qua hoan toan nen khi server
  // chet giua chung ta chi thay "khong phan hoi" tren 408 route ma khong
  // biet nguyen nhan.
  const tail = [];
  const keep = (buf) => {
    tail.push(...String(buf).split(/\r?\n/).filter(Boolean));
    if (tail.length > 60) tail.splice(0, tail.length - 60);
  };
  p.stdout.on('data', keep);
  p.stderr.on('data', keep);
  p.on('exit', (code, sig) => {
    if (code === 0 || !tail.length) return;
    console.log('\n  [SERVER CHET] code=' + code + ' signal=' + sig);
    console.log('  60 dong stderr cuoi:');
    tail.forEach(l => console.log('    | ' + l));
  });
  return p;
}

(async () => {
  sec('QUÉT TOÀN BỘ API — ' + SBX + ' @ cổng ' + PORT);
  log('  Database production KHÔNG bị đụng.');

  log('\n[1] Seed dữ liệu mẫu...');
  const ids = await resetAndSeed();
  log('    xong');

  log('[2] Khởi động server sandbox...');
  const srv = startServer();
  let up = false;
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const h = await request('GET', '/api/health');
    if (h.status === 200) { up = true; break; }
  }
  if (!up) { bad('server sandbox không khởi động'); srv.kill(); process.exit(1); }
  ok('server sẵn sàng');

  const cli = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db = cli.db(SBX);

  // Đăng nhập các vai trò
  const OH = () => ({ 'x-app-key': ADMIN_KEY });
  const cUser = await loginViaEmailOtp(request, '0900000001');
  const cShip = (await request('POST', '/api/shipper/login', { body: { phone: '0900000002', password: 'Aa@123456' } })).cookie;
  const cPart = (await request('POST', '/api/partner/login', { body: { phone: '0900000003', password: 'Aa@123456' } })).cookie;
  const cAdmi = (await request('POST', '/api/auth/admin-login',
    { body: { username: 'sweepadmin', password: 'Aa@123456' }, headers: OH() })).cookie;
  for (const [n, c] of [['khách', cUser], ['shipper', cShip], ['đối tác', cPart], ['admin', cAdmi]])
    if (c) log(`    phiên ${n}: có`); else bad(`đăng nhập ${n} thất bại`);

  const routes = extractRoutes();
  log(`\n[3] Quét ${routes.length} route tìm thấy trong server.js`);

  // ── LƯỢT 1: không đăng nhập — phát hiện lộ quyền ────────────────────────
  sec('LƯỢT 1 — GỌI KHÔNG ĐĂNG NHẬP (route nào đáng ngờ trả 200)');
  // Route cong khai hop le: tra 200 cho khach vang lai la dung.
  // Moi them route cong khai thi them vao day.
  // Route cong khai HOP LE: tra 200 cho khach vang lai la dung.
  // Khi mo route cong khai moi, them vao day de khong bao loi nham.
  const PUBLIC_OK = new RegExp('^/api/(' + [
    'health',  // suc khoe
    'auth\\/[^/]+',  // OTP, register, login, verify, logout, google
    'banners',
    'public\\/[^/]+',
    'food-partners',
    'food-partners\\/[^/]+',
    'products',
    'products\\/[^/]+',
    'laundry\\/(partners|services|store)',
    'laundry\\/provider\\/[^/]+',
    'cleaning\\/(services|providers|providers\\/[^/]+|providers\\/[^/]+\\/services)',
    'ride\\/(estimate|drivers|surge)',
    'map\\/[^/]+',
    'vouchers\\/(public|validate)',
    'vouchers\\/my',  // danh sach voucher dang chay, cong khai
    'laundry\\/providers',
    'shipper\\/check-account',      // kiem tra tai khoan khi dang ky
    'loyalty\\/levels',
    'banks',
    'flash-deals',
    'surge',
    'shipper\\/heatmap',  // ban do shipper, cong khai
    'sepay\\/config',
    'webhook\\/sepay',
    'nova\\/partner\\/[^/]+\\/status',
    'coco\\/ops\\/(pricing|growth)',
    'payment\\/methods',
    'support\\/(config|faq)',
    'search',
    'reviews',
    'reviews\\/[^/]+',
    'social\\/(comments|posts|posts\\/[^/]+\\/comments)',
    'notifications\\/unread-count',  // tra so chua doc, khong lo du lieu
    'users\\/push-token',  // tra 200 kem ly do not_logged_in
    'partner\\/check-account',  // cong cu kiem tra tai khoan khi dang ky
  ].join('|') + ')');

  const leak = [];
  const svc503 = [];
  let checked1 = 0;
  for (const r of routes) {
    const p = fillPath(r.path, ids, '');
    const res = await request(r.method, p, { body: defaultBody(r.method, r.path), headers: OH() });
    checked1++;
    if (res.status === 0) { bad(`${r.method} ${r.path}`, 'không phản hồi'); continue; }
    if (res.status >= 200 && res.status < 300 && !PUBLIC_OK.test(p)) {
      leak.push({ r, p, res });
    }
    if (res.status >= 500 && res.status !== 503) {
      bad(`${r.method} ${r.path} (không đăng nhập)`, `HTTP ${res.status} · ${String(res.body?.message || res.raw).slice(0, 90)}`);
    }
    if (res.status === 503) svc503.push(`${r.method} ${r.path}`);
  }
  log(`  đã gọi ${checked1} route`);
  if (leak.length) {
    for (const x of leak.slice(0, 25))
      bad(`LỘ QUYỀN ${x.r.method} ${x.r.path}`, `HTTP ${x.res.status} · d${x.r.line}`);
    if (leak.length > 25) log(`  ... và ${leak.length - 25} route khác`);
  } else ok('không route nào trả 200 khi chưa đăng nhập');

  // ── LƯỢT 2: có đăng nhập — phát hiện 500 ────────────────────────────────
  sec('LƯỢT 2 — GỌI CÓ ĐĂNG NHẬP (phải không có 500)');
  const SESSIONS = { user: cUser, shipper: cShip, partner: cPart, admin: cAdmi };
  const five = [];
  let checked2 = 0;
  const byStatus = {};
  for (const r of routes) {
    // chọn phiên hợp lý theo tiền tố path
    let who = 'user';
    if (r.path.startsWith('/api/admin') || r.path.startsWith('/api/auth/admin')) who = 'admin';
    else if (/^\/api\/shipper/.test(r.path)) who = 'shipper';
    else if (/^\/api\/partner/.test(r.path)) who = 'partner';
    const cookie = SESSIONS[who];
    const p = fillPath(r.path, ids, '');
    const headers = who === 'admin' ? OH() : {};
    const res = await request(r.method, p, { body: defaultBody(r.method, r.path), headers, cookie });
    checked2++;
    byStatus[res.status] = (byStatus[res.status] || 0) + 1;
    if (res.status === 0) { bad(`${r.method} ${r.path} (${who})`, 'không phản hồi'); continue; }
    if (res.status === 503) { svc503.push(`${r.method} ${r.path}`); continue; }
    if (res.status >= 500)
      five.push({ r, p, who, res });
  }
  log(`  đã gọi ${checked2} route · phân bố mã: ` +
    Object.entries(byStatus).sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}:${v}`).join(' '));
  if (svc503.length)
    log(`  ${svc503.length} route tra 503 (dịch vụ ngoài chưa cấu hình — không tính là lỗi):`);
  if (five.length) {
    for (const x of five.slice(0, 30))
      bad(`500 ${x.r.method} ${x.r.path}`, `d${x.r.line} · ${x.who} · ${String(x.res.body?.message || x.res.raw).slice(0, 95)}`);
    if (five.length > 30) log(`  ... và ${five.length - 30} route khác trả 500`);
  } else ok('không route nào trả 5xx khi đã đăng nhập');

  await cli.close();
  srv.kill();
  await new Promise(r => setTimeout(r, 1500));

  sec('KẾT QUẢ QUÉT');
  log(`  PASS: ${pass}    FAIL: ${fails.length}`);
  if (fails.length) { log('\n  CẦN XEM:'); fails.slice(0, 60).forEach(f => log('    - ' + f)); }
  log('\n  Đã tắt server sandbox.');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });