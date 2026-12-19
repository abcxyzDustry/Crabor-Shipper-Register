'use strict';
// ============================================================================
//  MAIL TEMPLATES — hệ thống 4 email
//
//  Mỗi loại là 1 file trong templates/email/ + 1 hàm dựng nội dung. Tách file
//  riêng để chỉnh giao diện không phải đụng code.
//
//  Vì sao bọc trong shell chung thay vì viết trọn mỗi file:
//    - header/footer/preheader giống nhau → khai báo 1 lần, không lệch nhau
//    - preheader là dòng NGƯỜI DÙNG ĐỌC TRƯỚC khi mở mail. Thiếu nó thì
//      client tự hiện dòng "Xin chào" hoặc nội dung rác → giảm tỉ lệ mở.
//    - chỉ sáng. Không có nhánh dark mode: để náy được chọnh
//      đổ đệch. Khai báo color-scheme:light để client không tự đảo
//      màu để không khô hợp đị.
//
//  Toàn bộ giá trị chèn vào đều qua escapeHtml — tên người dùng có thể chứa
//  ký tự HTML và đây là nguồn HTML injection trong mail.
// ============================================================================
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, '..', 'templates', 'email');
const BASE_URL = process.env.BASE_URL || 'https://crabor.asia';

const _cache = new Map();
function readTpl(name) {
  if (_cache.has(name)) return _cache.get(name);
  const html = fs.readFileSync(path.join(DIR, `${name}.html`), 'utf8');
  _cache.set(name, html);
  return html;
}

// Dựng khung ngoài + nội dung. vars: { ..., ACCENT, TITLE, PREHEADER }
function shell(inner, vars) {
  const all = {
    BASE_URL,
    YEAR: String(Math.max(new Date().getFullYear(), 2027)), // hiển thị từ 2027 theo yêu cầu vận hành
    ...vars,
  };
  let html = readTpl('_shell');
  for (const [k, v] of Object.entries(all)) {
    html = html.split(`{{${k}}}`).join(escapeHtml(String(v ?? '')));
  }
  // {{CONTENT}} thay SAU CÙNG: nội dung con đã escape rồi, nếu thay trước thì
  // các dấu {{ }} bên trong nội dung không mang ý nghĩa gì cũng bị thay theo.
  html = html.split('{{CONTENT}}').join(inner);
  return stripComments(html);
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

// Bỏ comment <!-- ... --> còn sót trong file mẫu trước khi gửi
function stripComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, '').trim();
}

const isValidEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());

// ============================================================================
//  MÀU NHẤN — hệ thiết kế "Technical Minimalist"
// ============================================================================
// Chỉ dùng các giá trị này. Xem bảng token đầy đủ trong templates/email/_shell.html.
//
//   forest #B33630  đỏ CRABOR — dải nhấn 2px trên khung + nút chính + chữ
//   gold   #F4D35E  hồ sơ đang chờ — trạng thái trung tính
//   mint   #e9b6b4  hồ sơ được duyệt — kết quả tích cực
//   coral  #FF8C69  hồ sơ bị từ chối, khoản nợ, cảnh báo — kết quả tiêu cực
//
// Coral/mint/gold là màu sáng: chỉ dùng làm THANH hoặc NỀN chip, tuyệt đối
// không dùng làm màu chữ trên nền giấy (tương phản lần lượt 2.1:1, 1.1:1,
// 1.4:1 — không đạt). Chữ cảnh báo dùng coral-ink #8C4D3A (6.05:1).
const ACCENT = {
  otp: '#FF8C69',
  reset: '#FF8C69',
  ticket: '#FF8C69',
  reply: '#FF8C69',
  waiting: '#F4D35E',
  rejected: '#FF8C69',
  approved: '#e9b6b4',
  due: '#FF8C69',
  contract: '#FF8C69',
};

// ============================================================================
//  1. MÃ XÁC MINH OTP
// ============================================================================
function otpEmail({ to, name, code, email, expiryMinutes = 5, purpose = 'verify' }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');

  const display = displayName(to, name, email);
  const purposeText = {
    verify: 'xác minh danh tính',
    login: 'đăng nhập tài khoản',
    register: 'đăng ký tài khoản mới',
    reset: 'đặt lại mật khẩu',
  }[purpose] || 'xác minh danh tính';

  const content = readTpl('otp')
    .split('{{USER_NAME}}').join(escapeHtml(display))
    .split('{{OTP_CODE}}').join(escapeHtml(code))
    .split('{{EXPIRY_MINUTES}}').join(String(expiryMinutes));

  const html = shell(content, {
    ACCENT: ACCENT.otp,
    SECTION_LABEL: 'Mã xác minh',
    TITLE: `Mã xác minh ${code} — CRABOR`,
    // Preheader phải tự đủ nghĩa: nhiều client chỉ hiện dòng này
    PREHEADER: `Mã ${code} dùng để ${purposeText}, hết hạn sau ${expiryMinutes} phút. Không chia sẻ mã này cho ai.`,
  });

  const text = [
    `${display},`,
    ``,
    `Mã xác minh CRABOR của bạn: ${code}`,
    ``,
    `Dùng để ${purposeText}. Mã hết hạn sau ${expiryMinutes} phút.`,
    ``,
    `KHÔNG chia sẻ mã này cho bất kỳ ai, kể cả người tự xưng là nhân viên CRABOR.`,
    `Nếu bạn không yêu cầu mã này, hãy bỏ qua email.`,
    ``,
    `${BASE_URL}`,
  ].join('\n');

  return { to, subject: `Mã xác minh CRABOR: ${code}`, html, text };
}

