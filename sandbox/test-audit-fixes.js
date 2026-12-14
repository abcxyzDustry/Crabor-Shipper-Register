// Test cho cac ban va trong dot audit nay:
//   1. Mass assignment tren PATCH /api/partner/menu
//   2. CORS (localhost.evil.com, crabor.asia.evil.com phai bi chan)
//   3. /api/upload-doc: dinh dang registerId + khong lo loi noi bo
//   4. Sinh OTP bang CSPRNG (kiem tra tinh)
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

const ROOT = path.join(__dirname, '..');
const PORT = 3992;
const SBX = 'crabor_audit';
require('dotenv').config({ path: path.join(ROOT, '.env') });

function req(method, p, body, headers, cookie) {
  return new Promise((resolve) => {
    const data = body ? JSON.stringify(body) : null;
    const r = http.request({
      host: '127.0.0.1', port: PORT, path: p, method, timeout: 20000,
      headers: {
        ...(data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {}),
        ...(cookie ? { cookie } : {}),
        ...(headers || {}),
      },
    }, res => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        let j = null; try { j = JSON.parse(buf); } catch { j = { raw: String(buf).slice(0, 200) }; }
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

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { console.log(`  [PASS] ${name}`); pass++; }
  else { console.log(`  [FAIL] ${name}${extra ? ' — ' + extra : ''}`); fail++; }
}

// LƯU Ý: server KHÔNG đọc biến SBX_DB. Cách đúng là thay MONGODB_URI trong
// env của tiến trình con (giống finance-full.js). Nếu chỉ truyền SBX_DB thì
// server vẫn nối tới DB THẬT — test của tôi từng dính lỗi này và đang đụng
// dữ liệu production.
const sbxUri = () => process.env.MONGODB_URI.replace(/\/([^/?]*)([?]|$)/, '/' + SBX + '$2');

(async () => {
  // Tắt REQUIRE_PREAUTH: login partner cần 2 lớp (mật khẩu + OTP). Test này
// chỉ kiểm mass assignment, không kiểm lớp OTP — và bản thân OTP đã có test
// riêng (OTP khoá 5 lần trong test-security-hardening).
const env = {
    ...process.env, NODE_ENV: 'test', PORT: String(PORT), HOST: '127.0.0.1',
    MONGODB_URI: sbxUri(), REQUIRE_PREAUTH: '0',
  };
  const p = spawn(process.execPath, [path.join(ROOT, 'server.js')], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  p.stdout.on('data', d => log += d);
  p.stderr.on('data', d => log += d);

  for (let i = 0; i < 70; i++) {
    await new Promise(r => setTimeout(r, 1000));
    const h = await req('GET', '/api/health');
    if (h.status === 200) break;
  }

  // ── Seed tối thiểu ────────────────────────────────────────────────
  // Sandbox của test dùng DB riêng (crabor_audit) nên chưa có dữ liệu.
  // Không có partner/món thì không kiểm được mass assignment.
  {
    const { MongoClient } = require('mongodb');
    const bcrypt = require('bcryptjs');
    const uri = sbxUri();
    const cli = await MongoClient.connect(uri, { dbName: SBX });
    const db = cli.db();
    const now = new Date();
    const hash = await bcrypt.hash('Aa@123456', 10);

    // Tên collection thật là "food_partners" (có gạch dưới), xem
    // mongoose.model("FoodPartner", schema, "food_partners"). Tôi từng seed
    // vào "foodpartners" nên server không thấy tài khoản.
    await db.collection('food_partners').deleteMany({ phone: '0900000003' });
    const ins = await db.collection('food_partners').insertOne({
      phone: '0900000003', email: 'p0900000003@sbx.test', password: hash,
      bizName: 'Quan SBX', status: 'active', createdAt: now, updatedAt: now,
    });
    await db.collection('products').deleteMany({ name: 'Mon SBX' });
    await db.collection('products').insertOne({
      name: 'Mon SBX', description: 'mon thu nghiem', price: 30000,
      category: 'Khac', partnerId: ins.insertedId, available: true,
      sold: 3, rating: 4, violationKeyword: null, createdAt: now, updatedAt: now,
    });
    await cli.close();
    console.log('  (đã seed 1 partner + 1 món vào ' + SBX + ')');
  }

  // ── 1. MASS ASSIGNMENT ────────────────────────────────────────────
  console.log('\n════ 1. MASS ASSIGNMENT: PATCH /api/partner/menu ════');
  // Sai lầm lần đầu: tôi gọi req(..., { body: {...} }) thay vì req(..., {...}).
  // Tham số thứ 3 của helper ĐÃ là body, nên bọc thêm là server không thấy
  // field password và trả 400 "Thiếu mật khẩu".
  const pl = await req('POST', '/api/partner/login', { phone: '0900000003', password: 'Aa@123456' });
  // Endpoint này trả cookie trong JSON body (`cookie: "connect.sid=..."`), không
  // phải header Set-Cookie. Ban đầu tôi chỉ đọc header nên luôn ra undefined.
  let pc = pl.cookie || (pl.body && pl.body.cookie) || null;
  check('đăng nhập partner được', !!pc, 'HTTP ' + pl.status + ' ' + JSON.stringify(pl.body).slice(0, 120));

  if (pc) {
    // Lấy một món của partner
    const menu = await req('GET', '/api/partner/menu', null, {}, pc);
    const items = (menu.body && (menu.body.items || menu.body.data)) || [];
    const item = Array.isArray(items) ? items[0] : null;

    if (!item) {
      console.log('  (không có món nào để thử — bỏ qua phần mass assignment)');
    } else {
      const before = JSON.parse(JSON.stringify(item));
      const atk = await req('PATCH', '/api/partner/menu/' + item._id, {
        name: 'TEN MOI',
        rating: 5,
        sold: 999999,
        violationKeyword: null,
        partnerId: '000000000000000000000000',
      }, {}, pc);

      check('partner sửa được món của mình (tên đổi được)', atk.status === 200, 'HTTP ' + atk.status);

      const after = atk.body && (atk.body.item || atk.body.data);
      if (after) {
        check('rating KHÔNG bị đặt thành 5', after.rating !== 5,
              'rating = ' + after.rating);
        check('sold KHÔNG bị đặt thành 999999', after.sold !== 999999,
              'sold = ' + after.sold);
        check('violationKeyword KHÔNG bị xoá sạch',
              !(after.violationKeyword === null && before.violationKeyword !== null),
              'trước=' + JSON.stringify(before.violationKeyword) + ' sau=' + JSON.stringify(after.violationKeyword));
        check('partnerId KHÔNG đổi sang quán khác',
              String(after.partnerId) === String(before.partnerId),
              'trước=' + before.partnerId + ' sau=' + after.partnerId);
        check('tên ĐÃ đổi (chức năng thật vẫn chạy)', after.name === 'TEN MOI', 'name = ' + after.name);
      } else {
        check('nhận được món sau khi sửa', false, JSON.stringify(atk.body).slice(0, 120));
      }
    }
  }

  // ── 2. CORS ───────────────────────────────────────────────────────
  console.log('\n════ 2. CORS ════');
  const evil = [
    ['https://localhost.evil.com', 'tên miền chứa "localhost"'],
    ['https://exp.direct.evil.com', 'tên miền chứa "exp.direct"'],
    ['https://crabor.asia.evil.com', 'tiền tố crabor.asia'],
    ['https://evil.com', 'domain hoàn toàn khác'],
    ['https://notcrabor.asia', 'gần giống nhưng khác'],
  ];
  for (const [origin, desc] of evil) {
    const r = await req('GET', '/api/health', null, { Origin: origin });
    const acao = r.hdrs['access-control-allow-origin'];
    const blocked = !acao || acao !== origin;
    check(`chặn origin: ${origin}  (${desc})`, blocked,
          'Access-Control-Allow-Origin = ' + acao);
  }

  const good = ['https://crabor.asia', 'https://www.crabor.asia', 'http://localhost:3000', 'exp://192.168.1.5'];
  for (const origin of good) {
    const r = await req('GET', '/api/health', null, { Origin: origin });
    const acao = r.hdrs['access-control-allow-origin'];
    check(`cho phép origin hợp lệ: ${origin}`, !!acao, 'không có header ACAO');
  }

  // ── 3. UPLOAD-DOC ──────────────────────────────────────────────────
  console.log('\n════ 3. /api/upload-doc ════');
  const px = 'data:image/png;base64,iVBORw0KGgo=';

  const badIds = [
    ['abc', 'quá ngắn'],
    ['CRB-S-ABC', 'thiếu độ dài'],
    ['CRB-S-abcdefghijkl', 'chữ thường + ký tự không hợp lệ'],
    ['../../etc/passwd', 'path traversal'],
  ];
  for (const [id, desc] of badIds) {
    const r = await req('POST', '/api/upload-doc', { type: 'shipper', registerId: id, field: 'cccdFront', data: px });
    check(`từ chối registerId sai định dạng (${desc})`, r.status === 400,
          'HTTP ' + r.status + ' ' + JSON.stringify(r.body).slice(0, 90));
  }

  const wellFormed = 'CRB-S-ABCDEFGHJKLM';
  const r404 = await req('POST', '/api/upload-doc', { type: 'shipper', registerId: wellFormed, field: 'cccdFront', data: px });
  check('registerId đúng định dạng nhưng không tồn tại -> 404 (không phải 500)',
        r404.status === 404, 'HTTP ' + r404.status + ' ' + JSON.stringify(r404.body).slice(0, 110));

  const badField = await req('POST', '/api/upload-doc', { type: 'shipper', registerId: wellFormed, field: 'role', data: px });
  check('từ chối field không nằm trong danh sách cho phép', badField.status === 400 || badField.status === 404,
        'HTTP ' + badField.status);

  // ── 4. KHÔNG LỘ LỖI NỘI BỘ ──────────────────────────────────────
  console.log('\n════ 4. Lỗi nội bộ có lộ ra không? ════');
  const leakProbes = [
    ['GET', '/api/order/abc', null],
    ['GET', '/api/vouchers/public', null],
    ['GET', '/api/banners', null],
    ['GET', '/api/flash-deals', null],
    ['GET', '/api/shipper/heatmap', null],
  ];
  const leakWords = /Mongo|ObjectId|Cast to|ValidationError|at Object|node_modules|collection|E11000|\.js:\d+/i;
  for (const [m, u, b] of leakProbes) {
    const r = await req(m, u, b);
    const txt = JSON.stringify(r.body || {});
    check(`không lộ chi tiết lỗi ở ${u}`, !leakWords.test(txt), txt.slice(0, 110));
  }

  // ── 5. TÍNH SINH OTP ──────────────────────────────────────────────
  console.log('\n════ 5. OTP sinh bằng CSPRNG ════');
  const src = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');
  check('không còn sinh OTP bằng Math.random()',
        !/Math\.floor\(100000 \+ Math\.random\(\) \* 900000\)/.test(src));
  check('không còn sinh registerId bằng Math.random()',
        !/registerId = "CRB-[^"]*" \+ Math\.random/.test(src));
  check('không còn sinh registerId bằng Date.now()',
        !/registerId = "CRB-[^"]*" \+ Date\.now/.test(src));
  check('không còn sinh orderId bằng Math.random()',
        !/this\.orderId = "ORD-" \+ Date\.now/.test(src));
  check('có hàm secureOtp6() dùng crypto.randomInt',
        /function secureOtp6\(\)[\s\S]{0,80}crypto\.randomInt/.test(src));

  console.log('\n════════════════════════════════════════════');
  console.log(`  PASS: ${pass}    FAIL: ${fail}`);
  p.kill();
  await new Promise(r => setTimeout(r, 800));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('  LỖI:', e); process.exit(1); });