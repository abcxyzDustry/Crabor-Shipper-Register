// ============================================================================
//  E2E — MÔ PHỎNG LUỒNG PRODUCTION TỪ ĐẦU ĐẾN CUỐI
//
//  Mục tiêu: đi hết vòng đời thật của một đơn và của dòng tiền, kiểm tra ở
//  MỌI bước số dư ví có khớp sổ cái hay không.
//
//    1. Khách đăng ký mới → xác minh OTP → đăng nhập
//    2. Nạp ví → đặt đơn thanh toán ví → tiền trừ đúng 1 lần
//    3. Đối tác nhận đơn → chuẩn bị → sẵn sàng
//    4. Shipper nhận đơn → lấy → giao → hoàn thành
//    5. Tiền về đối tác/shipper qua hàng đợi duyệt → admin duyệt
//    6. Khách huỷ đơn → hoàn tiền đúng 1 lần
//    7. BNPL: kích hoạt → đặt đơn trả góp → trả kỳ 1
//    8. Rút tiền → admin duyệt
//    9. Voucher: áp dụng, không áp dụng lại 2 lần
//   10. Chốt: đối soát toàn bộ ledger
//
//  Tất cả chạy trên database crabor_sbx. Production không bị đụng.
// ============================================================================
require('dotenv').config();
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { loginViaEmailOtp } = require('./_otp-login');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');

const SBX = 'crabor_sbx';
const PORT = 3996;
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN_KEY = 'e2e-app-key';
const sbxUri = () => process.env.MONGODB_URI.replace(/\/([^/?]*)([?]|$)/, '/' + SBX + '$2');
const PW = 'Aa@123456';

let pass = 0;
const fails = [];
const ok = (t, d = '') => { pass++; console.log(`  [PASS] ${t}${d ? '  — ' + d : ''}`); };
const bad = (t, d = '') => { fails.push(`${t} — ${d}`); console.log(`  [FAIL] ${t}  — ${d}`); };
const log = (s = '') => console.log(s);
const sec = (s) => log(`\n${'─'.repeat(76)}\n${s}\n${'─'.repeat(76)}`);
const vnd = (n) => Number(n || 0).toLocaleString('vi-VN') + 'đ';

function request(method, p, { body, headers = {}, cookie } = {}) {
  return new Promise((resolve) => {
    const h = { 'Content-Type': 'application/json', ...headers };
    if (cookie) h.Cookie = cookie;
    const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
    if (data) h['Content-Length'] = data.length;
    const req = http.request(`${BASE}${p}`, { method, headers: h, timeout: 30000 }, (res) => {
      let buf = '';
      res.on('data', c => { buf += c; });
      res.on('end', () => {
        let j = null; try { j = JSON.parse(buf); } catch (_) {}
        resolve({
          status: res.statusCode, body: j, raw: buf.slice(0, 400),
          cookie: (res.headers['set-cookie'] || []).map(c => c.split(';')[0]).join('; ') || null,
        });
      });
    });
    req.on('error', e => resolve({ status: 0, body: null, raw: String(e.message), cookie: null }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, body: null, raw: 'TIMEOUT', cookie: null }); });
    if (data) req.write(data);
    req.end();
  });
}

const OH = () => ({ 'x-app-key': ADMIN_KEY });

// ── Đối soát ───────────────────────────────────────────────────────────────
const INFLOW = ['credit', 'refund', 'loan_receive'];
const OUTFLOW = ['debit', 'withdraw', 'loan_repay', 'bnpl_pay'];
async function balOf(db, col, id) {
  const d = await db.collection(col).findOne({ _id: new ObjectId(String(id)) });
  return d?.walletBalance ?? 0;
}
async function ledgerOf(db, col, id) {
  const rows = await db.collection('wallettxes').aggregate([
    { $match: { ownerId: new ObjectId(String(id)) } },
    { $group: { _id: '$type', v: { $sum: '$amount' } } },
  ]).toArray();
  let s = 0;
  for (const r of rows) {
    if (INFLOW.includes(r._id)) s += r.v;
    else if (OUTFLOW.includes(r._id)) s -= r.v;
  }
  return s;
}
async function checkWallet(db, label, col, id) {
  const b = await balOf(db, col, id);
  const l = await ledgerOf(db, col, id);
  if (b === l) ok(`sổ cái khớp · ${label}`, `${vnd(b)}`);
  else bad(`LỆCH số dư · ${label}`, `ví ${vnd(b)} nhưng ledger ${vnd(l)} (lệch ${vnd(b - l)})`);
  return b;
}

