'use strict';
// ============================================================================
//  XEM TRƯỚC HỆ THỐNG EMAIL
//
//  Chạy: node sandbox/mail-preview.js
//  Mở:   sandbox/mail-preview.html
//
//  Không gửi mail. Chỉ dựng từng biến thể ra một trang HTML để soi bằng mắt.
//  Mỗi biến thể hiện 3 cột: bản đầy đủ · bản hẹp 375px (điện thoại) · chữ
//  lớn 200% (WCAG). Cột cuối bắt được lỗi cắt chữ mà đo bằng script không thấy.
// ============================================================================
const fs = require('fs');
const path = require('path');
const MailTpl = require('../lib/mail-templates');

const cases = [
  { g: 'Mã xác minh', d: 'OTP — dùng để đăng nhập, xác minh, đặt lại mật khẩu', build: () =>
      MailTpl.otpEmail({ to: 'an.nguyen@gmail.com', name: 'An Nguyễn', code: '482913', expiryMinutes: 5 }) },

  { g: 'Đặt lại mật khẩu', d: 'Có link dự phòng khi client chặn nút', build: () =>
      MailTpl.resetPasswordEmail({ to: 'an.nguyen@gmail.com', name: 'An Nguyễn', role: 'customer',
        resetUrl: 'https://crabor.asia/reset-password?token=a8f3c9e21b7d4056', expiryHours: 1 }) },

  { g: 'Hồ sơ · đang chờ duyệt', d: 'Nhấn gold — trạng thái trung tính', build: () =>
      MailTpl.registrationEmail({ to: 'an.nguyen@gmail.com', role: 'shipper', serviceName: 'Giao hàng',
        registerId: 'RG-2026-0417', fullName: 'An Nguyễn', district: 'Quận 1, TP.HCM',
        state: 'waiting', fee: { status: 'unpaid' } }) },

  { g: 'Hồ sơ · đã đóng phí, đang chờ', d: 'Nhấn gold + ô phí đã đóng', build: () =>
      MailTpl.registrationEmail({ to: 'an.nguyen@gmail.com', role: 'partner', serviceName: 'Đồ ăn',
        registerId: 'RG-2026-0418', fullName: 'An Nguyễn', district: 'Quận 3, TP.HCM',
        state: 'waiting', fee: { status: 'paid' } }) },

  { g: 'Hồ sơ · bị từ chối', d: 'Nhấn coral — kết quả tiêu cực', build: () =>
      MailTpl.registrationEmail({ to: 'an.nguyen@gmail.com', role: 'shipper', serviceName: 'Giao hàng',
        registerId: 'RG-2026-0419', fullName: 'An Nguyễn', state: 'rejected',
        rejectReason: 'Ảnh CCCD không đủ rõ, vui lòng chụp lại toàn bộ mặt trước và mặt sau.',
        fee: { status: 'unpaid' } }) },

  { g: 'Hồ sơ · được duyệt', d: 'Nhấn mint + danh sách quyền có số thứ tự', build: () =>
      MailTpl.registrationEmail({ to: 'an.nguyen@gmail.com', role: 'shipper', serviceName: 'Giao hàng',
        registerId: 'RG-2026-0420', fullName: 'An Nguyễn', district: 'Quận 1, TP.HCM',
        state: 'approved', fee: { status: 'paid' } }) },

  { g: 'Hồ sơ · được duyệt, phí chưa đóng', d: 'Ô phí chuyển sang coral-ink', build: () =>
      MailTpl.registrationEmail({ to: 'an.nguyen@gmail.com', role: 'partner', serviceName: 'Giặt là',
        registerId: 'RG-2026-0421', fullName: 'An Nguyễn', state: 'approved',
        fee: { status: 'unpaid' } }) },

  { g: 'Nhắc thu hạn · còn 5 ngày', d: 'Số tiền lớn nhất trong mail', build: () =>
      MailTpl.walletDueEmail({ to: 'an.nguyen@gmail.com', name: 'An Nguyễn', amount: 1250000,
        dueDate: '31/12/2026', daysLeft: 5, invoiceCode: 'HD-2026-00841',
        termCurrent: 2, termTotal: 6, nextDueDate: '31/01/2027',
        payUrl: 'https://crabor.asia/wallet/pay?code=HD-2026-00841' }) },

  { g: 'Hỗ trợ · đã tiếp nhận', d: 'Trước đây viết HTML trong server.js, màu đỏ lệch hệ', build: () =>
      MailTpl.supportTicketEmail({ to: 'an.nguyen@gmail.com', name: 'An Nguyễn',
        subject: 'Bị trừ tiền ví 2 lần',
        message: 'Tôi bị trừ 50.000đ hai lần khi thanh toán đơn HD-2026-00841. Đề nghị kiểm tra và hoàn lại.' }) },

  { g: 'Hỗ trợ · phản hồi tự động', d: 'Có cảnh báo "soạn bởi AI"', build: () =>
      MailTpl.supportReplyEmail({ to: 'an.nguyen@gmail.com', name: 'An Nguyễn',
        subject: 'Bị trừ tiền ví 2 lần',
        reply: 'Chào bạn,\n\nMình đã kiểm tra đơn HD-2026-00841 và ghi nhận 2 giao dịch bị trùng.\nMột giao dịch đã hoàn 50.000đ về ví, giao dịch còn lại sẽ hoàn trong 24 giờ.' }) },
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let cards = '';
for (const c of cases) {
  let r;
  try { r = c.build(); }
  catch (e) { cards += `<section class="grp"><h2>${esc(c.g)}</h2><p class="err">LỖI: ${esc(e.message)}</p></section>`; continue; }
  cards += `
<section class="grp">
  <h2>${esc(c.g)}</h2>
  <p class="sub">${esc(c.d)}</p>
  <p class="sub2">Subject: <code>${esc(r.subject)}</code></p>
  <div class="cols">
    <div class="col"><p class="cap">Đầy đủ</p><div class="frame">${r.html}</div></div>
    <div class="col"><p class="cap">375px — điện thoại</p><div class="frame narrow"><div class="scalebox">${r.html}</div></div></div>
    <div class="col"><p class="cap">Chữ 200% — WCAG</p><div class="frame zoom"><div class="scalebox">${r.html}</div></div></div>
  </div>
</section>`;
}

const page = `<!DOCTYPE html>
<html lang="vi"><head><meta charset="utf-8">
<title>Xem trước email CRABOR</title>
<style>
  body { margin:0; background:#F7F7F5; color:#3A3A38;
         font-family:'General Sans','Segoe UI',Roboto,-apple-system,Helvetica,Arial,sans-serif; }
  .hd { background:#0A0A0A; color:#F7F7F5; padding:28px 32px; border-bottom:1px solid #0E1512; }
  .hd h1 { margin:0; font-size:28px; letter-spacing:-0.7px;
           font-family:'Space Grotesk','Segoe UI',Helvetica,Arial,sans-serif; }
  .hd p { margin:8px 0 0; font-size:11px; letter-spacing:0.1em; text-transform:uppercase; color:#9EFFBF;
          font-family:'JetBrains Mono',Consolas,monospace; }
  .wrap { padding:24px 32px 64px; }
  .grp { margin-bottom:44px; }
  .grp h2 { margin:0 0 4px; font-size:19px; color:#0A0A0A;
            font-family:'Space Grotesk','Segoe UI',Helvetica,Arial,sans-serif; letter-spacing:-0.4px; }
  .sub { margin:0 0 3px; font-size:13px; color:#5A5A58; }
  .sub2 { margin:0 0 14px; font-size:11px; color:#5A5A58;
          font-family:'JetBrains Mono',Consolas,monospace; }
  .sub2 code { background:#EEECE9; padding:1px 5px; }
  .err { background:#FDF0EB; border-left:2px solid #FF8C69; padding:10px 12px; font-size:13px; }
  .cols { display:flex; gap:16px; align-items:flex-start; }
  .col { flex:1 1 0; min-width:0; }
  .cap { margin:0 0 6px; font-size:10px; letter-spacing:0.12em; text-transform:uppercase; color:#5A5A58;
         font-family:'JetBrains Mono',Consolas,monospace; }
  .frame { background:#F7F7F5; border:1px solid #D1D1CF; padding:0; overflow:hidden; }
  .narrow { width:375px; }
  .zoom   { width:560px; }
  /* Thu nhỏ bản mail để vừa khung: 375px mail trong cột hẹp hơn vẫn xem được
     bố cục, giống cách người ta xem mail trên desktop. */
  .scalebox { transform-origin:top left; }
  .narrow .scalebox { transform:scale(.62); width:161%; }
  .zoom .scalebox   { transform:scale(.5);  width:200%; }
  .note { margin:40px 0 0; padding:14px 16px; background:#FFFFFF; border:1px solid #D1D1CF;
          font-size:12px; line-height:19px; color:#3A3A38; }
  .note code { background:#fff; padding:1px 4px; font-family:Consolas,monospace; }
</style></head>
<body>
<div class="hd">
  <h1>CRABOR — xem trước hệ thống email</h1>
  <p>${cases.length} biến thể · không gửi mail thật</p>
</div>
<div class="wrap">
${cards}
  <div class="note">
    Cột <b>Đầy đủ</b> là bản thật. Cột <b>375px</b> mô phỏng điện thoại — kiểm tra xem khối nào
    bị bóp méo. Cột <b>Chữ 200%</b> theo yêu cầu WCAG: nếu chữ bị cắt hoặc chồng lên nhau
    thì nội dung đó không dùng được cho người khiếm thị.<br><br>
    Mail thật không tải được font web (Gmail và Outlook chặn), nên khi mở trực tiếp ở đây bạn
    có thể thấy đúng font nếu máy có sẵn; còn trong hộp thư nó sẽ rơi về font hệ thống.
  </div>
</div>
</body></html>`;

const out = path.join(__dirname, 'mail-preview.html');
fs.writeFileSync(out, page, 'utf8');
console.log(`\n  Đã tạo: ${out}`);
console.log(`  ${cases.length} biến thể · mở bằng trình duyệt để soi.\n`);