// ============================================================================
//  2. HỒ SƠ ĐĂNG KÝ — chờ duyệt / được duyệt / bị từ chối
// ============================================================================
// fee: { amount, status: 'paid'|'unpaid'|'free', note }
//   paid   → đã đóng, hiển thị số tiền + mã giao dịch
//   unpaid → CHƯA đóng → nêu rõ số tiền còn nợ
//   free   → dịch vụ này không thu phí → nói rõ "Miễn phí"
function registrationEmail({ to, role, serviceName, registerId, fullName, district,
                             state: st, fee, rejectReason, appUrl }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');
  st = st || 'waiting';

  const ROLE_NAME = {
    shipper: 'Shipper', partner: 'Đối tác', ride_driver: 'Tài xế công nghệ',
  }[role] || 'Đối tác';

  const stateCfg = {
    waiting:  { ACCENT: ACCENT.waiting,  PERMISSIONS: [], short: 'Chờ duyệt',  subject: 'Đang chờ duyệt hồ sơ' },
    rejected: { ACCENT: ACCENT.rejected, PERMISSIONS: [], short: 'Chưa duyệt', subject: 'Hồ sơ chưa được duyệt' },
    approved: { ACCENT: ACCENT.approved, PERMISSIONS: [], short: 'Đã duyệt',   subject: `Tài khoản ${ROLE_NAME} đã được duyệt` },
  }[st];

  // ── Nội dung phí ──
  const feeStatus = fee?.status || 'unpaid';
  const feeMap = {
    paid: {
      FEE_STATUS: fee?.paidLabel || 'Đã đóng',
      FEE_NOTE: fee?.paidNote || 'Cảm ơn bạn. Phí đăng ký đã được ghi nhận.',
      FEE_COLOR: '#0A0A0A', FEE_BG: '#F7F7F5', FEE_BORDER: '#D1D1CF',
    },
    free: {
      FEE_STATUS: 'Miễn phí',
      FEE_NOTE: fee?.freeNote || 'Dịch vụ này không thu phí đăng ký.',
      FEE_COLOR: '#0A0A0A', FEE_BG: '#F7F7F5', FEE_BORDER: '#D1D1CF',
    },
    unpaid: {
      FEE_STATUS: fee?.unpaidLabel || 'Chưa thanh toán',
      FEE_NOTE: fee?.unpaidNote || 'Vui lòng hoàn tất thanh toán để tài khoản được kích hoạt.',
      FEE_COLOR: '#8C4D3A', FEE_BG: '#FDF0EB', FEE_BORDER: '#F3D5C8',
    },
  }[feeStatus];

  const display = displayName(to, fullName);

  let inner = readTpl('registration-status');
  // Giữ đúng 1 khối trạng thái, bỏ 2 khối còn lại.
  // Lưu ý: dùng callback thay vì '$&' vì '$&' sẽ GIỮ NGUYÊN cả chính thẻ
  // {{#APPROVED}} lẫn nội dung bên trong.
  // Nhãn trong template: {{#WAITING}} … {{/WAITING}}
  // slice: mở = 3 ('{{#') + ten + 2 ('}}'), đóng = 3 ('{{/') + ten + 2
  const openTag  = (n) => `{{#${n}}}`;
  const closeTag = (n) => `{{/${n}}}`;
  const keep = (name, on) =>
    inner.replace(new RegExp(`{{#${name}}}[\\s\\S]*?{{\\/${name}}}`, 'g'), (m) => {
      if (!on) return '';
      const start = openTag(name).length;
      const end   = closeTag(name).length;
      return m.slice(start, m.length - end);
    });
  const before = inner;
  inner = keep('WAITING',  st === 'waiting');
  inner = keep('REJECTED', st === 'rejected');
  inner = keep('APPROVED', st === 'approved');
  if (inner === before) {
    throw new Error(`Trạng thái không hợp lệ: "${st}". Chỉ nhận waiting | rejected | approved.`);
  }

  // Dựng danh sách quyền (chỉ khối approved mới có). Template đánh số bằng
  // {{INDEX}} nên mỗi mục là một hàng <tr>, không phải <li> — <ul> trong email
  // render lệch thụt ở một số client.
  const perms = st === 'approved' ? permissionsFor(role, serviceName) : [];
  const permHtml = perms.map((p, i) => {
    const n = String(i + 1).padStart(2, '0');
    return `<tr><td width="18" valign="top" class="" style="padding:1px 0;font-family:'JetBrains Mono','SFMono-Regular',Consolas,'Liberation Mono',monospace;font-size:11px;line-height:20px;color:#5A5A58;">${n}</td><td class="" style="padding:1px 0 1px 6px;font-size:13px;line-height:20px;color:#0A0A0A;">${escapeHtml(p)}</td></tr>`;
  }).join('\n        ');
  // Khớp theo thẻ {{#PERMISSIONS}}…{{/PERMISSIONS}} chứ không nhét nguyên khối
  // HTML vào replace — file mẫu sửa cột/đổi style là gãy ngay.
  const before2 = inner;
  inner = inner.replace(
    /\{\{#PERMISSIONS\}\}[\s\S]*?\{\{\/PERMISSIONS\}\}/,
    permHtml
  );
  if (inner === before2 && st === 'approved') {
    throw new Error('registration-status.html thiếu khối {{#PERMISSIONS}}');
  }

  const waitingNote = feeStatus === 'free'
    ? 'Hồ sơ đang chờ duyệt. Dịch vụ này không thu phí đăng ký nên bạn không cần thanh toán thêm.'
    : feeStatus === 'paid'
      ? 'Hồ sơ đang chờ duyệt. Phí đăng ký đã được ghi nhận, bạn không cần thực hiện giao dịch nào thêm.'
      : 'Hồ sơ đang chờ duyệt. Thời gian xét duyệt thường là 24–48 giờ làm việc.';

  const greeting = feeStatus === 'free'
    ? 'Bạn đã đăng ký miễn phí dịch vụ này và tài khoản đã sẵn sàng hoạt động.'
    : feeStatus === 'paid'
      ? 'Phí đăng ký đã được ghi nhận và tài khoản của bạn đã sẵn sàng hoạt động.'
      : 'Tài khoản của bạn đã được duyệt và sẵn sàng nhận công việc.';

  const content = inner
    .split('{{ROLE_NAME}}').join(escapeHtml(ROLE_NAME))
    .split('{{REGISTER_ID}}').join(escapeHtml(registerId || '—'))
    .split('{{FULL_NAME}}').join(escapeHtml(display))
    .split('{{SERVICE_NAME}}').join(escapeHtml(serviceName || ''))
    .split('{{DISTRICT}}').join(escapeHtml(district || '—'))
    .split('{{REJECT_REASON}}').join(escapeHtml(rejectReason || 'Không rõ'))
    .split('{{WAITING_NOTE}}').join(escapeHtml(waitingNote))
    .split('{{GREETING_TEXT}}').join(escapeHtml(greeting))
    .split('{{FEE_STATUS}}').join(escapeHtml(feeMap.FEE_STATUS))
    .split('{{FEE_NOTE}}').join(escapeHtml(feeMap.FEE_NOTE))
    .split('{{FEE_COLOR}}').join(feeMap.FEE_COLOR)
    .split('{{FEE_BG}}').join(feeMap.FEE_BG)
    .split('{{FEE_BORDER}}').join(feeMap.FEE_BORDER)
    .split('{{APP_URL}}').join(escapeHtml(appUrl || BASE_URL));

  const html = shell(content, {
    ACCENT: stateCfg.ACCENT,
    SECTION_LABEL: `Hồ sơ ${stateCfg.short}`,
    TITLE: `Hồ sơ ${ROLE_NAME} — CRABOR`,
    PREHEADER: preheaderFor(st, { ROLE_NAME, registerId, feeStatus, feeMap, rejectReason }),
  });

  const text = [
    `${display},`,
    ``,
    ...(st === 'approved'
      ? [`Tài khoản ${ROLE_NAME} của bạn đã được duyệt.`,
         `Dịch vụ: ${serviceName || '—'}`,
         `Mã hồ sơ: ${registerId || '—'}`,
         ``,
         `Phí đăng ký: ${feeMap.FEE_STATUS}`,
         feeMap.FEE_NOTE,
         ``,
         `Bước tiếp theo: mở ứng dụng và tạo mật khẩu cho lần đăng nhập đầu.`,
         appUrl || BASE_URL]
      : st === 'rejected'
        ? [`Hồ sơ ${registerId || ''} chưa được duyệt.`,
           `Lý do: ${rejectReason || 'Không rõ'}`,
           `Vui lòng cập nhật hồ sơ tại ${BASE_URL}`]
        : [`Hồ sơ ${registerId || ''} đang chờ duyệt.`,
           `Dịch vụ: ${serviceName || '—'}`,
           waitingNote]),
    ``,
    `${BASE_URL}`,
  ].join('\n');

  return { to, subject: `[CRABOR] ${stateCfg.subject}`, html, text };
}

function permissionsFor(role, serviceName) {
  const svc = serviceName || 'dịch vụ';
  const base = [
    `Nhận đơn công việc từ khách hàng trong khu vực của bạn`,
    `Theo dõi thu nhập và lịch sử giao dịch ngay trong ứng dụng`,
    `Cập nhật trạng thái đơn để khách hàng theo dõi`,
  ];
  if (role === 'shipper') {
    return [`Nhận và giao đơn đồ ăn, giặt là và xe công nghệ`,
            `Cập nhật vị trí để khách biết bạn đang giao hàng`, ...base];
  }
  return [`Quản lý menu / danh mục của ${svc}`, ...base];
}

function preheaderFor(st, { ROLE_NAME, registerId, feeStatus, feeMap, rejectReason }) {
  if (st === 'approved') {
    const feeTxt = feeStatus === 'free'
      ? 'Không có phí đăng ký.'
      : feeStatus === 'paid'
        ? 'Phí đăng ký đã được ghi nhận.'
        : `Phí đăng ký ${feeMap.FEE_STATUS}.`;
    return `Hồ sơ ${registerId || ''} của bạn đã được duyệt. ${feeTxt} Mở ứng dụng để bắt đầu.`;
  }
  if (st === 'rejected') {
    return `Hồ sơ ${registerId || ''} chưa được duyệt. Lý do: ${rejectReason || 'không rõ'}.`;
  }
  const feeTxt = feeStatus === 'free'
    ? 'Dịch vụ này không thu phí đăng ký.'
    : feeStatus === 'paid'
      ? 'Phí đăng ký đã được ghi nhận.'
      : '';
  return `Hồ sơ ${registerId || ''} đã được gửi, đang chờ duyệt. ${feeTxt}`.trim();
}

// ============================================================================
//  3. ĐẶT LẠI MẬT KHẨU
// ============================================================================
function resetPasswordEmail({ to, name, role, resetUrl, expiryHours = 1 }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');
  if (!resetUrl || !/^https?:\/\//i.test(resetUrl)) throw new Error('Link đặt lại mật khẩu không hợp lệ');

  const ROLE_NAME = {
    customer: 'Khách hàng', shipper: 'Shipper', partner: 'Đối tác', ride_driver: 'Tài xế',
  }[role] || 'CRABOR';

  const content = readTpl('reset-password')
    .split('{{USER_NAME}}').join(escapeHtml(displayName(to, name)))
    .split('{{ROLE_NAME}}').join(escapeHtml(ROLE_NAME))
    .split('{{RESET_URL}}').join(escapeHtml(resetUrl))
    .split('{{EXPIRY_HOURS}}').join(String(expiryHours));

  const html = shell(content, {
    ACCENT: ACCENT.reset,
    SECTION_LABEL: 'Đặt lại mật khẩu',
    TITLE: 'Đặt lại mật khẩu — CRABOR',
    PREHEADER: `Đặt lại mật khẩu tài khoản ${ROLE_NAME}. Link hết hạn sau ${expiryHours} giờ và chỉ dùng được một lần.`,
  });

  const text = [
    `${displayName(to, name)},`,
    ``,
    `Để đặt lại mật khẩu tài khoản ${ROLE_NAME}, mở link sau:`,
    resetUrl,
    ``,
    `Link hết hạn sau ${expiryHours} giờ và chỉ dùng được một lần.`,
    ``,
    `Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này —`,
    `mật khẩu hiện tại vẫn giữ nguyên.`,
    ``,
    `${BASE_URL}`,
  ].join('\n');

  return { to, subject: '[CRABOR] Đặt lại mật khẩu', html, text };
}

// ============================================================================
//  4. NHẮC THU NỢ VÍ — trước hạn 5 ngày
// ============================================================================
function walletDueEmail({ to, name, amount, dueDate, daysLeft = 5,
                          invoiceCode, termCurrent, termTotal, nextDueDate,
                          payUrl, walletName }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');

  const amountStr = typeof amount === 'number'
    ? amount.toLocaleString('vi-VN') + ' đ'
    : String(amount || '');

  const content = readTpl('wallet-due')
    .split('{{USER_NAME}}').join(escapeHtml(displayName(to, name)))
    .split('{{WALLET_NAME}}').join(escapeHtml(walletName || 'CRABOR'))
    .split('{{DAYS_LEFT}}').join(String(daysLeft))
    .split('{{AMOUNT}}').join(escapeHtml(amountStr))
    .split('{{DUE_DATE}}').join(escapeHtml(dueDate || ''))
    .split('{{INVOICE_CODE}}').join(escapeHtml(invoiceCode || '—'))
    .split('{{TERM_CURRENT}}').join(String(termCurrent ?? '—'))
    .split('{{TERM_TOTAL}}').join(String(termTotal ?? '—'))
    .split('{{NEXT_DUE_DATE}}').join(escapeHtml(nextDueDate || '—'))
    .split('{{PAY_URL}}').join(escapeHtml(payUrl || BASE_URL));

  const html = shell(content, {
    ACCENT: ACCENT.due,
    SECTION_LABEL: 'Nhắc thu hạn',
    TITLE: `Khoản trả sau ${daysLeft} ngày đến hạn — CRABOR`,
    PREHEADER: `${amountStr} sắp đến hạn ${dueDate || ''}, còn ${daysLeft} ngày. Thanh toán tại ${BASE_URL}.`,
  });

  const text = [
    `${displayName(to, name)},`,
    ``,
    `Khoản trả sau trên ví của bạn sắp đến hạn.`,
    ``,
    `Số tiền cần thanh toán: ${amountStr}`,
    `Hạn thanh toán: ${dueDate || '—'}`,
    daysLeft > 0 ? `Còn ${daysLeft} ngày.` : `Hạn là hôm nay.`,
    ``,
    `Mã hóa đơn: ${invoiceCode || '—'}`,
    ``,
    `Thanh toán ngay: ${payUrl || BASE_URL}`,
    ``,
    `Chậm trễ có thể ảnh hưởng hạn mức tín dụng của bạn.`,
    `Nếu khó khăn về tài chính, liên hệ support@crabor.asia để được hỗ trợ.`,
  ].join('\n');

  return { to, subject: `[CRABOR] Nhắc thu: ${amountStr} đến hạn ${dueDate || ''}`, html, text };
}

// ============================================================================
//  5. HỖ TRỢ — xác nhận đã tiếp nhận yêu cầu
// ============================================================================
// Trước đây hai mail này viết thẳng chuỗi HTML trong server.js, màu đỏ cũ
// #E8504A lệch hẳn hệ màu của 4 mail kia — người dùng nhận 6 mail từ một
// thương hiệu nhưng thấy 6 kiểu giao diện. Đưa về chung template.
function supportTicketEmail({ to, name, subject, message }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');
  const display = displayName(to, name);

  const content = readTpl('support-ticket')
    .split('{{USER_NAME}}').join(escapeHtml(display))
    .split('{{MESSAGE}}').join(escapeHtml(String(message || '').slice(0, 600)));

  const html = shell(content, {
    ACCENT: ACCENT.ticket,
    SECTION_LABEL: 'Hỗ trợ · Đã tiếp nhận',
    TITLE: 'Đã nhận yêu cầu hỗ trợ — CRABOR',
    PREHEADER: `Đã nhận yêu cầu hỗ trợ${subject ? ` về "${subject}"` : ''}. Đội ngũ CRABOR phản hồi trong 30 phút.`,
  });

  const text = [
    `${display},`,
    ``,
    `Đã nhận yêu cầu hỗ trợ của bạn.`,
    ``,
    ...(subject ? [`Tiêu đề: ${subject}`] : []),
    `Nội dung: ${message || '—'}`,
    ``,
    `Đội hỗ trợ CRABOR sẽ phản hồi trong vòng 30 phút (08:00–22:00 hàng ngày).`,
    ``,
    `${BASE_URL}`,
  ].join('\n');

  return { to, subject: '[CRABOR] Đã nhận yêu cầu hỗ trợ của bạn', html, text };
}

// ============================================================================
//  6. HỖ TRỢ — phản hồi do AI soạn
// ============================================================================
function supportReplyEmail({ to, name, subject, reply }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');
  const display = displayName(to, name);
  const safeSubject = escapeHtml(String(subject || 'hỗ trợ').slice(0, 120));

  // Chỉ giữ 6 dòng đầu, phần còn lại chỉ đọc thô và nên gửi link tới app.
  const brief = String(reply || '').trim().split('\n').slice(0, 6).join(' ');

  const content = readTpl('support-reply')
    .split('{{SUBJECT}}').join(safeSubject)
    .split('{{AI_REPLY}}').join(escapeHtml(brief));

  const html = shell(content, {
    ACCENT: ACCENT.reply,
    SECTION_LABEL: 'Hỗ trợ · Phản hồi',
    TITLE: 'Phản hồi hỗ trợ — CRABOR',
    PREHEADER: 'CRABOR đã phản hồi yêu cầu hỗ trợ của bạn.',
  });

  const text = [
    `${display},`,
    ``,
    brief || 'Chúng tôi đã xem yêu cầu của bạn.',
    ``,
    `Nếu cần thêm hỗ trợ: support@crabor.asia`,
    ``,
    `${BASE_URL}`,
  ].join('\n');

  return { to, subject: `Re: ${String(subject || 'Yêu cầu hỗ trợ')}`, html, text };
}

// ============================================================================
//  7. TƯ VẤN LANDING — xác nhận đã đăng ký tư vấn Shipper / Đối tác
// ----------------------------------------------------------------------------
//  Biểu mẫu trên landing page (shipper.html / partner.html) không tạo hồ sơ
//  thật — chỉ gửi lời mời. Mail này đưa người dùng tới đúng trang đăng ký
//  để họ tự làm nốt phần còn lại.
// ============================================================================
const CONSULT_ROLE = {
  customer: {
    ROLE_LABEL: 'Khách hàng',
    ROLE_NAME: 'Khách hàng',
    ROLE_NAME_PHRASE: '',
    ROLE_NEXT_STEP: 'Theo dõi thông báo ra mắt chính thức tại website CRABOR — email bạn để lại đã được ghi nhận để nhận thông báo khi ứng dụng phát hành.',
    ROLE_FEE_NOTE: '',
    REG_PATH: '/',
    subject: 'Bạn đã đăng ký tư vấn Khách hàng',
  },
  shipper: {
    ROLE_LABEL: 'Shipper',
    ROLE_NAME: 'Shipper',
    ROLE_NEXT_STEP: 'Tải ứng dụng CRABOR Shipper, tạo mật khẩu và bắt đầu nhận đơn.',
    ROLE_FEE_NOTE: 'Phí hồ sơ một lần 200.000đ (chỉ thu sau khi hồ sơ được duyệt, trước khi kích hoạt tài khoản) · Chiết khấu 20% trên thu nhập mỗi cuốc giao.',
    REG_PATH: '/register#shipper',
    subject: 'Bạn đã đăng ký tư vấn Shipper',
  },
  partner: {
    ROLE_LABEL: 'Đối tác',
    ROLE_NAME: 'Đối tác',
    ROLE_NEXT_STEP: 'Đăng ký hồ sơ quán/tiệm và bắt đầu nhận đơn từ khách hàng.',
    ROLE_FEE_NOTE: 'Không phí tham gia/ký quỹ · Hoa hồng 20% trên giá trị đơn hàng thành công (Điều 5.1 Thỏa thuận hợp tác Đối tác).',
    REG_PATH: '/register#partner',
    subject: 'Bạn đã đăng ký tư vấn Đối tác',
  },
};

function consultationRegisteredEmail({ to, name, role }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');
  const cfg = CONSULT_ROLE[String(role || '').toLowerCase()];
  if (!cfg) throw new Error('Vai trò không hỗ trợ mail tư vấn');
  const display = displayName(to, name);
  const rolePhrase = String(role || '').toLowerCase() === 'customer' ? '' : ' làm ' + cfg.ROLE_NAME;

  const content = readTpl('consultation-registered')
    .split('{{USER_NAME}}').join(escapeHtml(display))
    .split('{{ROLE_LABEL}}').join(escapeHtml(cfg.ROLE_LABEL))
    .split('{{ROLE_NAME}}').join(escapeHtml(cfg.ROLE_NAME))
    .split('{{ROLE_NAME_PHRASE}}').join(escapeHtml(rolePhrase))
    .split('{{ROLE_NEXT_STEP}}').join(escapeHtml(cfg.ROLE_NEXT_STEP))
    .split('{{ROLE_FEE_NOTE}}').join(escapeHtml(cfg.ROLE_FEE_NOTE))
    .split('{{REGISTER_URL}}').join(escapeHtml(`${BASE_URL}${cfg.REG_PATH}`));

  const html = shell(content, {
    ACCENT: ACCENT.approved,
    SECTION_LABEL: `${cfg.ROLE_LABEL} · Đã đăng ký tư vấn`,
    TITLE: 'Cảm ơn bạn đã đăng ký tư vấn — CRABOR',
    PREHEADER: 'CRABOR đang khai báo với Bộ Công Thương, dự kiến đầu tháng 2/2027 sẽ có thông báo mới.',
  });

  const text = [
    `${display},`,
    ``,
    `Cảm ơn bạn đã đăng ký tư vấn${rolePhrase} trên CRABOR. Yêu cầu của bạn đã được ghi nhận.`,
    ``,
    `Hiện CRABOR đang trong quá trình khai báo với Bộ Công Thương và sẽ tạm rời lịch sang đầu tháng 2/2027.`,
    `Chúng tôi sẽ cập nhật thông báo mới nhất đến cho bạn khi có những tiến triển tiếp theo.`,
    ``,
    `Cảm ơn bạn đã quan tâm đến CRABOR!`,
    ``,
    `${BASE_URL}`,
  ].join('\n');

  return { to, subject: `[CRABOR] ${cfg.subject}`, html, text };
}

// ── Trả lời tư vấn do agent soạn theo ngữ cảnh (landing page) ──────────────
// bodyText là văn bản thuần agent viết (đã lọc markdown phía server); hàm này
// chỉ escape + biến thành đoạn HTML, không tự thêm nội dung/chính sách.
function consultationReplyEmail({ to, name, role, bodyText }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');
  const cfg = CONSULT_ROLE[String(role || '').toLowerCase()] || CONSULT_ROLE.customer;
  const display = displayName(to, name);
  const clean = String(bodyText || '').replace(/\r\n/g, '\n').trim();
  const parasHtml = clean.split(/\n{2,}/).map((p) => {
    const linked = escapeHtml(p)
      .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" style="color:#0A0A0A;text-decoration:underline;">$1</a>')
      .replace(/\n/g, '<br>');
    return `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#1c1c1c;">${linked}</p>`;
  }).join('');
  const content = `
    <p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:#1c1c1c;">Chào ${escapeHtml(display)},</p>
    ${parasHtml}
    <p style="margin:0;font-size:15px;line-height:1.65;color:#1c1c1c;">Trân trọng,<br>Đội ngũ CRABOR</p>`;

  const html = shell(content, {
    ACCENT: ACCENT.approved,
    SECTION_LABEL: `${cfg.ROLE_LABEL} · Phản hồi tư vấn`,
    TITLE: 'Phản hồi tư vấn CRABOR',
    PREHEADER: 'CRABOR đang khai báo với Bộ Công Thương, dự kiến đầu tháng 2/2027 sẽ có thông báo mới.',
  });

  const text = [
    `${display},`,
    ``,
    clean,
    ``,
    `Trân trọng,`,
    `Đội ngũ CRABOR`,
    `${BASE_URL}`,
  ].join('\n');

  return { to, subject: `[CRABOR] Phản hồi tư vấn ${cfg.ROLE_LABEL}`, html, text };
}

// ============================================================================
//  7. NHẮC KÝ HỢP ĐỒNG — đối tác/shipper đã duyệt nhưng chưa ký thỏa thuận
// ============================================================================
function contractReminderEmail({ to, name, roleLabel }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');

  const content = readTpl('contract-reminder')
    .split('{{USER_NAME}}').join(escapeHtml(displayName(to, name)))
    .split('{{ROLE_LABEL}}').join(escapeHtml(roleLabel || 'Đối tác CRABOR'))
    .split('{{APP_URL}}').join(escapeHtml(BASE_URL));

  const html = shell(content, {
    ACCENT: ACCENT.contract,
    SECTION_LABEL: 'Nhắc ký hợp đồng',
    TITLE: 'Nhắc ký hợp đồng hợp tác — CRABOR',
    PREHEADER: 'Bạn chưa ký Thỏa thuận hợp tác trên CRABOR. Mở ứng dụng và nhấn vào thông báo để ký.',
  });

  const text = [
    `${displayName(to, name)},`,
    ``,
    `Bạn đã được duyệt làm ${roleLabel || 'Đối tác CRABOR'} nhưng chưa ký Thỏa thuận hợp tác.`,
    ``,
    `Vui lòng mở ứng dụng CRABOR và nhấn vào thông báo nhắc ký hợp đồng để hoàn tất ký kết.`,
    ``,
    `Hoàn tất tại: ${BASE_URL}`,
    ``,
    `Thư này được nhắc mỗi tháng một lần đến khi ký xong. Đã ký rồi thì bỏ qua giúp CRABOR nhé.`,
  ].join('\n');

  return { to, subject: '[CRABOR] Nhắc ký hợp đồng hợp tác', html, text };
}

// ============================================================================
//  Tên hiển thị
// ============================================================================
function displayName(to, name, email) {
  if (name && String(name).trim()) return String(name).trim();
  const local = String(to || email || '').split('@')[0] || '';
  return local.replace(/[._-]+/g, ' ').replace(/\d+/g, '').trim()
    .replace(/\b\w/g, c => c.toUpperCase()) || 'bạn';
}

// ============================================================================
//  9. CHỨNG TỪ THU NHẬP ĐỐI TÁC — bảng kê tháng (gửi tay từ admin hoặc tự động ngày 01)
// ----------------------------------------------------------------------------
//  Form theo mẫu văn bản hành chính: tên công ty góc trái, quốc hiệu góc phải,
//  tên văn bản ở giữa; bảng gồm từng đơn, nguồn tiền, doanh thu, khấu trừ,
//  thực nhận và dòng tổng cộng.
// ============================================================================
function incomeStatementEmail({ to, name, monthLabel, rows, totals, taxPct }) {
  if (!isValidEmail(to)) throw new Error('Email người nhận không hợp lệ');
  const fmt = (v) => (Number(v) || 0).toLocaleString('vi-VN') + 'đ';
  const display = displayName(to, name);
  const safeRows = Array.isArray(rows) ? rows : [];
  const t = totals || {};

  const trs = safeRows.map((r, i) => `
    <tr>
      <td style="border:1px solid #999;padding:6px 8px;text-align:center">${i + 1}</td>
      <td style="border:1px solid #999;padding:6px 8px;white-space:nowrap">${escapeHtml(r.date || '')}</td>
      <td style="border:1px solid #999;padding:6px 8px;font-family:monospace">${escapeHtml(r.orderId || '')}</td>
      <td style="border:1px solid #999;padding:6px 8px">${escapeHtml(r.source || '')}</td>
      <td style="border:1px solid #999;padding:6px 8px;text-align:right">${fmt(r.gross)}</td>
      <td style="border:1px solid #999;padding:6px 8px;text-align:right;color:#c0392b">−${fmt(r.deducted)}</td>
      <td style="border:1px solid #999;padding:6px 8px;text-align:right;color:#c0392b">−${fmt(r.tax)}</td>
      <td style="border:1px solid #999;padding:6px 8px;text-align:right;font-weight:700">${fmt(r.finalNet ?? r.net)}</td>
    </tr>`).join('');

  const content = `
    <table style="width:100%;border-collapse:collapse;margin-bottom:4px">
      <tr>
        <td style="width:42%;text-align:center;font-weight:900;font-size:13px;color:#141414;line-height:1.5">CÔNG TY TNHH GIẢI PHÁP<br>CÔNG NGHỆ CRABOR<div style="border-top:2px solid #141414;width:82%;margin:6px auto 0"></div></td>
        <td style="width:58%;text-align:center;font-weight:900;font-size:13px;color:#141414;line-height:1.5">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM<div style="font-size:12px">Độc lập - Tự do - Hạnh phúc</div><div style="border-top:2px solid #141414;width:82%;margin:6px auto 0"></div></td>
      </tr>
    </table>
    <div style="text-align:center;font-weight:900;font-size:17px;letter-spacing:.02em;color:#141414;margin:16px 0 4px">CHỨNG TỪ THU NHẬP CỦA ĐỐI TÁC</div>
    <div style="text-align:center;font-size:13px;color:#333;margin-bottom:14px">${escapeHtml(monthLabel || '')}</div>
    <p style="margin:4px 0">Kính gửi quý đối tác <b>${escapeHtml(display)}</b>,</p>
    <p style="margin:4px 0;text-align:justify">Đây là bảng chứng từ thống kê thu nhập ${escapeHtml(monthLabel || '')} của quý đối tác trên nền tảng CRABOR, bao gồm từng đơn hàng, số tiền khấu trừ và số tiền thực nhận:</p>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:12px">
      <thead><tr>
        <th style="border:1px solid #999;padding:6px 8px;background:#f0f0f0">STT</th>
        <th style="border:1px solid #999;padding:6px 8px;background:#f0f0f0">Ngày</th>
        <th style="border:1px solid #999;padding:6px 8px;background:#f0f0f0">Mã đơn</th>
        <th style="border:1px solid #999;padding:6px 8px;background:#f0f0f0">Nguồn tiền</th>
        <th style="border:1px solid #999;padding:6px 8px;background:#f0f0f0;text-align:right">Doanh thu</th>
        <th style="border:1px solid #999;padding:6px 8px;background:#f0f0f0;text-align:right">Khấu trừ</th>
        <th style="border:1px solid #999;padding:6px 8px;background:#f0f0f0;text-align:right">Thuế TNCN</th>
        <th style="border:1px solid #999;padding:6px 8px;background:#f0f0f0;text-align:right">Thực nhận</th>
      </tr></thead>
      <tbody>
        ${trs || '<tr><td colspan="7" style="border:1px solid #999;padding:10px;text-align:center">Chưa có thu nhập trong tháng này</td></tr>'}
        <tr style="font-weight:700;background:#f7f7f7">
          <td colspan="4" style="border:1px solid #999;padding:8px;text-align:right">TỔNG CỘNG (${Number(t.count) || 0} đơn)</td>
          <td style="border:1px solid #999;padding:8px;text-align:right">${fmt(t.gross)}</td>
          <td style="border:1px solid #999;padding:8px;text-align:right;color:#c0392b">−${fmt(t.deducted)}</td>
          <td style="border:1px solid #999;padding:8px;text-align:right;color:#c0392b">−${fmt(t.tax)}</td>
          <td style="border:1px solid #999;padding:8px;text-align:right">${fmt(t.net)}</td>
        </tr>
      </tbody>
    </table>
    <p style="margin:12px 0 0;font-size:13px;color:#444">${Number(taxPct) > 0 ? `Thuế thu nhập cá nhân đã tạm khấu trừ ${Number(taxPct)}% trên khoản thực nhận theo quy định hiện hành. ` : 'Thuế thu nhập cá nhân: chưa khấu trừ trong kỳ này. '}Các khoản thực nhận trên đã được cộng vào ví CRABOR của quý đối tác. Nếu có thắc mắc về số liệu, vui lòng liên hệ support@crabor.asia.</p>`;

  const html = shell(content, {
    ACCENT: ACCENT.approved,
    SECTION_LABEL: 'Thu nhập · Chứng từ tháng',
    TITLE: `Chứng từ thu nhập ${monthLabel || ''} — CRABOR`,
    PREHEADER: `Bảng chứng từ thu nhập ${monthLabel || ''} của quý đối tác: thực nhận ${fmt(t.net)} từ ${Number(t.count) || 0} đơn.`,
  });

  const text = [
    'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
    'Độc lập - Tự do - Hạnh phúc',
    '',
    'CHỨNG TỪ THU NHẬP CỦA ĐỐI TÁC',
    monthLabel || '',
    '',
    `Kính gửi quý đối tác ${display},`,
    `Đây là bảng chứng từ thống kê thu nhập ${monthLabel || ''} của quý đối tác trên nền tảng CRABOR:`,
    '',
    ...safeRows.map((r, i) => `${i + 1}. ${r.date || ''} | ${r.orderId || ''} | ${r.source || ''} | Doanh thu ${fmt(r.gross)} | Khấu trừ −${fmt(r.deducted)} | Thuế TNCN −${fmt(r.tax)} | Thực nhận ${fmt(r.finalNet ?? r.net)}`),
    '',
    `TỔNG CỘNG (${Number(t.count) || 0} đơn): Doanh thu ${fmt(t.gross)} — Khấu trừ −${fmt(t.deducted)} — Thuế TNCN −${fmt(t.tax)} — Thực nhận ${fmt(t.net)}`,
    '',
    Number(taxPct) > 0 ? `Thuế TNCN đã tạm khấu trừ ${Number(taxPct)}% trên thực nhận theo quy định hiện hành.` : 'Thuế TNCN: chưa khấu trừ trong kỳ này.',
    'Các khoản thực nhận trên đã được cộng vào ví CRABOR của quý đối tác. Thắc mắc liên hệ support@crabor.asia.',
  ].join('\n');

  return { to, subject: `[CRABOR] Chứng từ thu nhập ${monthLabel || ''} của đối tác`, html, text };
}

module.exports = {
  incomeStatementEmail,
  otpEmail,
  registrationEmail,
  resetPasswordEmail,
  walletDueEmail,
  supportTicketEmail,
  supportReplyEmail,
  consultationRegisteredEmail,
  consultationReplyEmail,
  contractReminderEmail,
  displayName,
  isValidEmail,
  shell,
  stripComments,
  ACCENT,
  // nội bộ, phục vụ test
  _internal: { readTpl, escapeHtml, DIR },
};