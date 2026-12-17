'use strict';
/**
 * CẤU HÌNH Support Agent.
 * Có thể override bằng biến môi trường (xem .env.example) mà không sửa code.
 */

const num = (v, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};

const config = {
  // Cửa sổ tiếp nhận khiếu nại: 3 ngày làm việc (DT-6.3, PL-VII-1)
  complaintWindowWorkingDays: num(process.env.SUPPORT_WINDOW_DAYS, 3),

  // Số lượt khiếu nại tối đa trên một đơn (chống lạm dụng)
  maxCasesPerOrder: num(process.env.SUPPORT_MAX_CASES_PER_ORDER, 2),

  // Ngưỡng tự quyết: hoàn tiền/bồi thường <= ngưỡng thì agent tự áp dụng,
  // vượt ngưỡng thì lập quyết định nhưng chờ admin duyệt.
  autoRefundMax: {
    food: num(process.env.SUPPORT_AUTO_MAX_FOOD, 150000),
    laundry: num(process.env.SUPPORT_AUTO_MAX_LAUNDRY, 200000),
    cleaning: num(process.env.SUPPORT_AUTO_MAX_CLEANING, 200000),
  },
  // Trần bồi thường tuyệt đối cho một case (không vượt giá trị đơn/đồ)
  absoluteMaxRefund: num(process.env.SUPPORT_ABS_MAX, 2000000),

  // Thời gian đối tác được phản hồi trước khi quyết định có hiệu lực (DT-6.4)
  partnerResponseHours: num(process.env.SUPPORT_PARTNER_WINDOW_HOURS, 24),

  // SLA xử lý 3-7 ngày làm việc (DT-6.3)
  slaWorkingDays: num(process.env.SUPPORT_SLA_DAYS, 7),

  // Ladder vi phạm trong 30 ngày (PL-IX-2, DT-11.1)
  repeatWindowDays: num(process.env.SUPPORT_REPEAT_WINDOW_DAYS, 30),
  repeatWarningAt: num(process.env.SUPPORT_REPEAT_WARNING_AT, 3),
  repeatSuspendAt: num(process.env.SUPPORT_REPEAT_SUSPEND_AT, 5),
  suspendHours: num(process.env.SUPPORT_SUSPEND_HOURS, 24),

  // Phạt gian dối khi giải quyết khiếu nại (Điều 6.5 Thỏa thuận Đối tác,
  // Điều 7.4 Thỏa thuận Shipper, Phần IX Chính sách): % giá trị đơn hàng bị
  // khiếu nại (gồm tiền hàng + phí giao hàng). Backend tự tính theo tỷ lệ
  // này — agent không tự đặt mức phạt.
  fraudFinePct: num(process.env.SUPPORT_FRAUD_FINE_PCT, 8),

  // Khách bị xác minh khiếu nại gian dối (bằng chứng chứng minh ngược lại):
  // tạm khóa COD trong số ngày này, khiếu nại vẫn được tiếp nhận (PL-IX-4).
  fraudBlockDays: num(process.env.SUPPORT_FRAUD_BLOCK_DAYS, 30),

  // Giá trị quy đổi khi khách không khai được giá trị đồ (giặt là/dọn nhà)
  defaultItemValue: num(process.env.SUPPORT_DEFAULT_ITEM_VALUE, 200000),
  // Bồi thường tối đa theo lần giặt: bội số giá dịch vụ (phải công bố trước khi đặt)
  laundryCompensationMultiple: num(process.env.SUPPORT_LAUNDRY_MULTIPLE, 10),

  // Ghi song song một SupportTicket để admin thấy trong màn hình cũ
  mirrorToSupportTicket: process.env.SUPPORT_MIRROR_TICKET !== '0',

  // Cron tự quét case hết hạn phản hồi / quá SLA (phút). 0 = tắt.
  tickMinutes: num(process.env.SUPPORT_TICK_MINUTES, 10),

  // Ngày làm việc: mặc định bỏ Thứ Bảy (6) và Chủ nhật (0), tính theo giờ VN.
  // Đặt SUPPORT_WEEKEND_DAYS="0" nếu muốn tính cả Thứ Bảy là ngày làm việc.
  weekendDays: String(process.env.SUPPORT_WEEKEND_DAYS || '0,6')
    .split(',').map((x) => Number(String(x).trim())).filter((x) => Number.isInteger(x)),

  // ── AI QUYẾT ĐỊNH ────────────────────────────────────────────────────
  // 'agent'  : Superagent (Claude) đọc hồ sơ và ra quyết định; backend chỉ kiểm
  //            tra chốt an toàn rồi thi hành. Đây là chế độ mặc định.
  // 'engine' : bộ luật nội bộ quyết định (chạy offline/test hoặc dự phòng).
  // Coco AI / Groq KHÔNG tham gia xử lý khiếu nại, chỉ làm chatbot.
  decider: (process.env.SUPPORT_DECIDER || 'agent').toLowerCase(),
  agent: {
    // Ví dụ: https://app.base44.com/api/agents/6a46f596dfbda4d8cd8a1016
    apiUrl: (process.env.SUPERAGENT_API_URL || '').replace(/\/+$/, ''),
    apiKey: process.env.SUPERAGENT_API_KEY || '',
    conversationId: process.env.SUPERAGENT_CONVERSATION_ID || 'default',
    timeoutMs: num(process.env.SUPERAGENT_TIMEOUT_MS, 45000),
    fallbackToEngine: process.env.SUPPORT_AGENT_FALLBACK !== '0',
  },
};

// Pool tài khoản Superagent luân phiên (SUPERAGENT_2_*, SUPERAGENT_3_* …
// tối đa _9): mỗi tài khoản Base44 có quota tin nhắn giới hạn theo ngày,
// hết quota (CreditsExhausted) bridge tự chuyển tài khoản kế tiếp.
const agentPool = [];
const pushAgent = (url, key, conv) => {
  const u = String(url || '').trim().replace(/\/+$/, '');
  const k = String(key || '').trim();
  if (u && k) {
    agentPool.push({
      apiUrl: u, apiKey: k, conversationId: conv || 'default',
      timeoutMs: config.agent.timeoutMs, fallbackToEngine: config.agent.fallbackToEngine,
    });
  }
};
pushAgent(config.agent.apiUrl, config.agent.apiKey, config.agent.conversationId);
for (let i = 2; i <= 9; i += 1) {
  pushAgent(
    process.env[`SUPERAGENT_${i}_API_URL`],
    process.env[`SUPERAGENT_${i}_API_KEY`],
    process.env[`SUPERAGENT_${i}_CONVERSATION_ID`] || 'default',
  );
}
config.agentPool = agentPool;

// Chỉ gọi agent khi có đủ URL và khóa
config.useAgentDecider = config.decider === 'agent' && agentPool.length > 0;

module.exports = config;
