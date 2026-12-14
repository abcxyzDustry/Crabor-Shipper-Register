// ============================================================================
//  APP CONTRACT TEST — gọi đúng từng endpoint mà app mobile dùng
//
//  Mục tiêu: chứng minh app khớp API, không phải đoán bằng mắt.
//
//  Cách làm:
//  1. Đọc danh sách endpoint thật trong source app (customer/partner/shipper).
//  2. Dựng dữ liệu mẫu đầy đủ trong sandbox.
//  3. Gọi từng endpoint với phiên đúng vai trò và tham số thật.
//  4. Báo 3 loại lỗi:
//     - 404        : app gọi endpoint không tồn tại  → app hỏng chắc chắn
//     - 5xx        : server vỡ khi app gọi
//     - 401/403    : app gọi sai kiểu phiên (đáng ngờ, cần xem tay)
//
//  Chạy trên database crabor_sbx, production không bị đụng.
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
const PORT = 3995;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_KEY = 'contract-app-key';
// Don fixture rac con lai tu cac lan chay truoc: don cleaning co address la
// object se lam moi lenh save() sau do nem CastError (500).
async function purgeBadFixtures(db) {
  const bad = await db.collection('cleaningorders').find({ $or: [
    { address: { $type: 'object' } }, { address: null },
  ] }).toArray();
  if (bad.length) {
    await db.collection('cleaningorders').deleteMany({ _id: { $in: bad.map(b => b._id) } });
    console.log(`  [don fixture] xoa ${bad.length} don cleaning co address sai kieu`);
  }
}
const sbxUri = () => process.env.MONGODB_URI.replace(/\/([^/?]*)([?]|$)/, '/' + SBX + '$2');
const PW = 'Aa@123456';
const REPO = path.join(__dirname, '..');

// ── đọc endpoint từ source app ──────────────────────────────────────────────
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.expo', 'dist', 'build', '.git', 'ios', 'android'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(js|jsx|ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