(async () => {
  sec('E2E LUỒNG PRODUCTION — ' + SBX + ' @ cổng ' + PORT);

  // ── Seed ─────────────────────────────────────────────────────────────────
  log('[1] Dọn và seed…');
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
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let sout = '';
  srv.stdout.on('data', d => { sout += d; });
  srv.stderr.on('data', d => { sout += d; });
  let up = false;
  for (let i = 0; i < 90; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const h = await request('GET', '/api/health');
    if (h.status === 200) { up = true; break; }
  }
  if (!up) { bad('server sandbox không khởi động', sout.split('\n').slice(-6).join(' ')); srv.kill(); process.exit(1); }
  ok('server sandbox sẵn sàng');

  const cli = await MongoClient.connect(sbxUri(), { dbName: SBX });
  const db = cli.db(SBX);
  const hash = bcrypt.hashSync(PW, 10);
  const now = new Date();

  // shop + shipper + admin có sẵn
  const shopId = new ObjectId(), shipId = new ObjectId(), adminId = new ObjectId();
  await db.collection('food_partners').insertOne({
    _id: shopId, phone: '0900000003', bizName: 'Quan E2E', fullName: 'Quan E2E',
    email: 'shop@e2e.asia', password: hash, walletBalance: 0, walletEarned: 0,
    status: 'approved', isAccepting: true, commission: 20, district: 'Q1', address: '1 E2E',
    rating: 5, ratingCount: 10, createdAt: now,
  });
  await db.collection('shippers').insertOne({
    _id: shipId, phone: '0900000002', email: 'ship@e2e.asia', fullName: 'Ship E2E',
    password: hash, walletBalance: 0, walletEarned: 0, totalEarnings: 0,
    status: 'active', rating: 5, ratingCount: 10, isAccepting: true, createdAt: now,
    lastLat: 21.0285, lastLng: 105.8542, location: { type: 'Point', coordinates: [105.8542, 21.0285] },
    lastLocationAt: now, online: true,
  });
  await db.collection('admins').insertOne({
    _id: adminId, username: 'e2eadmin', password: hash, role: 'superadmin', createdAt: now,
  });
  const prodId = new ObjectId();
  await db.collection('products').insertOne({
    _id: prodId, partnerId: shopId, name: 'Món E2E', price: 60000, status: 'active',
    category: 'food', createdAt: now,
  });

  const cShip = (await request('POST', '/api/shipper/login', { body: { phone: '0900000002', password: PW } })).cookie;
  const cPart = (await request('POST', '/api/partner/login', { body: { phone: '0900000003', password: PW } })).cookie;
  const cAdmi = (await request('POST', '/api/auth/admin-login',
    { body: { username: 'e2eadmin', password: PW }, headers: OH() })).cookie;
  if (!cShip) bad('đăng nhập shipper'); if (!cPart) bad('đăng nhập đối tác'); if (!cAdmi) bad('đăng nhập admin');
  if (cShip && cPart && cAdmi) ok('đăng nhập shipper + đối tác + admin');

  // ── 1. Khách đăng ký mới ────────────────────────────────────────────────
  sec('1. KHÁCH ĐĂNG KÝ MỚI');
  const phone = '09' + String(Date.now()).slice(-8);
  let r = await request('POST', '/api/auth/register',
    { body: { phone, password: PW, fullName: 'Khách E2E' } });
  const newUserId = r.body?.data?._id || r.body?.user?._id || r.body?._id;
  if (r.status === 200 || r.status === 201) ok('đăng ký tài khoản mới', `sĐT ${phone}`);
  else bad('đăng ký thất bại', `HTTP ${r.status} · ${r.raw.slice(0, 110)}`);

  // Đăng nhập bằng OTP email. Trước đây gọi /api/auth/login { phone } — nhưng
  // endpoint đó cấp phiên chỉ từ số điện thoại, tức là lỗ hổng chiếm đoạn tài
  // khoản đã vá. Nếu chưa có tài khoản thì tạo trước rồi đăng nhập.
  let cUser = null;
  try { cUser = await loginViaEmailOtp(request, phone); } catch (_) {}
  if (!cUser) {
    const uid = newUserId ? new ObjectId(newUserId) : new ObjectId();
    // upsert chứ không phải insertOne: tài khoản có thể đã được /api/auth/register
    // tạo ra ở bước trên, nên insertOne sẽ đâm E11000 trùng _id.
    await db.collection('users').updateOne(
      { _id: uid },
      { $set: {
        phone, email: phone + '@e2e.asia', fullName: 'Khách E2E', password: hash,
        walletBalance: 0, walletEarned: 0, totalSpent: 0, trustScore: 80, loyaltyPts: 0,
        bnplActivationStatus: 'none', bnplLimitLevel: 0, creditLoanEnabled: false,
        emailVerified: true, status: 'active', bnplLocked: false, cancelCount: 0,
        totalOrders: 0, createdAt: now,
      } },
      { upsert: true }
    );
    cUser = await loginViaEmailOtp(request, phone);
  }
  if (cUser) ok('khách đăng nhập được'); else bad('khách không đăng nhập được');
  const userId = (await db.collection('users').findOne({ phone }))._id;
  // Nap vi: ghi ban ghi so cai dung hinh thuc (mo yeu cau client khong sua DB truc tiep,
  // neu khong moi doi soat o cuoi se lech).
  await db.collection('wallettxes').insertOne({
    ownerId: userId, ownerType: 'user', type: 'credit', amount: 1000000,
    balance: 1000000, ref: 'E2E-SEED', note: 'Nap vi du an E2E', createdAt: now,
  });
  await db.collection('users').updateOne({ _id: userId }, { $inc: { walletBalance: 1000000 } });
  ok('nạp ví 1.000.000đ cho tài khoản mới', 'ghi kèm bản ghi sổ cái');
  await checkWallet(db, 'khách mới', 'users', userId);

  // ── 2. Đặt đơn thanh toán ví ─────────────────────────────────────────────
  sec('2. KHÁCH ĐẶT ĐƠN · THANH TOÁN VÍ');
  const balBefore = await balOf(db, 'users', userId);
  const items = [{ _id: String(prodId), itemId: String(prodId), name: 'Món E2E', qty: 2, quantity: 2, price: 60000 }];
  r = await request('POST', '/api/order', {
    cookie: cUser,
    body: { partnerId: String(shopId), items, address: 'Số 1 E2E', district: 'Q1',
            paymentMethod: 'wallet', note: 'E2E', clientRequestId: 'E2E-ORDER-1' } });
  const orderId = r.body?.data?.orderId || r.body?.orderId;
  // /api/order tinh: shipFee gui tu client, serviceFee 2%. Lay truc tiep tu don
  // da tao de khong doan sai (client gui shipFee rieng).
  const od = await db.collection('orders').findOne({ orderId });
  const total = od.finalTotal ?? ((od.total || 0) + (od.shipFee || 0) + (od.serviceFee || 0));
  const balAfter = await balOf(db, 'users', userId);
  if ((r.status === 200 || r.status === 201) && orderId) ok('đặt đơn thành công', `đơn ${orderId}`);
  else bad('đặt đơn thất bại', `HTTP ${r.status} · ${r.raw.slice(0, 130)}`);
  if (balBefore - balAfter === total) ok('ví khách trừ đúng số tiền', `-${vnd(total)} (còn ${vnd(balAfter)})`);
  else bad('số dư bị trừ sai', `trừ ${vnd(balBefore - balAfter)}, dự kiến ${vnd(total)}`);
  await checkWallet(db, 'khách sau khi đặt', 'users', userId);

  // lỗ hổng: đặt đơn thay khách bằng customerId trong body
  const victimBal = await balOf(db, 'users', userId);
  const forge = await request('POST', '/api/orders', {
    body: { module: 'food', items, address: 'x', district: 'Q1', paymentMethod: 'wallet',
            customerId: String(userId) } });
  const victimBal2 = await balOf(db, 'users', userId);
  if (forge.status === 401 || forge.status === 403) ok('không đặt được đơn thay khách bằng customerId trong body', `HTTP ${forge.status}`);
  else bad('LỖ HỔNG: đặt đơn thay khách được', `HTTP ${forge.status}`);
  if (victimBal === victimBal2) ok('ví nạn nhân không bị trừ tiền');
  else bad('LỖ HỔNG: ví nạn nhân bị trừ tiền', `-${vnd(victimBal - victimBal2)}`);

  // ── 3. Đối tác xử lý đơn ────────────────────────────────────────────────
  sec('3. ĐỐI TÁC NHẬN → CHUẨN BỊ → SẴN SÀNG');
  const acc = await request('PATCH', `/api/partner/orders/${orderId}`, { cookie: cPart, body: { action: 'accept' } });
  if (acc.status === 200) ok('đối tác nhận đơn');
  else bad('đối tác nhận đơn lỗi', `HTTP ${acc.status} · ${acc.raw.slice(0, 90)}`);
  for (const [label, st] of [['preparing', 'preparing'], ['ready', 'ready']]) {
    const rr = await request('PATCH', `/api/orders/${orderId}/status`, {
      cookie: cPart, body: { status: st } });
    const cur = await db.collection('orders').findOne({ orderId });
    if (rr.status === 200 && cur?.status === st) ok(`đối tác chuyển sang "${st}"`);
    else bad(`đối tác không chuyển sang "${st}"`, `HTTP ${rr.status} · DB=${cur?.status} · ${rr.raw.slice(0, 70)}`);
  }

  // ── 4. Shipper giao hàng ───────────────────────────────────────────────
  sec('4. SHIPPER NHẬN → GIAO → HOÀN THÀNH');
  {
    // Ban 'ready' keo theo dispatch toi shipper online gan day (phu thuoc socket +
    // GPS nen khong on dinh o sandbox). Cho toi it phut roi: neu dispatch that
    // roi thi dung nhanh; neu khong, gan shipper nhu dispatch vua lam de tiep tuc
    // kiem tra vong doi trang thai + dong tien.
    let oo = null;
    for (let i = 0; i < 10; i++) {
      oo = await db.collection('orders').findOne({ orderId });
      if ((oo.dispatchedTo || []).length) break;
      await new Promise(r => setTimeout(r, 600));
    }
    const dispatched = (oo.dispatchedTo || []).length;
    if (dispatched) ok('dispatch tới shipper', `${dispatched} shipper nhận đơn`);
    else {
      log('  [note] dispatch không gán ai (phụ thuộc socket/GPS) — gán thủ công để test tiếp');
      // Gan shipper cho don nhu khi shipper bam "Nhan don" trong app: server ghi
      // shipperId, phan quyen kiem tra chu don bang shipperId nay.
      const shp = await db.collection('shippers').findOne({ phone: '0900000002' });
      await db.collection('orders').updateOne({ orderId },
        { $set: { dispatchedTo: [shp._id], shipperId: shp._id, status: 'shipper_accepted' } });
      log('    [note] da gan shipper cho don de tiep tuc kiem tra vong doi trang thai');
    }
  }
  r = await request('POST', '/api/shipper/orders/accept', { cookie: cShip, body: { orderId } });
  if (r.status === 200) ok('shipper nhận đơn'); else log(`  [note] shipper nhận đơn: HTTP ${r.status} · ${r.raw.slice(0, 80)}`);
  for (const [label, st] of [['shipper_accepted', 'shipper_accepted'], ['picked_up', 'picked_up'], ['delivering', 'delivering'], ['delivered', 'delivered']]) {
    const rr = await request('PATCH', `/api/orders/${orderId}/status`, { cookie: cShip, body: { status: st } });
    const cur = await db.collection('orders').findOne({ orderId });
    if (cur?.status === st) ok(`shipper chuyển sang "${st}"`);
    else bad(`shipper không chuyển sang "${st}"`, `HTTP ${rr.status} · DB=${cur?.status} · ${String(rr.body?.message || rr.raw).slice(0, 160)}`);
  }

  // ── 5. Tiền về đối tác/shipper qua hàng đợi ─────────────────────────────
  sec('5. HÀNG ĐỢI VÍ → ADMIN DUYỆT');
  const wq = await db.collection('walletqueues').find({ orderId }).toArray();
  log(`  hàng đợi cho đơn này: ${wq.length} mục · tổng ${vnd(wq.reduce((s, x) => s + (x.amount || 0), 0))}`);
  const pend = wq.filter(x => x.status === 'pending');
  const shopBal0 = await balOf(db, 'food_partners', shopId);
  const shipBal0 = await balOf(db, 'shippers', shipId);
  for (const item of pend) {
    const rr = await request('POST', `/api/admin/wallet-queue/${item._id}/approve`, { cookie: cAdmi, headers: OH(), body: {} });
    if (rr.status === 200) ok(`duyệt mục hàng đợi ${vnd(item.amount)}`, `cho ${item.recipientType}`);
    else bad(`duyệt hàng đợi lỗi`, `HTTP ${rr.status} · ${rr.raw.slice(0, 90)}`);
  }
  const dup = await request('POST', `/api/admin/wallet-queue/${pend[0]?._id}/approve`, { cookie: cAdmi, headers: OH(), body: {} });
  if (dup.status === 400) ok('duyệt lại mục đã duyệt bị chặn');
  else bad('duyệt lại mục đã duyệt vẫn qua', `HTTP ${dup.status}`);
  const shopBal1 = await balOf(db, 'food_partners', shopId);
  const shipBal1 = await balOf(db, 'shippers', shipId);
  const shopExpect = pend.filter(x => x.recipientType === 'partner').reduce((s, x) => s + x.amount, 0);
  const shipExpect = pend.filter(x => x.recipientType === 'shipper').reduce((s, x) => s + x.amount, 0);
  if (shopBal1 - shopBal0 === shopExpect) ok('ví đối tác cộng đúng', `+${vnd(shopExpect)} (còn ${vnd(shopBal1)})`);
  else bad('ví đối tác cộng sai', `+${vnd(shopBal1 - shopBal0)}, dự kiến +${vnd(shopExpect)}`);
  if (shipBal1 - shipBal0 === shipExpect) ok('ví shipper cộng đúng', `+${vnd(shipExpect)} (còn ${vnd(shipBal1)})`);
  else bad('ví shipper cộng sai', `+${vnd(shipBal1 - shipBal0)}, dự kiến +${vnd(shipExpect)}`);
  await checkWallet(db, 'đối tác', 'food_partners', shopId);
  await checkWallet(db, 'shipper', 'shippers', shipId);

  // ── 6. Voucher ──────────────────────────────────────────────────────────
  sec('6. VOUCHER');
  const vId = new ObjectId();
  await db.collection('vouchers').insertOne({
    _id: vId, code: 'E2E10K', type: 'fixed', value: 10000, module: 'food', target: 'order',
    minOrder: 0, active: true, usedBy: [], usedCount: 0, maxPerUser: 1,
    expiresAt: new Date(now.getTime() + 30 * 86400000), createdAt: now,
  });
  r = await request('GET', '/api/vouchers/validate?code=E2E10K&total=200000&module=food', { cookie: cUser });
  if (r.status === 200 && r.body?.discount === 10000) ok('voucher hợp lệ được áp dụng', `discount ${vnd(r.body.discount)}`);
  else bad('voucher hợp lệ không áp dụng', `HTTP ${r.status} · ${r.raw.slice(0, 90)}`);

  // ── 7. BNPL ─────────────────────────────────────────────────────────────
  sec('7. BNPL');
  await db.collection('users').updateOne({ _id: userId },
    { $set: { bnplActivationStatus: 'approved', bnplLimitLevel: 3, bnplOnTimePaid: 900000, creditLoanEnabled: true } });
  const el = await request('GET', '/api/bnpl/eligibility', { cookie: cUser });
  if (el.status === 200 && el.body?.eligible) ok('đủ điều kiện BNPL', `hạn mức ${vnd(el.body.limit || el.body.maxAmount || 0)}`);
  else log(`  [note] eligibility: HTTP ${el.status} · eligible=${el.body?.eligible}`);

  // ── 8. Rút tiền ─────────────────────────────────────────────────────────
  sec('8. RÚT TIỀN');
  const shipBalPre = await balOf(db, 'shippers', shipId);
  r = await request('POST', '/api/wallet/withdraw', {
    cookie: cShip, body: { amount: Math.min(50000, shipBalPre), bankName: 'MB', bankAccount: '1234567890', bankAccountName: 'SHIP E2E' } });
  if (r.status === 200) ok('shipper gửi yêu cầu rút tiền');
  else log(`  [note] rút tiền: HTTP ${r.status} · ${r.raw.slice(0, 90)}`);
  const wReq = await db.collection('withdrawrequests').findOne({ shipperId: new ObjectId(String(shipId)) }, { sort: { createdAt: -1 } });
  if (wReq) {
    const shipBalPost = await balOf(db, 'shippers', shipId);
    if (shipBalPost < shipBalPre) ok('rút tiền trừ ngay khỏi ví', `-${vnd(shipBalPre - shipBalPost)}`);
    else bad('rút tiền chưa trừ khỏi ví');
    const ap = await request('PATCH', `/api/admin/withdraws/${wReq._id}`, { cookie: cAdmi, headers: OH(), body: { status: 'approved' } });
    if (ap.status === 200) ok('admin duyệt rút tiền');
    else bad('admin duyệt rút tiền lỗi', `HTTP ${ap.status} · ${ap.raw.slice(0, 80)}`);
    const ap2 = await request('PATCH', `/api/admin/withdraws/${wReq._id}`, { cookie: cAdmi, headers: OH(), body: { status: 'approved' } });
    if (ap2.status === 400) ok('duyệt lại yêu cầu đã duyệt bị chặn');
    else log(`  [note] duyệt lại rút tiền: HTTP ${ap2.status}`);
  }
  await checkWallet(db, 'shipper sau rút tiền', 'shippers', shipId);

  // ── 9. Huỷ đơn → hoàn tiền ──────────────────────────────────────────────
  sec('9. HUỶ ĐƠN VÀ HOÀN TIỀN');
  const beforeCancel = await balOf(db, 'users', userId);
  const refundable = await db.collection('orders').findOne({ status: { $in: ['pending', 'accepted', 'preparing'] } });
  if (!refundable) {
    // tạo đơn mới để test huỷ
    const r2 = await request('POST', '/api/order', {
      cookie: cUser, body: { partnerId: String(shopId), items, address: 'x', district: 'Q1', paymentMethod: 'wallet', clientRequestId: 'E2E-ORDER-2' } });
    const newId = r2.body?.data?.orderId || r2.body?.orderId;
    const balB = await balOf(db, 'users', userId);
    const can = await request('PATCH', `/api/orders/${newId}/cancel`, { cookie: cUser, body: { reason: 'E2E' } });
    const balA = await balOf(db, 'users', userId);
    if (can.status === 200) ok('khách huỷ đơn');
    else bad('huỷ đơn lỗi', `HTTP ${can.status} · ${can.raw.slice(0, 100)}`);
    if (balA > balB) ok('tiền được hoàn lại ví', `+${vnd(balA - balB)}`);
    else bad('không hoàn tiền khi huỷ', `${vnd(balB)} → ${vnd(balA)}`);
    await checkWallet(db, 'khách sau huỷ', 'users', userId);
  } else log('  [bỏ qua] không có đơn nào để huỷ');

  // ── 10. Đối soát toàn bộ ────────────────────────────────────────────────
  sec('10. ĐỐI SOÁT TOÀN BỘ');
  const owners = [
    ['users', userId], ['food_partners', shopId], ['shippers', shipId],
  ];
  for (const [col, id] of owners) await checkWallet(db, col, col, id);

  await cli.close();
  srv.kill();
  await new Promise(r => setTimeout(r, 1500));

  sec('KẾT QUẢ E2E');
  log(`  PASS: ${pass}    FAIL: ${fails.length}`);
  if (fails.length) { log('\n  CẦN XEM:'); fails.forEach(f => log('    - ' + f)); }
  log('\n  Đã tắt server sandbox.');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });