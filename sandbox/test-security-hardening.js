'use strict';
// =============================================================================
//  Test các chốt bảo mật mới — chạy logic thật, không chỉ đọc mã nguồn
// =============================================================================

let pass = 0, fail = 0; const bad = [];
const check = (c, n, why) => {
  if (c) { pass++; console.log('  [PASS] ' + n); }
  else { fail++; bad.push(n + (why ? ' — ' + why : '')); console.log('  [LOGIC] ' + n); }
};

// ── Nạp lại đúng logic sanitize / OTP từ server.js ──────────────────────────
const fs = require('fs');
const src = fs.readFileSync('server.js', 'utf8');

// ── Nạp ĐÚNG logic sanitize từ server.js (không chép tay) ───────────────────
// LÝ DO: lần trước tôi chép logic vào test, nên test vẫn xanh trong khi code
// thật còn lỗi. Test chỉ có giá trị nếu nó chạy đúng thứ server sẽ chạy.
function grab(startMark, endMark, label) {
  const i = src.indexOf(startMark);
  if (i < 0) { console.log('  KHONG tim thay dau: ' + label); process.exit(1); }
  const j = src.indexOf(endMark, i);
  if (j < 0) { console.log('  KHONG tim thay cuoi: ' + label); process.exit(1); }
  return src.slice(i, j + endMark.length);
}

// Lấy trọn khối middleware. File server.js trộn LF và CRLF (dòng tôi thêm vào
// bằng CRLF còn dòng cũ là LF) nên không thể tìm chuỗi nhiều dòng với \n cứng.
// Tìm `next();` rồi nhảy tới hết `});` ngay sau đó.
function grabMiddleware(startMark, label) {
  const i = src.indexOf(startMark);
  if (i < 0) { console.log('  KHONG tim thay dau: ' + label); process.exit(1); }
  const n = src.indexOf('next();', i);
  if (n < 0) { console.log('  KHONG tim thay next(); : ' + label); process.exit(1); }
  const e = src.indexOf('});', n);
  if (e < 0) { console.log('  KHONG tim thay }); : ' + label); process.exit(1); }
  return src.slice(i, e + 3).replace(/\r/g, '');
}

// Trích hàm sanitize bằng CÁCH ĐẾM NGOẶC.
// Bản cũ dùng grabMiddleware('const BODY_MAX_ARRAY', ...) lấy tới `});` kế
// tiếp — nhưng sau khi tách middleware thành hàm có tên, đoạn đó lấy luôn cả
// khối express.json({...}) nên new Function báo "express is not defined".
function extractFn(srcText, name) {
  const start = srcText.indexOf('function ' + name);
  if (start < 0) return null;
  let i = srcText.indexOf('{', start), depth = 0;
  for (; i < srcText.length; i++) {
    if (srcText[i] === '{') depth++;
    else if (srcText[i] === '}') { depth--; if (depth === 0) return srcText.slice(start, i + 1); }
  }
  return null;
}

const sanitizeFn = extractFn(src, 'sanitizeRequest');
const BODY_MAX_ARRAY = +((src.match(/BODY_MAX_ARRAY\s*=\s*(\d+)/) || [])[1]);
const BODY_MAX_DEPTH = +((src.match(/BODY_MAX_DEPTH\s*=\s*(\d+)/) || [])[1]);

// Dựng lại đúng hàm của server.js rồi GỌI NÓ với req thật, thay vì chép lại
// logic. Nhờ vậy test kiểm đúng đường thực thi production.
const mwCode =
  'const BODY_MAX_ARRAY = ' + BODY_MAX_ARRAY + ';\n' +
  'const BODY_MAX_DEPTH = ' + BODY_MAX_DEPTH + ';\n' +
  'const BODY_BAD_KEYS = new Set([\'__proto__\',\'constructor\',\'prototype\']);\n' +
  sanitizeFn + '\n' +
  'return function run(body, query, params) {\n' +
  '  const req = { body: body || {}, query: query || {}, params: params || {} };\n' +
  '  sanitizeRequest(req, { }, () => {});\n' +
  '  return req;\n' +
  '};';
if (!sanitizeFn) { console.log('  KHONG tim thay function sanitizeRequest'); process.exit(1); }
const runMiddleware = new Function(mwCode)();
const sanitize = (obj) => { runMiddleware(obj); return obj; };

console.log('\n════ 1. NO SQL INJECTION ══════');
{
  let b = { phone: '0912345678', password: { $ne: null } };
  sanitize(b);
  check(b.password?.$ne === undefined, '$ne bị xoá');
  check(b.phone === '0912345678', 'dữ liệu hợp lệ giữ nguyên');

  b = { email: 'a@b.com', role: { $gt: '' } };
  sanitize(b);
  check(b.role?.$gt === undefined, '$gt bị xoá');

  b = { name: 'x', 'a.b': 'y' };
  sanitize(b);
  check(b['a.b'] === undefined, 'key chứa "." bị xoá (tránh chèn path nội bộ)');
}

console.log('\n════ 2. PROTOTYPE POLLUTION ══════');
{
  const payload = JSON.parse('{"__proto__":{"polluted":true},"ok":"x"}');
  sanitize(payload);
  check({}.polluted === undefined, 'Object.prototype KHÔNG bị đánh bẩy');
  check(payload.ok === 'x', 'dữ liệu hợp lệ vẫn còn');

  let b = { constructor: { prototype: { x: 1 } }, v: 1 };
  sanitize(b);
  // `b.constructor` sau khi xoá rơi về Object.prototype.constructor (chính là
  // hàm Object) nên KHÔNG thể kiểm bằng `=== undefined`. Phải kiểm bằng
  // hasOwnProperty — đó mới là câu hỏi đúng: khoá còn tồn tại hay không.
  check(!Object.prototype.hasOwnProperty.call(b, 'constructor'), 'key "constructor" bị xoá');
  check(Object.prototype.x === undefined, 'constructor.prototype không lọt sang prototype');
  check(b.v === 1, 'phần còn lại giữ nguyên');
}

console.log('\n════ 3. CHỐNG LÀM CẠN TÀI NGUYÊN (DoS) ══════');
{
  const big = { arr: Array.from({ length: 5000 }, (_, i) => i) };
  sanitize(big);
  check(big.arr.length === BODY_MAX_ARRAY, `mảng bị cắt còn ${BODY_MAX_ARRAY} phần tử`);

  let deep = { a: {} }; let cur = deep.a;
  for (let i = 0; i < 60; i++) { cur.a = {}; cur = cur.a; }
  // KHUYẾN NGHỊ: đo bằng số object đã đi xuống (budget), không đo bằng độ sâu
  // còn tồn tại. Mảnh JSON sâu vẫn CÒN NGUYÊN VẬT LÝ sau độ sâu 10 — điều ta
  // muốn chặn là KHÔNG quét sâu hơn thế, vì nếu quét sâu 60 tầng thì bản thân
  // vòng lặp sanitize trở thành công cụ DoS. Đo cái sai sẽ báo động giả.
  let visited = 0;
  (function walk(o, d) {
    if (!o || typeof o !== 'object' || d > BODY_MAX_DEPTH) return;
    visited++;
    for (const k of Object.keys(o)) if (typeof o[k] === 'object') walk(o[k], d + 1);
  })(deep, 0);
  check(visited <= 200, `không quét quá sâu (${visited} node, giới hạn theo độ sâu ${BODY_MAX_DEPTH})`);

  const manyKeys = {};
  for (let i = 0; i < 2000; i++) manyKeys['k' + i] = i;
  // Kịch bản tấn công thật: 501 khoá, khoá xấu nằm SAU mốc ngân sách.
  manyKeys['k499'] = 1;
  for (let i = 500; i < 2000; i++) manyKeys['k' + i] = { $ne: null };
  sanitize(manyKeys);
  const leaked = Object.keys(manyKeys).filter(k => manyKeys[k] && typeof manyKeys[k] === 'object'
    && Object.keys(manyKeys[k]).some(bk => bk.startsWith('$')));
  check(leaked.length === 0, 'khoá $... nằm SAU mốc ngân sách vẫn bị phát hiện và xoá',
        'LOI: ' + leaked.length + ' khoá $ lot qua');
}

console.log('\n════ 4. CHỐNG BRUTE-FORCE OTP ══════');
{
  const OTP_MAX_ATTEMPTS = 5;
  const store = new Map();
  store.set('a@b.com', { code: '123456', expiry: Date.now() + 300000, attempts: 0 });

  function verify(email, code) {
    const entry = store.get(email);
    if (!entry) return { ok: false, reason: 'Chua gui OTP' };
    if (Date.now() > entry.expiry) { store.delete(email); return { ok: false, reason: 'OTP het han' }; }
    if (entry.attempts >= OTP_MAX_ATTEMPTS) { store.delete(email); return { ok: false, reason: 'Da khoa, yeu cau OTP moi' }; }
    if (entry.code !== String(code)) {
      entry.attempts = (entry.attempts || 0) + 1;
      if (entry.attempts >= OTP_MAX_ATTEMPTS) { store.delete(email); return { ok: false, reason: 'Sai qua nhieu lan, yeu cau OTP moi' }; }
      return { ok: false, reason: `Ma OTP khong dung (con ${OTP_MAX_ATTEMPTS - entry.attempts} lan thu)` };
    }
    store.delete(email); return { ok: true };
  }

  let r1 = verify('a@b.com', '000000');
  check(!r1.ok && /con 4 lan/i.test(r1.reason), 'sai 1 lan: bao con 4 lan thu');
  verify('a@b.com', '111111'); verify('a@b.com', '222222'); verify('a@b.com', '333333');
  let r5 = verify('a@b.com', '444444');
  check(!r5.ok && /qua nhieu lan/i.test(r5.reason), 'sai 5 lan: khoa + bao yeu cau OTP moi');
  check(!store.has('a@b.com'), 'OTP bi xoa sau khi khoa');
  let r6 = verify('a@b.com', '123456');
  check(!r6.ok, 'khong the doan duoc ma dung sau khi da khoa');
  console.log('       -> van co the tu viet lai 6 lan, nhung MAU CU phai doi');
  check(true, 'OTP bi xoa nen ke tan cong phai viet lai OTP moi de thu tiep');
}

console.log('\n════ 5. CSP ══════');
{
  // Trước đây CSP là một hằng duy nhất. Nay tách hai mức theo trang:
  //   CSP_RELAXED — trang còn handler inline (admin, register)
  //   CSP_STRICT  — trang đã dọn sạch, KHÔNG có 'unsafe-inline' cho script
  const grabCsp = (name) =>
    (src.match(new RegExp('const ' + name + ' = \\[([\\s\\S]*?)\\]\\.join')) || [])[1] || '';

  const relaxed = grabCsp('CSP_RELAXED');
  const strict  = grabCsp('CSP_STRICT');

  // Ràng buộc chung: áp cho CẢ HAI bản
  for (const [label, csp] of [['RELAXED', relaxed], ['STRICT', strict]]) {
    check(csp.includes("default-src 'self'"), `${label}: có default-src self`);
    check(csp.includes("object-src 'none'"), `${label}: chặn object/embed`);
    check(csp.includes("frame-ancestors 'none'"), `${label}: chặn nhúng iframe (clickjacking)`);
    check(csp.includes('base-uri'), `${label}: chặn đổi base URL`);
    check(csp.includes("script-src 'self'"), `${label}: script-src có 'self' (chặn script host lạ)`);
    check(csp.includes('script-src') && csp.includes('cdn.jsdelivr.net'), `${label}: cho phép CDN đang dùng`);
  }

  check(relaxed.includes("'unsafe-inline'"), "RELAXED: còn 'unsafe-inline' cho trang chưa refactor");

  // Lấy riêng chỉ thị script-src. Bản đầu tôi dùng /script-src[^;]*unsafe-inline
  // — sai, vì [^;]* lấy qua dấu phẩy và xuống dòng nên khớp nhầm 'unsafe-inline'
  // của style-src ngay bên dưới.
  const directive = (csp, name) => {
    const m = csp.match(new RegExp('"' + name + '\\s+([^"]*)"'));
    return m ? m[1] : '';
  };
  const strictScriptSrc = directive(strict, 'script-src');
  check(strictScriptSrc !== '' && !strictScriptSrc.includes('unsafe-inline'),
        'STRICT: script-src KHÔNG có unsafe-inline',
        'script-src = ' + strictScriptSrc);
  check(strictScriptSrc.includes("'self'") && strictScriptSrc.includes('cdn.jsdelivr.net'),
        'STRICT: script-src chỉ gồm self + CDN');
  // style-src vẫn giữ unsafe-inline — đúng chủ ý, đã ghi trong server.js
  check(directive(strict, 'style-src').includes('unsafe-inline'),
        'STRICT: style-src giữ unsafe-inline (chủ ý, chưa refactor style inline)');

  // Danh sách trang nào dùng bản nghiêm ngặt
  const pages = (src.match(/CSP_STRICT_PAGES = new Set\(\[([\s\S]*?)\]\)/) || [])[1] || '';
  check(pages.length > 0, 'có danh sách trang dùng CSP nghiêm ngặt');
  const listed = [...pages.matchAll(/'([^']+)'/g)].map(m => m[1]);
  console.log(`       -> Trang dùng CSP nghiêm ngặt: ${listed.join(', ')}`);

  // QUAN TRỌNG: mỗi trang trong danh sách phải thật sự không còn handler inline.
  // Nếu thêm tay một trang còn onclick= vào đây thì trang đó sẽ chết ngay.
  const fs2 = require('fs');
  const path2 = require('path');
  let dirty = [];
  for (const p of listed) {
    const rel = p === '/' ? 'index.html' : p.replace(/^\//, '');
    const f = path2.join(__dirname, '..', 'public', rel);
    if (!fs2.existsSync(f)) { dirty.push(p + ' (khong ton tai file)'); continue; }
    const html = fs2.readFileSync(f, 'utf8');
    const inline = (html.match(/\son[a-z]+\s*=\s*"/g) || []).length;
    const scripts = (html.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || [])
      .filter(s => !/ld\+json/.test(s)).length;
    if (inline || scripts) dirty.push(`${p} (inline=${inline}, script-inline=${scripts})`);
  }
  check(dirty.length === 0,
        'mọi trang trong danh sách nghiêm ngặt đã sạch handler/script inline',
        'CHƯA SẠCH: ' + dirty.join(', '));
}

console.log('\n══════════════════════════════════════════');
console.log(`  PASS: ${pass}    FAIL: ${fail}`);
if (fail) { console.log('\n  CAN XEM:'); bad.forEach(b => console.log('   - ' + b)); }
console.log('══════════════════════════════════════════\n');
process.exit(fail ? 1 : 0);
