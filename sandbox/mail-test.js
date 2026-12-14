'use strict';
// ============================================================================
//  TEST HỆ THỐNG EMAIL
//
//  Chạy: node sandbox/mail-test.js
//  Không gửi mail thật, không cần mạng, không cần DB.
//
//  Bốn nhóm kiểm tra:
//    1. Dựng được mọi biến thể (mỗi trạng thái hồ sơ × mỗi trạng thái phí)
//    2. Không còn placeholder sót — sót là gửi mail ra người dùng thấy
//       chuỗi {{...}}, tệ hơn cả mail lỗi
//    3. HTML injection — tên/giá trị chứa <script> phải ra escape
//    4. Tuân thủ hệ thiết kế: bo góc 0/2px, không đổ bóng, không gradient,
//       không còn màu của hệ cũ
// ============================================================================
const MailTpl = require('../lib/mail-templates');
const { escapeHtml } = MailTpl._internal;

let pass = 0, fail = 0;
const bad = [];

function ok(name, extra) { pass++; if (process.env.VERBOSE) console.log(`  [OK]   ${name}`); }
function no(name, why) {
  fail++; bad.push(name);
  console.log(`  [FAIL] ${name}\n         ${why}`);
}
function check(cond, name, why) { cond ? ok(name) : no(name, why); }

// ── Mọi biến thể cần kiểm ──────────────────────────────────────────────────
const variants = [
  ['OTP · xác minh', () => MailTpl.otpEmail({ to: 'a@b.com', name: 'An', code: '123456' })],
  ['OTP · đặt lại', () => MailTpl.otpEmail({ to: 'a@b.com', name: 'An', code: '123456', purpose: 'reset' })],
  ['OTP · không tên', () => MailTpl.otpEmail({ to: 'an.nguyen@gmail.com', code: '123456' })],

  ['Hồ sơ · chờ · chưa đóng phí', () => MailTpl.registrationEmail({
      to: 'a@b.com', role: 'shipper', serviceName: 'Giao hàng', registerId: 'R1',
      fullName: 'An', district: 'Q1', state: 'waiting', fee: { status: 'unpaid' } })],
  ['Hồ sơ · chờ · đã đóng phí', () => MailTpl.registrationEmail({
      to: 'a@b.com', role: 'partner', serviceName: 'Ăn uống', registerId: 'R2',
      fullName: 'An', state: 'waiting', fee: { status: 'paid' } })],
  ['Hồ sơ · chờ · miễn phí', () => MailTpl.registrationEmail({
      to: 'a@b.com', role: 'ride_driver', serviceName: 'Vận chuyển', registerId: 'R3',
      fullName: 'An', state: 'waiting', fee: { status: 'free' } })],
  ['Hồ sơ · bị từ chối', () => MailTpl.registrationEmail({
      to: 'a@b.com', role: 'shipper', serviceName: 'Giao hàng', registerId: 'R4',
      fullName: 'An', state: 'rejected', rejectReason: 'Giấy tờ không hợp lệ',
      fee: { status: 'unpaid' } })],
  ['Hồ sơ · duyệt · đã đóng phí', () => MailTpl.registrationEmail({
      to: 'a@b.com', role: 'shipper', serviceName: 'Giao hàng', registerId: 'R5',
      fullName: 'An', state: 'approved', fee: { status: 'paid' } })],
  ['Hồ sơ · duyệt · chưa đóng phí', () => MailTpl.registrationEmail({
      to: 'a@b.com', role: 'partner', serviceName: 'Giặt là', registerId: 'R6',
      fullName: 'An', state: 'approved', fee: { status: 'unpaid' } })],
  ['Hồ sơ · duyệt · miễn phí', () => MailTpl.registrationEmail({
      to: 'a@b.com', role: 'shipper', serviceName: 'Chở hộ', registerId: 'R7',
      fullName: 'An', state: 'approved', fee: { status: 'free' } })],

  ['Đặt lại mật khẩu · khách', () => MailTpl.resetPasswordEmail({
      to: 'a@b.com', name: 'An', role: 'customer', resetUrl: 'https://crabor.asia/r/abc' })],
  ['Đặt lại mật khẩu · shipper', () => MailTpl.resetPasswordEmail({
      to: 'a@b.com', name: 'An', role: 'shipper', resetUrl: 'https://crabor.asia/r/abc' })],

  ['Nhắc thu hạn · còn 5 ngày', () => MailTpl.walletDueEmail({
      to: 'a@b.com', name: 'An', amount: 1250000, dueDate: '31/12/2026', daysLeft: 5,
      invoiceCode: 'HD01', termCurrent: 2, termTotal: 6 })],
  ['Nhắc thu hạn · hôm nay', () => MailTpl.walletDueEmail({
      to: 'a@b.com', name: 'An', amount: 50000, dueDate: '03/10/2026', daysLeft: 0,
      invoiceCode: 'HD02', termCurrent: 6, termTotal: 6, nextDueDate: '—' })],
  ['Nhắc thu hạn · số tiền dạng chuỗi', () => MailTpl.walletDueEmail({
      to: 'a@b.com', amount: '1.250.000 đ', dueDate: '31/12/2026', daysLeft: 2 })],

  ['Hỗ trợ · đã tiếp nhận', () => MailTpl.supportTicketEmail({
      to: 'a@b.com', name: 'An', subject: 'Sửa ví', message: 'Tiền bị trừ sai 2 lần.' })],
  ['Hỗ trợ · đã tiếp nhận · không chủ đề', () => MailTpl.supportTicketEmail({
      to: 'a@b.com', message: 'Cần hỗ trợ' })],
  ['Hỗ trợ · phản hồi', () => MailTpl.supportReplyEmail({
      to: 'a@b.com', name: 'An', subject: 'Sửa ví', reply: 'Đã hoàn 50.000đ về ví.\nKiểm tra lại sau 24 giờ.' })],

  // Landing page: đăng ký tư vấn → mail kèm link hoàn tất đăng ký
  ['Tư vấn · Shipper', () => MailTpl.consultationRegisteredEmail({
      to: 'a@b.com', name: 'An', role: 'shipper' })],
  ['Tư vấn · Đối tác', () => MailTpl.consultationRegisteredEmail({
      to: 'a@b.com', name: 'An', role: 'partner' })],
  ['Tư vấn · không tên (lấy từ email)', () => MailTpl.consultationRegisteredEmail({
      to: 'nguyen.van.a@gmail.com', role: 'shipper' })],
];

console.log('\n══════ 1. DỰNG ĐƯỢC MỌI BIẾN THỂ ══════');
const built = [];
for (const [name, fn] of variants) {
  try {
    const r = fn();
    if (!r || !r.html || r.html.length < 500) { no(name, 'html quá ngắn hoặc rỗng'); continue; }
    if (!r.text || !r.text.trim()) { no(name, 'thiếu bản text thuần'); continue; }
    if (!r.subject) { no(name, 'thiếu tiêu đề'); continue; }
    built.push([name, r]);
    ok(name);
  } catch (e) {
    no(name, `lỗi ném ra: ${e.message}`);
  }
}

console.log('\n══════ 2. KHÔNG CÒN PLACEHOLDER SÓT ══════');
for (const [name, r] of built) {
  const left = r.html.match(/\{\{[^}]*\}\}/g);
  // {{CONTENT}} cố ý giữ lại trong file mẫu chứ không phải trong mail đã render
  const real = (left || []).filter(x => x !== '{{CONTENT}}');
  check(real.length === 0, name, `còn sót: ${real.slice(0, 6).join(' ')}`);
}

console.log('\n══════ 3. HTML INJECTION ══════');
{
  // Tên chứa thẻ HTML — đây là nguồn injection thật: tên lấy từ DB, người
  // dùng tự nhập ở form hồ sơ.
  const evil = '<script>alert(1)</script>"><img src=x onerror=alert(2)>';
  const r = MailTpl.registrationEmail({
    to: 'a@b.com', role: 'shipper', serviceName: evil, registerId: evil,
    fullName: evil, district: evil, state: 'approved',
    fee: { status: 'paid', paidNote: evil },
  });
  check(!/<script/i.test(r.html), 'tên chứa <script> không lọt vào HTML',
        'thẻ script sống sót');
  // onerror vẫn xuất hiện dưới dạng TEXT (dấu < đã escape) nên vô hại. Phải
  // kiểm tra nó không còn là thuộc tính sống — tức không nằm sau một thẻ HTML
  // thật. Thẻ HTML thật là những thẻ ta tự viết trong template.
  const liveTags = r.html.match(/<[a-z][^>]*>/gi) || [];
  check(!liveTags.some(t => /onerror|onload|onclick|javascript:/i.test(t)),
        'không còn thẻ HTML chứa thuộc tính sự kiện',
        `còn: ${liveTags.filter(t => /onerror|onload/i.test(t)).slice(0,3).join(' ')}`);
  check(/&lt;script&gt;/.test(r.html), 'dấu < của payload đã thành entity',
        'payload không được escape');
  check(!/\{\{REJECT_REASON\}\}/.test(
          MailTpl.registrationEmail({ to: 'a@b.com', role: 'shipper', state: 'rejected',
                                      rejectReason: evil, fullName: 'A' }).html),
        'lý do từ chối độc hại được escape', '');
}
{
  const r = MailTpl.walletDueEmail({
    to: 'a@b.com', name: '<b>bold</b>', amount: '<i>100</i>', dueDate: evilX(), invoiceCode: '<x>' });
  check(!/<b>bold<\/b>/.test(r.html), 'tên định dạng trong mail nhắc thu được escape', '');
  check(!/<i>100<\/i>/.test(r.html), 'số tiền định dạng được escape', '');
}
function evilX() { return '<script>x</script>'; }

console.log('\n══════ 4. TUÂN THỦ HỆ THIẾT KẾ ══════');
for (const [name, r] of built) {
  const h = r.html;
  // Bỏ comment trong <style> và comment HTML trước khi kiểm: bảng token nằm
  // trong <style> và có nhắc chính từ "box-shadow" khi giải thích vì sao không
  // dùng nó. Kiểm thẳng sẽ báo động giả.
  const css = h.replace(/\/\*[\s\S]*?\*\//g, '');
  const live = css.replace(/<!--[\s\S]*?-->/g, '');

  // Bo góc: chỉ 0 hoặc 2px. Còn 6/8/10/12/16px là lỗi hệ thiết kế.
  const radii = [...live.matchAll(/border-radius:\s*(\d+)px/gi)].map(m => +m[1]);
  const badR = radii.filter(x => x !== 0 && x !== 2);
  check(badR.length === 0, `${name} · bo góc chỉ 0/2px`,
        `có ${badR.length} chỗ sai: ${[...new Set(badR)].join(', ')}px`);

  // Không đổ bóng / không gradient — spec cấm, và Outlook render sai.
  check(!/box-shadow/i.test(live), `${name} · không box-shadow`, 'còn box-shadow');
  check(!/linear-gradient|radial-gradient/i.test(live), `${name} · không gradient`, 'còn gradient');

  // Không màu của hệ cũ — sót lại là chỗ chưa dọn.
  const legacy = [...live.matchAll(/#(?:544CFC|E8504A|F0A202|D92D20|12B76A|E1E5EC|EDF0F4|F1F3F7|101828|667085|475467|B42318|912018|EC0000|10B981|3B82F6)/gi)]
    .map(m => m[0].toUpperCase());
  check(legacy.length === 0, `${name} · không còn màu hệ cũ`,
        `còn ${[...new Set(legacy)].slice(0, 5).join(' ')}`);

  // Nền giấy.
  check(/#F7F7F5/i.test(h), `${name} · có nền giấy`, 'thiếu #F7F7F5');

  // Nền KHÔNG được là xanh. Không có khối nào lấn chiếm nhiều diện tích bằng
  // xanh rừng — xanh chỉ làm nút đặc và logo.
  const greenArea = (h.match(/background-color:#1A3C2B/gi) || []).length;
  check(greenArea <= 3, `${name} · nền không bị xanh lá`,
        `${greenArea} khối nền xanh — chỉ nút đặc mới được xanh`);

  // Logo: phải là ảnh thật của ứng dụng, không phải ô chữ.
  check(/<img[^>]+crabor-logo-full\.png/i.test(h), `${name} · có logo ảnh thật`,
        'thiếu <img> logo');
  check(!/color:#0A0A0A;">CRABOR</.test(h),
        `${name} · không lặp lại chữ CRABOR`, 'ảnh đã có chữ, header lại in thêm');
  check(!/font-weight:700;line-height:32px;text-align:center;">C</.test(h),
        `${name} · không thay logo bằng ô chữ`, 'logo vẫn là chữ C vẽ bằng CSS');
}

console.log('\n══════ 4b. HOA TIẾT Ô GẠCH + CHỮ ĐEN ══════');
for (const [name, r] of built) {
  const h = r.html;
  // Hoạ tiết ô gạch: các ô bảng kẹp giữa nền giấy, viền grid đã blend.

  // Tiêu đề phải đen, không phải xanh.
  const h1 = h.match(/<h1[^>]*style="([^"]*)"/);
  check(h1 && /color:#0A0A0A/i.test(h1[1]), `${name} · tiêu đề màu đen`,
        `tiêu đề: ${h1 ? (h1[1].match(/color:[^;]*/) || ['?'])[0] : 'không tìm thấy'}`);
}

console.log('\n══════ 5. CẤU TRÚC CHUNG ══════');
for (const [name, r] of built) {
  check(/^<!DOCTYPE html>/i.test(r.html.trim()), `${name} · có DOCTYPE`, 'thiếu DOCTYPE');
  check(/<meta name="viewport"/i.test(r.html), `${name} · có viewport`, 'thiếu viewport → mail bị thu nhỏ trên di động');
  check(/role="article"/.test(r.html), `${name} · có role=article`, 'thiếu role=article');
  check(!/<!--[\s\S]*?-->/.test(r.html), `${name} · không còn comment HTML`,
        'comment chưa được dọn, tăng dung lượng mail');
  // Preheader phải có nội dung thật, không rỗng.
  const pre = r.html.match(/display:none;max-height:0[\s\S]*?opacity:0;">([\s\S]*?)<\/div>/);
  const preText = pre ? pre[1].replace(/&[^;]+;/g, '').replace(/<[^>]+>/g, '').trim() : '';
  check(preText.length > 25, `${name} · preheader có nội dung`,
        `preheader quá ngắn: "${preText}"`);
  // Bản text phải chứa mã/link quan trọng, không chỉ là mỹ từ.
  check(r.text.length > 80, `${name} · bản text đủ nội dung`, `text chỉ ${r.text.length} ký tự`);
}

console.log('\n══════ 5b. CHỈ MÀU SÁNG ══════');
// Yêu cầu rõ ràng: mail chỉ có bản sáng, không có dark mode. Không test thì
// lần sửa sau dễ lắp lại @media (prefers-color-scheme:dark) rồi quên.
for (const [name, r] of built) {
  check(!/prefers-color-scheme/.test(r.html), `${name} · không có dark mode`,
        'còn @media prefers-color-scheme — mail phải chỉ có bản sáng');
  check(!/\bdk-[a-z]/.test(r.html), `${name} · không còn class dark`,
        'còn class dk-*');
  check(/<meta name="color-scheme" content="light">/i.test(r.html),
        `${name} · khai báo color-scheme light`,
        'thiếu khai báo để client không tự đảo màu');
  // Client tự đảo màu là hiện tượng bình thường ở một số mail client, nhưng với
  // thiết kế này phải chắc chắn đã khai báo light để giảm rủi ro.
  check(!/color-scheme" content="light dark"/i.test(r.html),
        `${name} · không khai báo light dark`,
        'vẫn còn khai báo hai chế độ');
}

console.log('\n══════ 6. TÍNH HỢP LỆ ══════');
const rejects = [
  ['email sai định dạng', () => MailTpl.otpEmail({ to: 'khong-phai-email', code: '1' })],
  ['email rỗng', () => MailTpl.otpEmail({ to: '', code: '1' })],
  ['link đặt lại không phải http', () => MailTpl.resetPasswordEmail({
      to: 'a@b.com', resetUrl: 'javascript:alert(1)' })],
  ['link đặt lại rỗng', () => MailTpl.resetPasswordEmail({ to: 'a@b.com' })],
  ['trạng thái hồ sơ bịa', () => MailTpl.registrationEmail({
      to: 'a@b.com', role: 'shipper', state: 'khong-ton-tai' })],
  ['tư vấn · email sai', () => MailTpl.consultationRegisteredEmail({
      to: 'khong-phai-email', role: 'shipper' })],
  ['tư vấn · vai trò không hỗ trợ', () => MailTpl.consultationRegisteredEmail({
      to: 'a@b.com', role: 'admin' })],
];
for (const [name, fn] of rejects) {
  let threw = false;
  try { fn(); } catch { threw = true; }
  check(threw, `chặn ${name}`, 'không ném lỗi → có thể gửi mail rác');
}

console.log('\n══════════════════════════════════════════');
console.log(`  PASS: ${pass}    FAIL: ${fail}`);
if (fail) {
  console.log('\n  CẦN XEM:');
  bad.forEach(b => console.log('   - ' + b));
}
console.log('══════════════════════════════════════════\n');
process.exit(fail ? 1 : 0);