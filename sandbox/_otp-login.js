// Đăng nhập bằng OTP email cho sandbox test.
//
// TRƯỚC ĐÂY các test gọi POST /api/auth/login { phone } và nhận cookie phiên.
// Nhưng endpoint đó cấp session chỉ từ số điện thoại — tức là chính lỗ hổng
// chiếm đoạt tài khoản mà ta vừa vá. Test đang dựa vào lỗ hổng để chạy, nên
// vá xong là test hỏng theo (đúng như nó nên hỏng).
//
// Nay test đi đúng đường đăng nhập thật: xin OTP → đọc mã → xác minh → lấy phiên.
// Mã chỉ được trả về khi NODE_ENV !== 'production', nên đường này không tồn tại
// trên production.
async function loginViaEmailOtp(req, phone) {
  const sent = await req('POST', '/api/auth/send-otp', { body: { phone } });
  if (sent.status !== 200) throw new Error(`send-otp ${phone} -> HTTP ${sent.status}`);

  // Mỗi bộ test đặt tên field khác nhau (`body` ở finance-full, `json` ở bộ
  // khác) nên đọc cả hai — lần trước chỉ đọc `json` nên luôn thấy undefined và
  // tưởng endpoint hỏng.
  const payload = sent.json || sent.body || {};
  const code = payload.devCode;
  if (!code)
    throw new Error(`không lấy được devCode cho ${phone} — phản hồi: ${JSON.stringify(payload).slice(0, 200)}`);

  const ok = await req('POST', '/api/auth/verify-otp', { body: { phone, code } });
  const okBody = ok.json || ok.body || {};
  if (ok.status !== 200 || !okBody.success)
    throw new Error(`verify-otp ${phone} -> HTTP ${ok.status} ${JSON.stringify(okBody)}`);
  if (!ok.cookie) throw new Error(`verify-otp ${phone} không trả cookie phiên`);

  return ok.cookie;
}

module.exports = { loginViaEmailOtp };