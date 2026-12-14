// =============================================================================
//  Kiểm tra phần điều khoản pháp lý trên landing page.
//
//  Không có jsdom trong node_modules, nên test cắt đúng đoạn code điều khoản
//  trong public/landing.js rồi chạy với document/window giả. Như vậy test kiểm
//  tra CHÍNH code sẽ đưa lên production, không phải bản sao trong test.
//
//  Chạy: node sandbox/test-legal-render.js
// =============================================================================
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
let pass = 0, fail = 0;

function check(name, ok, extra) {
  if (ok) { pass++; console.log('  OK   ' + name); }
  else { fail++; console.log('  SAI  ' + name + (extra ? '  → ' + extra : '')); }
}

// ── Chuẩn bị môi trường giả ────────────────────────────────────────────────
global.window = {};
require(path.join(ROOT, 'public', 'legal-policy.js'));
require(path.join(ROOT, 'public', 'legal-render.js'));
const L = global.window.CRABOR_LEGAL;

const landing = fs.readFileSync(path.join(ROOT, 'public', 'landing.js'), 'utf8');
const a = landing.indexOf('/* ── ĐIỀU KHOẢN PHÁP LÝ');
const b = landing.indexOf('function buildFaq()');
if (a < 0 || b < 0) {
  console.error('  Không tìm thấy khối điều khoản trong landing.js');
  process.exit(1);
}
const src = landing.slice(a, b);

function renderFor(roleAttr, newsApp) {
  const els = {};
  const document = {
    body: { getAttribute: (k) => (k === 'data-legal-role' ? roleAttr : null) },
    getElementById: (id) => (id === 'newsTrack' && newsApp ? { getAttribute: () => newsApp } : els[id] || null),
    querySelector: () => null,
    addEventListener: () => {},
  };
  // eslint-disable-next-line no-new-func
  const fn = new Function('document', 'window', src + '\n; return { buildTos: buildTos, buildPrivacy: buildPrivacy };');
  return fn(document, global.window);
}

const romans = (html) =>
  [...new Set([...html.matchAll(/PHẦN\s+([IVX]+)\./g)].map((m) => m[1]))];

// ── 1. Vai trò đúng như mong đợi ────────────────────────────────────────────
console.log('\n=== 1. MỖI TRANG CHỈ HIỆN ĐIỀU KHOẢN ĐÚNG VAI TRÒ ===');

const EXPECT = {
  'index.html':     { roleAttr: null,      newsApp: 'customer', want: ['I','II','VI','VII','VIII','IX','X','XIII'] },
  'user.html':      { roleAttr: null,      newsApp: 'customer', want: ['I','II','VI','VII','VIII','IX','X','XIII'] },
  'shipper.html':   { roleAttr: null,      newsApp: 'shipper',  want: ['I','IV','V','VI','VII','IX','X','XIII'] },
  'partner.html':   { roleAttr: null,      newsApp: 'partner',  want: ['I','III','V','VI','VII','IX','X','XI','XII','XIII'] },
  'vi-tra-sau.html':{ roleAttr: 'finance', newsApp: null,       want: ['I','II','V','VI','VII','VIII','IX','X','XIII'] },
};

for (const [page, cfg] of Object.entries(EXPECT)) {
  const html = renderFor(cfg.roleAttr, cfg.newsApp).buildTos();
  const got = romans(html);
  const ok = got.length === cfg.want.length && cfg.want.every((r, i) => got[i] === r);
  check(page.padEnd(16) + ' → PHẦN ' + got.join(','),
        ok, ok ? '' : 'cần ' + cfg.want.join(',') + ' nhưng ra ' + got.join(','));
}

// ── 2. Không lọt phần của vai trò khác ──────────────────────────────────────
console.log('\n=== 2. KHÔNG LỌT PHẦN CỦA VAI TRÒ KHÁC ===');

const ship = renderFor(null, 'shipper').buildTos();
check('shipper.html không có PHẦN III (đối tác nhà hàng)', !ship.includes('PHẦN III.'));
check('shipper.html KHÔNG có PHẦN XI/XII (đối tác giúp việc/giặt là)', !/PHẦN (XI|XII)\./.test(ship));
check('shipper.html CÓ PHẦN IV (shipper)',                 ship.includes('PHẦN IV.'));

const part = renderFor(null, 'partner').buildTos();
check('partner.html không có PHẦN IV (shipper)',          !part.includes('PHẦN IV.'));
check('partner.html CÓ PHẦN III',                          part.includes('PHẦN III.'));