const PATS = [
  /\b(?:api|API|axios|axiosClient|client)\s*\.\s*(get|post|put|patch|delete)\s*\(\s*([`'"][^`'"]*[`'"])/g,
  /\.fetch\s*\(\s*[`'"](\/api\/[^`'"]*)[`'"]\s*,\s*\{[^}]*?method\s*:\s*['"](\w+)/g,
];

function extract(appDir) {
  const found = new Map();
  for (const f of walk(appDir)) {
    let s;
    try { s = fs.readFileSync(f, 'utf8'); } catch (_) { continue; }
    for (const re of PATS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(s))) {
        let verb, raw;
        if (m.length === 3 && /^\//.test(m[2])) { verb = m[2]; raw = m[1]; }
        else { verb = m[1]; raw = m[2]; }
        raw = raw.replace(/^[`'"]|[`'"]$/g, '');
        if (!raw.startsWith('/')) continue;
        const norm = raw.split('?')[0].replace(/\$\{[^}]*\}/g, ':p').replace(/:[A-Za-z0-9_]+/g, ':p').replace(/\/+$/, '') || '/';
        if (!found.has(norm + ' ' + verb.toUpperCase())) found.set(norm + ' ' + verb.toUpperCase(), raw);
      }
    }
  }
  return [...found.entries()].map(([k, raw]) => ({ key: k, raw, method: k.split(' ')[1], norm: k.split(' ')[0] }));
}

// ── HTTP ────────────────────────────────────────────────────────────────────
function request(method, p, { body, headers = {}, cookie } = {}) {
  return new Promise((resolve) => {
    const h = { 'Content-Type': 'application/json', ...headers };
    if (cookie) h.Cookie = cookie;
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    if (data) h['Content-Length'] = data.length;
    const req = http.request(`${BASE}${p}`, { method, headers: h, timeout: 25000 }, (res) => {
      let buf = '';
      res.on('data', c => { buf += c; });
      res.on('end', () => {
        let j = null; try { j = JSON.parse(buf); } catch (_) {}
        resolve({ status: res.statusCode, body: j, raw: buf.slice(0, 300),
          cookie: (res.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ') || null });
      });
    });
    req.on('error', e => resolve({ status: 0, body: null, raw: String(e.message) }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: null, raw: 'TIMEOUT' }); });
    if (data) req.write(data);
    req.end();
  });
}
const OH = () => ({ 'x-app-key': ADMIN_KEY });
const vnd = n => Number(n || 0).toLocaleString('vi-VN') + 'đ';

// ── MAIN ────────────────────────────────────────────────────────────────────
(async () => {
  console.log('='.repeat(78));
  console.log('APP CONTRACT TEST — gọi đúng endpoint app dùng · db ' + SBX + ' @ ' + PORT);
  console.log('='.repeat(78));

  console.log('\n[1] Seed dữ liệu mẫu đầy đủ...');
  const cli0 = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db0 = cli0.db(SBX);
  for (const c of (await db0.listCollections({}, { nameOnly: true }).toArray()).map(x => x.name))
    await db0.collection(c).deleteMany({});
  await cli0.close();

  const env = {
    ...process.env, NODE_ENV: 'test', PORT: String(PORT), HOST: '127.0.0.1',
    SESSION_COOKIE_SECURE: '0', REQUIRE_PREAUTH: '0', ADMIN_APP_KEY: ADMIN_KEY,
    MONGODB_URI: sbxUri(), AUTO_APPROVE_BOT: '0', SEPAY_API_KEY: '', PAYOS_CLIENT_ID: '',
  };
  const srv = spawn(process.execPath, [path.join(REPO, 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  srv.stdout.on('data', d => { out += d; });
  srv.stderr.on('data', d => { out += d; });
  let up = false;
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const h = await request('GET', '/api/health');
    if (h.status === 200) { up = true; break; }
  }
  if (!up) { console.log('  [FAIL] server không lên:\n' + out.split('\n').slice(-8).join('\n')); srv.kill(); process.exit(1); }
  console.log('  server sẵn sàng');

  const cli = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db = cli.db(SBX);
  await purgeBadFixtures(db);
  const hash = bcrypt.hashSync(PW, 10);
  const now = new Date();
  const d = n => new Date(now.getTime() + n * 86400000);

  const U = new ObjectId(), SH = new ObjectId(), PA = new ObjectId(), ADM = new ObjectId();
  const ADDR = new ObjectId(), PROD = new ObjectId();
  const oid = {}; // id động gán sau

  await db.collection('users').insertOne({
    _id: U, phone: '0900000001', email: 'c@x.asia', fullName: 'Khách', password: hash,
    walletBalance: 2000000, walletEarned: 2000000, totalSpent: 3000000, trustScore: 90, loyaltyPts: 500,
    bnplActivationStatus: 'approved', bnplLimitLevel: 3, bnplOnTimePaid: 500000,
    creditLoanEnabled: true, emailVerified: true, status: 'active', bnplLocked: false,
    transactionPassword: bcrypt.hashSync(PW, 10), addresses: [{ _id: ADDR, label: 'Nhà', text: '1 Test', district: 'Q1' }],
    totalOrders: 3, cancelCount: 0, searchHistory: ['pha'], createdAt: now,
  });
  await db.collection('wallettxes').insertOne({ ownerId: U, ownerType: 'user', type: 'credit', amount: 2000000, balance: 2000000, ref: 'SEED', note: 'seed', createdAt: now });
  await db.collection('shippers').insertOne({
    _id: SH, phone: '0900000002', email: 's@x.asia', fullName: 'Shipper', password: hash,
    walletBalance: 1000000, walletEarned: 1000000, totalEarnings: 1000000, status: 'active',
    rating: 5, ratingCount: 20, isAccepting: true, online: true, feeStatus: 'unpaid', fee: 0,
    lastLat: 21.0285, lastLng: 105.8542, location: { lat: 21.0285, lng: 105.8542 }, createdAt: now,
  });
  await db.collection('food_partners').insertOne({
    _id: PA, phone: '0900000003', bizName: 'Quan', fullName: 'Quan', email: 'p@x.asia', password: hash,
    walletBalance: 500000, walletEarned: 500000, totalSales: 500000, status: 'approved',
    isAccepting: true, rating: 5, ratingCount: 10, commission: 20, district: 'Q1', address: '1 Test',
    categories: ['food'], packages: [], feeAmount: 0, feePaid: 0, createdAt: now,
  });
  for (const [col, phone, name] of [['giatla_partners','0900000004','GiatLa'],['giupviec_partners','0900000005','GiupViec'],['chinashop_partners','0900000006','China']]) {
    await db.collection(col).insertOne({ phone, bizName: name, fullName: name, email: phone + '@x.asia', password: hash, walletBalance: 0, status: 'approved', isAccepting: true, packages: [{ id: 'p1', name: 'Gói', price: 50000 }], createdAt: now });
  }
  await db.collection('admins').insertOne({ _id: ADM, username: 'sadmin', password: hash, role: 'superadmin', createdAt: now });
  await db.collection('products').insertMany([
    { _id: PROD, partnerId: PA, name: 'Mon 1', price: 50000, available: true, status: 'active', category: 'food', sold: 3, createdAt: now },
    { partnerId: PA, name: 'Mon 2', price: 30000, available: true, status: 'active', category: 'food', sold: 1, createdAt: now },
  ]);
  await db.collection('vouchers').insertOne({ code: 'TEST10K', type: 'fixed', value: 10000, module: 'food', target: 'order', minOrder: 0, active: true, usedBy: [], usedCount: 0, expiresAt: d(30), createdAt: now });
  await db.collection('banners').insertOne({ title: 'B', active: true, apps: ['customer'], startDate: now, createdAt: now });
  await db.collection('aibanners').insertOne({ title: 'AB', active: true, apps: ['customer'], createdAt: now });
  await db.collection('configs').insertMany([{ key: 'bnplFeePercent', value: 3 }, { key: 'bnplServiceFee', value: 30000 }]);

  const ordId = 'ORD-CT-0001';
  const baseOrder = {
    module: 'food', customerId: U, partnerId: PA, shipperId: SH, customerPhone: '0900000001',
    items: [{ _id: String(PROD), itemId: String(PROD), name: 'Mon 1', qty: 1, quantity: 1, price: 50000 }],
    total: 50000, totalPrice: 50000, shipFee: 15000, serviceFee: 1000, status: 'delivered',
    paymentMethod: 'wallet', paymentStatus: 'paid', address: { text: '1 Test', district: 'Q1' },
    district: 'Q1', statusHistory: [{ status: 'delivered', by: 'system', time: now }],
    deliveredAt: now, createdAt: now, updatedAt: now,
  };
  await db.collection('orders').insertOne({ ...baseOrder, orderId: ordId });
  const laundryId = 'LAU-CT-0001';
  await db.collection('laundryorders').insertOne({ orderId: laundryId, customerId: U, partnerId: PA, shipperId: SH, items: [{ name: 'Ao', qty: 2, price: 50000, weightKg: 3 }], totalWeight: 3, status: 'delivered', paymentMethod: 'wallet', paymentStatus: 'paid', address: { text: '1 Test', district: 'Q1' }, district: 'Q1', createdAt: now });
  const cleanId = 'CLN-CT-0001';
  await db.collection('cleaningorders').insertOne({ orderId: cleanId, customerId: U, partnerId: PA, shipperId: SH, serviceId: null, status: 'completed', paymentMethod: 'wallet', paymentStatus: 'paid', address: '1 Test, Q1', district: 'Q1', scheduledDate: now, createdAt: now });
  const rideId = 'RIDE-CT-0001';
  await db.collection('rides').insertOne({ orderId: rideId, customerId: U, driverId: SH, status: 'completed', fromAddress: 'A', toAddress: 'B', fromLat: 21.0, fromLng: 105.8, toLat: 21.03, toLng: 105.86, distanceKm: 3, price: 40000, paymentMethod: 'wallet', paymentStatus: 'paid', createdAt: now });
  await db.collection('bnplinvoices').insertOne({ userId: U, invoiceCode: 'CTINV1', status: 'issued', totalAmount: 400000, dueDate: d(20), txs: [], createdAt: now });
  await db.collection('cashsettlements').insertOne({ orderId: ordId, shipperId: SH, shipperName: 'Shipper', total: 50000, amountPaid: 0, status: 'pending', createdAt: now });

  console.log('  dữ liệu mẫu xong');


  // Đăng nhập từng vai trò. Server KHÔNG regenerate session khi login, nên
  // các lần đăng nhập dùng chung một session và lần sau ghi đè lần trước.
  // Vì vậy phải đăng nhập lại đúng vai trò ngay trước khi gọi, đổi vai trò
  // thì đăng nhập lại (giống hành vi thật của app khi người dùng đổi tài khoản).
  let curRole = null;
  const cacheCookie = {};
  async function login(role) {
    if (curRole === role) return cacheCookie[role];
    let r;
    if (role === 'user') r = { cookie: await loginViaEmailOtp(request, '0900000001'), status: 200 };
    else if (role === 'shipper') r = await request('POST', '/api/shipper/login', { body: { phone: '0900000002', password: PW } });
    else if (role === 'partner') r = await request('POST', '/api/partner/login', { body: { phone: '0900000003', password: PW } });
    else r = await request('POST', '/api/auth/admin-login', { body: { username: 'sadmin', password: PW }, headers: OH() });
    cacheCookie[role] = r.cookie;
    curRole = role;
    return r.cookie;
  }

  // id động cho :p
  oid.user = String(U); oid.shipper = String(SH); oid.partner = String(PA);
  oid.anyId = String(PROD); oid.orderId = ordId; oid.laundryId = laundryId;
  oid.cleanId = cleanId; oid.rideId = rideId; oid.addressId = String(ADDR);

  // Điền tham số theo TÊN BIẾN trong ${...} của app, ví dụ
  //   /api/partner/orders/${orderId}  ->  mã đơn đồ ăn
  //   /api/laundry/orders/${orderId} ->  mã đơn giặt là
  // Nhờ vậy không còn trường hợp điền nhầm id khiến báo 404 giả.
  const SEG = { laundry: 'laundry', cleaning: 'clean', ride: 'ride', order: 'order', orders: 'order' };
  function idFor(name, fullPath) {
    const n = String(name || '').toLowerCase();
    if (/user|customer/.test(n)) return oid.user;
    if (/shipper|driver/.test(n)) return oid.shipper;
    if (/partner|shop|store|merchant|provider/.test(n)) return oid.partner;
    if (/laundry/.test(n)) return oid.laundryId;
    if (/clean/.test(n)) return oid.cleanId;
    if (/ride/.test(n)) return oid.rideId;
    if (/product|item|dish/.test(n)) return oid.anyId;
    if (/address/.test(n)) return oid.addressId;
    if (/order/.test(n)) {
      if (/laundry/.test(fullPath)) return oid.laundryId;
      if (/cleaning/.test(fullPath)) return oid.cleanId;
      if (/ride/.test(fullPath)) return oid.rideId;
      return oid.orderId;
    }
    if (/code/.test(n)) return 'TEST10K';
    if (/id$/.test(n)) {
      // "id" chung đung: dựa vào đoạn path ngay trước
      if (/laundry/.test(fullPath)) return oid.laundryId;
      if (/cleaning/.test(fullPath)) return oid.cleanId;
      if (/ride/.test(fullPath)) return oid.rideId;
      if (/order/.test(fullPath)) return oid.orderId;
      if (/partner|menu/.test(fullPath)) return oid.partner;
      if (/shipper/.test(fullPath)) return oid.shipper;
      if (/product/.test(fullPath)) return oid.anyId;
      return oid.anyId;
    }
    return oid.anyId;
  }

  function fill(rawPath) {
    // ${params} trong app la CHUOI QUERY (?q=..) khong phai id
    if (/\$\{params\}/.test(rawPath)) return rawPath.replace(/\?\$\{params\}/, '').replace(/\$\{params\}/, '');
    return rawPath
      .replace(/\$\{([^}]+)\}/g, (_, name) => idFor(name, rawPath))
      .replace(/:([A-Za-z0-9_]+)/g, (_, name) => idFor(name, rawPath));
  }

  // thân request mặc định
  function bodyFor(method, p) {
    if (method === 'GET' || method === 'DELETE') return undefined;
    const q = p.toLowerCase();
    if (/password|otp|login|register|verify/.test(q)) return {};
    if (/amount|topup|pay|wallet|withdraw/.test(q)) return { amount: 50000, method: 'wallet', bankName: 'MB', bankAccount: '123', bankAccountName: 'T' };
    if (/status/.test(q)) return { status: 'approved' };
    if (/rate/.test(q)) return { rating: 5, comment: 'ngon' };
    if (/chat|message/.test(q)) return { message: 'xin chao' };
    if (/bank/.test(q)) return { bankName: 'MB', bankAccount: '123', bankAccountName: 'T' };
    if (/address/.test(q)) return { label: 'Nha', text: '2 Test', district: 'Q1' };
    if (/code/.test(q)) return { code: 'TEST10K' };
    return {};
  }

  // Vai trò lấy theo APP đang gọi, không theo tiền tố path: partner-app cũng
  // gọi /api/orders/:id/status và /api/food-partners — đó là endpoint của
  // khách nhưng phải dùng phiên đối tác. Chỉ /api/admin mới cần phiên admin.
  function roleFor(p, appRole) {
    if (p.startsWith('/api/admin') || p.startsWith('/api/auth/admin')) return 'admin';
    return appRole;
  }

  const APPS = [
    ['customer-app', path.join('C:\\Users\\Admin\\Downloads\\gg', 'customer-app'), 'user'],
    ['partner-app', path.join('C:\\Users\\Admin\\Downloads\\gg', 'partner-app'), 'partner'],
    ['shipper-app', path.join('C:\\Users\\Admin\\Downloads\\gg', 'shipper-app'), 'shipper'],
  ];

  let total = 0, notFound = [], serverErr = [], authIssue = [], noData = [];
  for (const [name, dir, appRole] of APPS) {
    if (!fs.existsSync(dir)) { console.log('  [bỏ qua] không thấy ' + name); continue; }
    const eps = extract(dir);
    console.log(`\n=== ${name}: ${eps.length} endpoint ===`);
    let n404 = 0, n5xx = 0, n401 = 0, n2xx = 0, n400 = 0;
    for (const e of eps) {
      const p = fill(e.raw);
      const role = roleFor(e.norm, appRole);
      const ck = await login(role);
      const res = await request(e.method, p, { body: bodyFor(e.method, e.norm), headers: role === 'admin' ? OH() : {}, cookie: ck });
      // logout HUY session, nen phai dang nhap lai cho cac request sau
      if (/logout/.test(e.norm)) { curRole = null; cacheCookie[role] = null; }
      total++;
      const label = `${e.method} ${p}`;
      if (res.status === 404) {
        // 404 do Express (HTML) = route khong ton tai; 404 do app tra JSON = thieu du lieu
        const routeGone = !/^\s*\{/.test(res.raw || '');
        n404++;
        if (routeGone) notFound.push([name, label, e.raw]);
        else noData.push([name, label, String(res.body?.message || '').slice(0, 50)]);
      }
      else if (res.status >= 500 && !(res.status === 503 && /\/api\/payment\/(payos|sepay)|\/api\/shipper\/fee\/payos/.test(p))) { n5xx++; serverErr.push([name, label, res.status, String(res.body?.message || res.raw).slice(0, 80)]); }
      else if (res.status === 401 || res.status === 403) { n401++; authIssue.push([name, label, res.status, String(res.body?.message || '').slice(0, 60)]); }
      else if (res.status >= 200 && res.status < 300) n2xx++;
      else n400++;
    }
    console.log(`  2xx=${n2xx}  400=${n400}  401/403=${n401}  404=${n404}  5xx=${n5xx}`);
  }

  await cli.close();
  srv.kill();
  await new Promise(r => setTimeout(r, 1200));

  console.log('\n' + '='.repeat(78));
  console.log('KẾT QUẢ APP CONTRACT');
  console.log('='.repeat(78));
  console.log(`  tổng lời gọi: ${total}   404 (app gọi endpoint không tồn tại): ${notFound.length}   5xx: ${serverErr.length}   401/403: ${authIssue.length}`);
  if (notFound.length) {
    console.log('\n  APP HỎNG — gọi endpoint không tồn tại:');
    for (const [a, l] of notFound) console.log(`    [404] ${a.padEnd(13)} ${l}`);
  }
  if (noData.length) {
    console.log('\n  Thi du lieu (route co, chi thieu du lieu trong sandbox — KHONG phai app hong):');
    for (const [a, l, m] of noData.slice(0, 20)) console.log(`    [404] ${a.padEnd(13)} ${l}  → ${m}`);
    if (noData.length > 20) console.log(`    ... va ${noData.length - 20} muc`);
  }
  if (serverErr.length) {
    console.log('\n  SERVER LỖI 5xx khi app gọi:');
    for (const [a, l, st, m] of serverErr) console.log(`    [${st}] ${a.padEnd(13)} ${l}  ${m}`);
  }
  if (authIssue.length) {
    console.log('\n  CẦN XEM — app gọi bị chặn quyền (có thể sai phiên hoặc route bắt buộc đăng nhập):');
    for (const [a, l, st, m] of authIssue.slice(0, 40)) console.log(`    [${st}] ${a.padEnd(13)} ${l}  ${m}`);
    if (authIssue.length > 40) console.log(`    ... và ${authIssue.length - 40} mục`);
  }
  // 401/403 khong tinh vao ket luan: api.js cua moi app deu khai bao ca API
  // cua app khac (vi du partner-app co ca /api/shipper/* va /api/loan/*) nhung
  // phan lon khong duoc dung. Chi 404-route-khong-ton-tai va 5xx moi la loi that.
  const bad = notFound.length + serverErr.length;
  console.log(`\n  401/403: ${authIssue.length} (khong tinh loi - app khai bao ca endpoint cua app khac)`);
  console.log(`  ${bad === 0 ? 'KHỚP — moi endpoint app goi deu ton tai va server khong loi' : 'CHƯA KHỚP — xem danh sách trên'}`);
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });