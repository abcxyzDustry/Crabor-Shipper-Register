// Kiểm các bản vá phân quyền đợt này — chủ yếu bằng phân tích tĩnh server.js
// và module hocho, kèm một vài kiểm hành vi cho logic socket/session.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRV = fs.readFileSync(path.join(ROOT, 'server.js'), 'utf8');

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('  OK   ' + name); }
  else { fail++; console.log('  SAI  ' + name + (extra ? '  → ' + extra : '')); }
};

// Lấy phần thân một route: từ dòng khai báo tới khối } tương ứng
function routeBody(src, routeSig) {
  const i = src.indexOf(routeSig);
  if (i < 0) return null;
  let depth = 0, started = false;
  for (let k = i; k < src.length; k++) {
    const ch = src[k];
    if (ch === '{') { depth++; started = true; }
    else if (ch === '}') { depth--; if (started && depth <= 0) return src.slice(i, k); }
  }
  return src.slice(i);
}

// ── 1. Route chi cấp session bằng số điện thoại phải BỊ XOÁ ────────────────
console.log('\n=== 1. XOÁ ROUTE CẤP SESSION CHỈ BẰNG SĐT ===');
check('không còn /api/shipper/session', !SRV.includes('app.post("/api/shipper/session"'));
check('không còn /api/partner/session', !SRV.includes('app.post("/api/partner/session"'));
check('không còn req.session.shipperId = shipper._id kiểu cấp trần',
      !/req\.session\.shipperId\s*=\s*shipper\._id;\s*\n\s*req\.session\.role\s*=\s*"shipper"/.test(SRV));