const cust = renderFor(null, 'customer').buildTos();
check('khách hàng không có PHẦN III/IV (vai trò đối tác)',
      !/PHẦN (III|IV)\./.test(cust));
check('khách hàng KHÔNG có PHẦN XI/XII (chỉ dành cho đối tác)',
      !cust.includes('PHẦN XI.') && !cust.includes('PHẦN XII.'));
check('partner.html CÓ PHẦN XI/XII (giúp việc, giặt là)',
      part.includes('PHẦN XI.') && part.includes('PHẦN XII.'));

const fin = renderFor('finance', null).buildTos();
check('trang thanh toán CÓ PHẦN V (cơ chế thanh toán)',    fin.includes('PHẦN V.'));
check('trang thanh toán không có PHẦN XII (vay nhanh cũ)', !fin.includes('PHẦN XII.'));
check('trang thanh toán có nội dung Ví MoMo',              fin.includes('Ví MoMo'));

// ── 3. Nội dung lấy đúng từ bản v21 trong docx ─────────────────────────────
console.log('\n=== 3. NỘI DUNG KHỚP BẢN V21 TRONG DOCX ===');
check('đủ 13 PHẦN trong dữ liệu sinh từ docx', L.parts.length === 13, 'thực tế ' + L.parts.length);
check('đủ 52 mục con trong dữ liệu sinh từ docx',
      L.parts.reduce((n, p) => n + p.sections.length, 0) === 52,
      'thực tế ' + L.parts.reduce((n, p) => n + p.sections.length, 0));
check('version là v21', L.version === 'v21', 'thực tế ' + L.version);
check('có mã số thuế 0111667984', cust.includes('0111667984'));
check('có địa chỉ trụ sở', cust.includes('64 Sông Nhuệ'));
check('có người đại diện pháp luật', cust.includes('Kiều Thanh Hải'));
check('nêu đúng tên công ty', cust.includes('GIẢI PHÁP CÔNG NGHỆ CRABOR'));
check('shipper thấy phí hồ sơ 200.000đ', ship.includes('200.000'));
check('không còn ký quỹ 700.000đ của bản cũ', !ship.includes('700.000'));

// PHẦN IX và XIII trong docx không có Heading2 → phải render thẳng, không rơi mất
const p9 = L.parts.find((p) => p.roman === 'IX');
check('PHẦN IX không mục con nhưng vẫn có nội dung', p9.sections.length === 0 && p9.body.length > 0);
check('nội dung PHẦN IX xuất hiện trong trang', cust.includes('Áp dụng nguyên tắc'));

// ── 4. Chính sách bảo mật = đủ 6 mục PHẦN VI ────────────────────────────────
console.log('\n=== 4. CHÍNH SÁCH BẢO MẬT = PHẦN VI ===');
const priv = renderFor(null, 'customer').buildPrivacy();
check('đúng 6 mục của PHẦN VI', (priv.match(/<h5>/g) || []).length === 6,
      'thực tế ' + (priv.match(/<h5>/g) || []).length);
check('có mục "Quyền của chủ thể dữ liệu"', priv.includes('Quyền của chủ thể dữ liệu'));
check('không trộn PHẦN khác vào privacy', romans(priv).join() === 'VI', romans(priv).join());

// ── 5. Màu và an toàn ────────────────────────────────────────────────────────
console.log('\n=== 5. MÀU THƯƠNG HIỆU & AN TOÀN ===');
const allHtml = [cust, ship, part, fin, priv].join('');
check('không còn màu xanh lá cũ #9EFFBF', !/9EFFBF/i.test(allHtml));
check('không còn màu xanh rừng cũ #1A3C2B', !/1A3C2B/i.test(allHtml));

// Nội dung đến từ docx: nếu có & hay < mà không escape sẽ vỡ HTML
const probe = 'x & y < z > w';
L.parts[0].sections[0].body = [['p', probe]];
const escOut = renderFor(null, 'customer').buildTos();
check('escape ký tự HTML trong nội dung điều khoản',
      escOut.includes('x &amp; y &lt; z &gt; w') && !escOut.includes('<p>x & y'));
L.parts[0].sections[0].body = [];

// ── 6. Không có mảng dữ liệu cũ sót lại ─────────────────────────────────────
console.log('\n=== 6. KHÔNG SÓT BẢN CŨ ===');
check('landing.js không còn mảng TOS cũ', !landing.includes('var TOS = ['));
check('landing.js không còn mảng PRIVACY cũ', !landing.includes('var PRIVACY = ['));

// Bài học: lần trước hàm buildFaq còn nhưng mảng dữ liệu FAQ bị cắt mất, làm
// hộp thoại văng ReferenceError và giết luôn phần còn lại của landing.js.
// Phải kiểm DỮ LIỆU, không chỉ kiểm hàm còn tồn tại.
check('landing.js còn mảng FAQ', /var FAQ = \[/.test(landing));
check('không có "}  function" nối liền do cắt chuỗi', !landing.includes('}  function'));

// Mọi biến dữ liệu mà landing.js dùng ở cấp hàm phải được khai báo
for (const name of ['FAQ', 'R', 'legalRole']) {
  check(`landing.js khai báo "${name}"`, new RegExp(`(var|const|let)\\s+${name}\\b`).test(landing));
}

// ── 7. Trang đăng ký dùng chung nguồn, không còn bản viết tay ───────────────
console.log('\n=== 7. TRANG ĐĂNG KÝ ===');
const regHtml = fs.readFileSync(path.join(ROOT, 'public', 'register.html'), 'utf8');
const regJs = fs.readFileSync(path.join(ROOT, 'public', 'register.js'), 'utf8');

check('register.html có container #legalDoc', regHtml.includes('id="legalDoc"'));
check('register.html không còn 10 mục viết tay',
      !/ĐIỀU KHOẢN HỢP TÁC|SHIPPER EARLY BIRD|CHÍNH SÁCH VOUCHER/.test(regHtml));
check('register.html nạp legal-policy.js', regHtml.includes('legal-policy.js'));
check('register.html nạp legal-render.js', regHtml.includes('legal-render.js'));
check('register.html khai báo data-legal-role="apply"',
      regHtml.includes('data-legal-role="apply"'));
check('register.js có hàm renderLegalDoc', regJs.includes('function renderLegalDoc()'));
check('register.js gọi renderLegalDoc khi mở popup',
      /function openLegalPopup\(\)\s*\{\s*renderLegalDoc\(\)/.test(regJs));

// Vai trò apply = gộp đối tác + shipper
const applyRole = L.roles.apply;
const applyHtml = global.window.CRABOR_RENDER.build('apply');
const applyRomans = romans(applyHtml);
check('vai trò apply có cả PHẦN III lẫn PHẦN IV',
      applyRole.romans.includes('III') && applyRole.romans.includes('IV'));
check('render apply khớp danh sách PHẦN',
      applyRomans.join() === applyRole.romans.join(),
      applyRomans.join() + ' vs ' + applyRole.romans.join());
check('popup đăng ký có phí hồ sơ shipper 200.000đ', applyHtml.includes('200.000'));
check('popup đăng ký nêu rõ không thu ký quỹ/đặt cọc', /không thu thêm phí tham gia, ký quỹ, đặt cọc/.test(applyHtml));
check('popup đăng ký có điều khoản hoa hồng đối tác', applyHtml.includes('Hoa hồng'));
check('register.js không còn điều khoản thương mại viết tay',
      !regJs.includes('renderCommercialTerms'));

// ── 8. Trang đăng ký đã đổi sang bộ màu thương hiệu mới ─────────────────────
console.log('\n=== 8. MÀU CŨ Ở TRANG ĐĂNG KÝ ===');
check('register.html không còn #E8504A', !/E8504A/i.test(regHtml));
check('register.js không còn #E8504A', !/E8504A/i.test(regJs));
check('register.html không còn rgba(232,80,74)', !/232,\s*80,\s*74/i.test(regHtml + regJs));
check('register.html dùng màu mới #B33630', /B33630/i.test(regHtml));
check('register.js dùng màu mới #B33630', /B33630/i.test(regJs));

// ── 9. Thứ tự nạp script đúng (renderer phải có trước landing/register) ─────
console.log('\n=== 9. THỨ TỰ NẠP SCRIPT ===');
for (const page of ['index.html', 'user.html', 'shipper.html', 'partner.html',
                    'vi-tra-sau.html', 'register.html']) {
  const s = fs.readFileSync(path.join(ROOT, 'public', page), 'utf8');
  const order = (s.match(/legal-policy\.js|legal-render\.js|landing\.js|register\.js/g) || []).join(' ');
  const host = page === 'register.html' ? 'register.js' : 'landing.js';
  const ok = order.indexOf('legal-render.js') >= 0 &&
             order.indexOf('legal-render.js') < order.indexOf(host);
  check(page.padEnd(16) + order, ok);
}

// ── Kết quả ─────────────────────────────────────────────────────────────────
console.log('\n' + '─'.repeat(58));
console.log('  PASS: ' + pass + '    FAIL: ' + fail);
console.log('─'.repeat(58));
process.exit(fail ? 1 : 0);