// ── 2. set-password phải bắt buộc OTP ───────────────────────────────────────
console.log('\n=== 2. SET-PASSWORD PHẢI CÓ OTP ===');
const sp = routeBody(SRV, 'app.post("/api/auth/set-password"');
check('route /api/auth/set-password còn tồn tại', !!sp);
check('  có peekPwAuth', /peekPwAuth\s*\(\s*preAuthToken\s*,\s*'customer'/.test(sp || ''));
check('  tiêu token sau khi ghi bằng consumePwAuth', /consumePwAuth\s*\(/.test(sp || ''));
check('  dùng helper cookie chuẩn (có Secure + chữ ký)',
      /buildSignedSessionCookie/.test(sp || '') && !/connect\.sid=\$\{req\.session\.id\}/.test(sp || ''));

// ── 3. X-Session-ID phải bắt buộc chữ ký ───────────────────────────────────
console.log('\n=== 3. X-SESSION-ID PHẢI ĐÃ KÝ ===');
check('không còn fallback nhận sid thô', !/if\s*\(\s*!sid\s*\)\s*sid\s*=\s*xSid/.test(SRV));
check('  unsign rồi mới dùng', /sig\.unsign\(xSid\.slice\(2\)/.test(SRV));

// ── 4. JWT secret của hocho phải fail-closed ────────────────────────────────
console.log('\n=== 4. JWT_SECRET FAIL-CLOSED ===');
const authJs = fs.readFileSync(path.join(ROOT, 'hocho', 'utils', 'auth.js'), 'utf8');
check('không còn secret mặc định hardcode', !authJs.includes('hocho-dev-secret-doi-truoc-khi-deploy-thuc-te'));
check('verifyToken chặn khi thiếu secret', /verifyToken[\s\S]{0,200}if \(!JWT_SECRET\)/.test(authJs));
check('generateToken chặn khi thiếu secret', /generateToken[\s\S]{0,200}if \(!JWT_SECRET\)/.test(authJs));
const envTxt = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
const mSecret = envTxt.match(/^JWT_SECRET=(.*)$/m);
check('.env đã có JWT_SECRET dài >= 32 ký tự',
      !!(mSecret && mSecret[1].trim().length >= 32));
check('.env.example có nêu JWT_SECRET',
      /JWT_SECRET=/.test(fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8')));

// ── 5. Các route đơn hàng phải có kiểm sở hữu ─────────────────────────────
console.log('\n=== 5. ROUTE ĐƠN HÀNG PHẢI KIỂM SỞ HỮU ===');
const ORDER_ROUTES = [
  ['app.patch("/api/orders/:id/schedule"', 'schedule', 'hasSession', /requireOrderAccess/],
  ['app.post("/api/orders/:id/delivery-photo"', 'delivery-photo', 'hasSession', /requireOrderAccess/],
  ['app.get("/api/orders/:id/chat"', 'chat GET', 'hasSession', /requireOrderAccess/],
  ['app.post("/api/orders/:id/chat"', 'chat POST', 'hasSession', /requireOrderAccess/],
  ['app.post("/api/orders/:id/rate"', 'rate', 'hasSession', /requireOrderAccess/],
  ['app.get("/api/cleaning/orders/:id"', 'cleaning GET', 'hasSession', /requireOrderAccess/],
  ['app.get("/api/laundry/orders/:id"', 'laundry GET', 'hasSession', /requireOrderAccess/],
  ['app.patch("/api/cleaning/orders/:id/cancel"', 'cleaning cancel', 'requireOrderAccess', /customerOnly/],
  ['app.patch("/api/laundry/orders/:id/cancel"', 'laundry cancel', 'requireOrderAccess', /customerOnly/],
  ['app.post("/api/cleaning/orders/:id/rate"', 'cleaning rate', 'requireOrderAccess', /customerOnly/],
  ['app.get("/api/ride/:id/tracking"', 'ride tracking', 'hasSession', /requireOrderAccess/],
  ['app.get("/api/ride/:id/route"', 'ride route', 'hasSession', /requireOrderAccess/],
];
for (const [sig, label, guard, extra] of ORDER_ROUTES) {
  const body = routeBody(SRV, sig);
  check(label.padEnd(18) + ' có ' + guard, !!body && new RegExp(guard).test(body));
  check(label.padEnd(18) + ' có kiểm sở hữu', !!body && extra.test(body));
}

// Laundry status + 2 route shipper: kiểm thủ công vì luồng nhận đơn đặc biệt
const lstatus = routeBody(SRV, 'app.patch("/api/laundry/orders/:id/status"');
check('laundry status    có 401', /hasSession/.test(lstatus || ''));
check('laundry status    chặn sửa đơn của người khác',
      /Đơn này đang do người khác phụ trách/.test(lstatus || ''));
const dqr = routeBody(SRV, 'app.post("/api/laundry/orders/:id/delivery-qr"');
check('laundry delivery-qr   chặn shipper khác', /không phụ trách đơn này/i.test(dqr || ''));
const cpay = routeBody(SRV, 'app.post("/api/laundry/orders/:id/confirm-payment"');
check('laundry confirm-pay   chặn shipper khác', /không phụ trách đơn này/i.test(cpay || ''));

// ── 6. Chat: from phải lấy từ session ──────────────────────────────────────
console.log('\n=== 6. KHÔNG GIẢ DANH TRONG CHAT ===');
const chatPost = routeBody(SRV, 'app.post("/api/orders/:id/chat"');
check('chat POST không lấy `from` từ req.body', !/const\s*\{\s*from\s*,/.test(chatPost || ''));
check('chat POST suy ra from từ session', /const from = s\.shipperId/.test(chatPost || ''));
check('socket sendChatMessage suy ra from từ session',
      /const from = a\.shipperId/.test(SRV));

// ── 7. Support: bỏ nhánh đọc ticket theo SĐT ───────────────────────────────
console.log('\n=== 7. SUPPORT KHÔNG ĐỌC TICKET THEO SĐT ===');
const supMy = routeBody(SRV, 'app.get("/api/support/my"');
check('bỏ nhánh role && phone', !/else if \(role && phone\)/.test(supMy || ''));

// ── 8. Coco: quyền lấy từ session ──────────────────────────────────────────
console.log('\n=== 8. COCO LẤY QUYỀN TỪ SESSION ===');
const cocoHist = routeBody(SRV, 'app.get("/api/coco/history"');
const cocoDel = routeBody(SRV, 'app.delete("/api/coco/session"');
check('coco history dùng sessionIdentity', /sessionIdentity\(req\)/.test(cocoHist || ''));
check('coco history không còn so sánh theo query userId',
      !/userType === 'shipper'/.test(cocoHist || ''));
check('coco xoá session dùng sessionIdentity', /sessionIdentity\(req\)/.test(cocoDel || ''));
check('coco xoá session so chính session', /String\(chat\.userId\) !== me\.id/.test(cocoDel || ''));

// ── 9. Socket.IO ───────────────────────────────────────────────────────────
console.log('\n=== 9. SOCKET.IO CÓ XÁC THẨU ===');
check('có io.use xác thực cookie', /io\.use\(async \(socket, next\)/.test(SRV));
check('  chỉ nhận cookie đã ký', /raw\.startsWith\("s:"\)/.test(SRV));
check('có socketOwnsId', /function socketOwnsId/.test(SRV));
check('có socketOwnsOrder', /function socketOwnsOrder/.test(SRV));
check('joinRoom kiểm phòng riêng theo id', /socketOwnsId\(socket, id\)/.test(SRV));
check('joinRoom admin fail-closed',
      !/if \(key && appKey !== key\) return;/.test(SRV));
check('shipper_location_update chặn của người khác',
      /shipper_location_update[\s\S]{0,400}if \(!socketOwnsId\(socket, shipperId\)\) return;/.test(SRV));
check('shipper_toggle_module chặn của người khác',
      /shipper_toggle_module[\s\S]{0,400}if \(!socketOwnsId\(socket, shipperId\)\) return;/.test(SRV));

// ── 10. Đăng ký: tra cứu hồ sơ — KHÔNG rate limit theo IP (đã bỏ có chủ ý) ──
// Mạng di động VN dùng CGNAT: giới hạn theo IP khiến người dùng thật phải
// chung IP với bot quét bị chặn oan, thấy "Lỗi kết nối" dù mạng bình thường.
// Hàng phòng vệ còn lại cho việc liệt kê SĐT: regex phải neo tuyệt đối.
console.log('\n=== 10. TRA CỨU HỒ SƠ ===');
const lookup = routeBody(SRV, 'app.get("/api/register/lookup"');
check('KHÔNG còn rate limit theo IP trong route', !/rateLimit\(`register-lookup/.test(lookup || ''));
check('regex được neo ^…$', /\$regex: '\^'/.test(lookup || ''));
check('escape ký tự regex', /replace\(\/\[\.\*\+\?\^\$\{\}\(\)\|\[\\\]\\\\\]/.test(lookup || ''));

// ── 11. Partner đọc đơn: fail-closed ──────────────────────────────────────
console.log('\n=== 11. PARTNER ĐỌC ĐƠN FAIL-CLOSED ===');
const pGet = routeBody(SRV, 'app.get("/api/partner/orders/:id"');
check('bỏ điều kiện `order.partnerId &&` ở route đọc',
      !/if \(order\.partnerId && order\.partnerId\.toString\(\) !== partnerId\.toString\(\)\)\s*\n\s*return res\.status\(403\)/.test(pGet || ''));

// ── 12. Mã đơn phải dùng CSPRNG ────────────────────────────────────────────
console.log('\n=== 12. MÃ ĐƠN KHÔNG ĐOÁN ĐƯỢC ===');
check('LAU- dùng secureChars', /"LAU-" \+ secureChars\(/.test(SRV));
check('CLN- dùng secureChars', /"CLN-" \+ secureChars\(/.test(SRV));
check('không còn LAU- + Date.now()', !/this\.orderId = "LAU-" \+ Date\.now\(\)/.test(SRV));
check('không còn CLN- + Date.now()', !/this\.orderId = "CLN-" \+ Date\.now\(\)/.test(SRV));

// ── 13. hocho ──────────────────────────────────────────────────────────────
console.log('\n=== 13. MODULE HỌCH HỘ ===');
const hcOrder = fs.readFileSync(path.join(ROOT, 'hocho', 'routes', 'api', 'order.js'), 'utf8');
const hcStatus = routeBody(hcOrder, "router.get('/status'");
check('order/status lọc theo customer_id',
      /findOne\(\{ _id: order_id, customer_id: req\.customerId \}\)/.test(hcStatus || ''));

const hcChat = fs.readFileSync(path.join(ROOT, 'hocho', 'routes', 'api', 'chat.js'), 'utf8');
check('chat/read có kiểm ownsOrder', (routeBody(hcChat, "router.post('/read'") || '').includes('ownsOrder'));
check('chat/unread có kiểm ownsOrder', (routeBody(hcChat, "router.get('/unread'") || '').includes('ownsOrder'));

const hcUpload = fs.readFileSync(path.join(ROOT, 'hocho', 'routes', 'api', 'upload.js'), 'utf8');
check('upload ghi owner_id khi tạo ảnh thẻ', /owner_id:\s*req\.customerId/.test(hcUpload));
check('xem ảnh thẻ kiểm chủ ảnh', /String\(photo\.owner_id\) !== String\(decoded\.id\)/.test(hcUpload));
const hcModel = fs.readFileSync(path.join(ROOT, 'hocho', 'models', 'StudentCardPhoto.js'), 'utf8');
check('model StudentCardPhoto có owner_id', /owner_id:/.test(hcModel));

// ── 14. Agent job phải có executorAuth ────────────────────────────────────
console.log('\n=== 14. AGENT JOB ===');
check('download có executorAuth', /app\.get\("\/api\/agent\/jobs\/:id\/download", executorAuth/.test(SRV));
check('spec có executorAuth', /app\.get\("\/api\/agent\/jobs\/:id\/spec", executorAuth/.test(SRV));

// ── 15. Không rò địa chỉ qua đánh giá công khai ──────────────────────────
console.log('\n=== 15. ĐÁNH GIÁ CÔNG KHAI KHÔNG RÒ ĐỊA CHỈ ===');
const pubRatings = routeBody(SRV, 'app.get("/api/shipper/:id/public-ratings"');
check('không còn fallback order.address',
      !/orderInfo:[^\n]*\|\|\s*r\.address/.test(pubRatings || ''));
check('không select field address', !/select\([^)]*\baddress\b[^)]*\)/.test(pubRatings || ''));

check('shipperLocation relay chi don cua minh',
      /socket\.on\("shipperLocation", async[\s\S]{0,200}socketOwnsOrder/.test(SRV));
check('partnerUpdate relay chi don cua minh',
      /socket\.on\("partnerUpdate", async[\s\S]{0,200}socketOwnsOrder/.test(SRV));
check('incomingCallNotify relay chi don cua minh',
      /socket\.on\("incomingCallNotify", async[\s\S]{0,200}socketOwnsOrder/.test(SRV));

// ── 16. Chống rò IP / WebRTC ──────────────────────────────────────
console.log('\n=== 16. CHỔNG RÒ IP / WEBRTC ===');
// WebRTC khong duoc dung o bat dau -> khong co ung vien lo rieng
const all = ['public/index.html','public/user.html','public/shipper.html','public/partner.html',
             'public/vi-tra-sau.html','public/register.html','public/landing.js',
             'public/coco-widget.js','public/csp-handlers.js','public/register.js']
  .map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
check('web khong tao RTCPeerConnection', !/RTCPeerConnection/.test(all));
check('web khong goi getUserMedia', !/getUserMedia/.test(all));
check('web khong khai bao iceServers / stun / turn',
      !/iceServers|\bstun:|\bturn:/.test(all));
// connect-src phai khoe danh sach host, khong dung "https:"
check("connect-src khong con 'https:' (cho phep moi host)",
      !/connect-src[^"]*'self' https:/.test(SRV));
check('connect-src cho phep chinh wss cua domain',
      /connect-src[^"]*wss:\/\/crabor\.asia/.test(SRV));
check('connect-src van cho beacon Cloudflare',
      /connect-src[^"]*cloudflareinsights\.com/.test(SRV));
// Permissions-Policy chan media
const pp = (SRV.match(/res\.setHeader\('Permissions-Policy',[\s\S]{0,400}?\);/) || [''])[0];
check('Permissions-Policy chan camera', /camera=\(\)/.test(pp));
check('Permissions-Policy chan microphone', /microphone=\(\)/.test(pp));
check('Permissions-Policy chan display-capture',
      /display-capture=\(\)/.test(pp));

console.log('\n' + '─'.repeat(58));
console.log('  PASS: ' + pass + '    FAIL: ' + fail);
console.log('─'.repeat(58));
process.exit(fail ? 1 : 0);