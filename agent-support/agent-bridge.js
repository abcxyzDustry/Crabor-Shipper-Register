'use strict';
/**
 * AGENT BRIDGE - đưa hồ sơ khiếu nại cho Superagent (Claude) quyết định.
 *
 * Luồng: server CRABOR -> API của Superagent -> câu trả lời JSON -> chốt an toàn
 * (validate-decision.js) -> thi hành. Coco AI / Groq KHÔNG tham gia bước này,
 * Coco chỉ còn là chatbot.
 *
 * Cấu hình (.env):
 *   SUPERAGENT_API_URL=https://app.base44.com/api/agents/<agent_id>
 *   SUPERAGENT_API_KEY=<personal access token của agent>
 *   SUPERAGENT_CONVERSATION_ID=default
 *   SUPERAGENT_TIMEOUT_MS=45000
 *
 * Chuẩn API thực tế của Base44 (đã kiểm chứng trực tiếp): khóa gửi qua
 * header "Authorization: Bearer <token>" (gửi kèm header api_key sẽ bị
 * 401), body là {"content": "<tin nhắn>"} (field "message" bị 422).
 */

const { CLAUSES, ISSUES, ISSUE_LABELS } = require('./policy-book');

const fmt = (n) => Number(n || 0).toLocaleString('vi-VN') + 'đ';

// Điều khoản nền luôn đưa vào hồ sơ để agent có đủ căn cứ chung
const BASE_CLAUSES = [
  'DT-3.1', 'DT-3.2', 'DT-3.3', 'DT-3.4', 'DT-6.1', 'DT-6.2', 'DT-6.3', 'DT-6.4',
  'DT-7.1', 'DT-7.2', 'DT-7.3', 'DT-9.1', 'DT-9.2', 'DT-9.3',
  'DT-11.1', 'DT-6.5', 'DT-7.4',
  'PL-VII-1', 'PL-VIII-1', 'PL-VIII-2', 'PL-IX-1', 'PL-IX-2', 'PL-IX-3', 'PL-IX-4',
];

function clauseBlock(extraIds = []) {
  const ids = [...new Set([...BASE_CLAUSES, ...extraIds])].filter((id) => CLAUSES[id]);
  return ids.map((id) => `- ${id} | ${CLAUSES[id].doc}, ${CLAUSES[id].ref}: ${CLAUSES[id].text}`).join('\n');
}

function issueMenu(module) {
  return Object.entries(ISSUES)
    .filter(([, r]) => !module || r.module === module)
    .map(([id, r]) => `- ${id}: ${ISSUE_LABELS[id] || id} (mức ${r.severity}, bên chịu mặc định ${r.liable})`)
    .join('\n');
}

/** Dựng hồ sơ gửi agent. Tách riêng để test được nội dung. */
function buildPrompt(ctx) {
  const {
    order = {}, module, text, cls = {}, party, config, repeatCount = 0,
    hasEvidence, evidenceUrls = [], claimedItemValue = 0, orderValues = {}, workingDaysOld = 0,
    partnerText = '',
  } = ctx;

  const rule = ISSUES[cls.issueType] || {};
  const maxAuto = (config && config.autoRefundMax && config.autoRefundMax[module]) || 0;
  const absMax = (config && config.absoluteMaxRefund) || 0;

  const items = (order.items || []).map((i) => `${i.qty || 1} x ${i.name} (${fmt(i.price)})`).join('; ') || 'không có';

  return [
    'Bạn là bộ phận xử lý khiếu nại của CRABOR, nền tảng trung gian gồm đồ ăn, giặt là và dọn nhà.',
    'Hãy đọc khiếu nại, dữ liệu đơn và các điều khoản dưới đây rồi ra quyết định. Chỉ dùng đúng các mã điều khoản được liệt kê.',
    '',
    '[KHIẾU NẠI CỦA KHÁCH]',
    `Nội dung: "${text}"`,
    `Có ảnh/bằng chứng: ${hasEvidence ? 'có' : 'không'}${evidenceUrls.length ? ' (' + evidenceUrls.length + ' tệp đính kèm trong tin nhắn này - hãy xem trực tiếp từng ảnh)' : ''}`,
    `Giá trị đồ khách khai: ${claimedItemValue ? fmt(claimedItemValue) : 'không khai'}`,
    ...(partnerText ? [
      '',
      '[GIẢI TRÌNH CỦA ĐỐI TÁC/SHIPPER]',
      `"${partnerText}"`,
      'Ảnh giải trình của đối tác/shipper cũng được đính kèm trong tin nhắn này nếu có.',
    ] : []),
    '',
    '[ĐƠN HÀNG]',
    `Mã đơn: ${order.orderId || '(không có)'} | Dịch vụ: ${module}`,
    `Hàng hóa: ${items}`,
    `Tiền hàng: ${fmt(orderValues.goodsValue)} | Phí ship: ${fmt(orderValues.shipFee)} | Tổng khách trả: ${fmt(orderValues.total)}`,
    `Thanh toán: ${order.paymentMethod || 'không rõ'} (${order.paymentStatus || 'không rõ'})`,
    `Đặt lúc: ${order.createdAt || 'không rõ'} | Giao/hoàn tất: ${order.deliveredAt || order.completedAt || 'chưa'}`,
    `Số ngày làm việc tính đến hôm nay: ${workingDaysOld}`,
    `Đối tác: ${(party && (party.doc.bizName || party.doc.fullName)) || 'không xác định'}`,
    `Shipper: ${order.shipperId ? 'có' : 'không có'}`,
    `Số khiếu nại của bên này trong 30 ngày: ${repeatCount}`,
    '',
    '[PHÂN LOẠI SƠ BỘ CỦA HỆ THỐNG]',
    `Gợi ý: ${cls.issueType || 'chưa rõ'} (${ISSUE_LABELS[cls.issueType] || ''}), độ tin cậy ${cls.confidence || 'thấp'}`,
    `Từ khóa khớp: ${(cls.matches || []).join(', ') || 'không có'}`,
    `Cờ leo thang: ${(cls.escalateReasons || []).join(', ') || 'không có'}`,
    '',
    `[DANH MỤC LOẠI KHIẾU NẠI HỢP LỆ cho dịch vụ ${module}]`,
    issueMenu(module),
    '',
    '[ĐIỀU KHOẢN ĐƯỢC DÙNG]',
    clauseBlock(rule.citations || []),
    '',
    '[CHỐT AN TOÀN BẮT BUỘC]',
    `- Trần hoàn tiền tuyệt đối một hồ sơ: ${fmt(absMax)}. Ngưỡng tự động thi hành: ${fmt(maxAuto)}.`,
    '- Vượt ngưỡng tự động vẫn được đề xuất, nhưng đặt "autoApply": false để admin duyệt.',
    '- Không được nêu mức chiết khấu, mức nhận tiền nội bộ của đối tác cho khách.',
    '- Không bịa điều khoản. Chỉ trích mã có trong danh sách trên.',
    '- Thiếu căn cứ hoặc thiếu bằng chứng mà quy định yêu cầu bằng chứng: đặt "autoApply": false và nói rõ cần người xem.',
    '- Mất tài sản, ngộ độc, đe dọa, vấn đề pháp lý: luôn "autoApply": false.',
    '- Khi có ảnh bằng chứng đính kèm: hãy xem từng ảnh, đối chiếu số lượng món/đồ trong ảnh với đơn hàng, mốc thời gian trên ảnh (nếu có) với thời điểm lấy/giao hàng. Nêu nhận xét ảnh trong "reasoning".',
    `- Nếu bằng chứng cho thấy đối tác/shipper GIAN DỐI khi giải quyết khiếu nại (ảnh giả/đã chỉnh sửa, báo cáo sai sự thật về việc đã giao/đã thực hiện đơn, che giấu hoặc xóa bằng chứng — đối chiếu ảnh với đơn, thời gian, giải trình): đặt "penalty": {"level":"fine_fraud"} theo Điều 6.5 (đối tác)/7.4 (shipper)/Phần IX Chính sách; backend tự tính mức phạt ${((config && config.fraudFinePct) || 8)}% giá trị đơn bị khiếu nại (gồm tiền hàng + phí giao) cho mỗi lần vi phạm.`,
    '- Nếu ảnh chứng minh khiếu nại của khách sai sự thật (đủ món, giao đúng, khớp thời gian): đặt "liableParty":"customer", "refund":{"amount":0,"route":"none"}, "deduction":{"amount":0,"from":"none"}, "customerPenalty":{"action":"block_cod","days":<số ngày tương xứng mức độ, mặc định 30>} theo PL-IX-4 (chỉ khóa COD — khiếu nại vẫn được tiếp nhận xử lý). Chỉ dùng khi ảnh rõ ràng và đối chiếu được với đơn.',
    '',
    '[ĐỊNH DẠNG TRẢ VỀ] Chỉ trả về đúng một khối JSON, không thêm chữ nào khác:',
    '{',
    '  "issueType": "<một mã trong danh mục trên>",',
    '  "liableParty": "partner" | "shipper" | "customer" | "none",',
    '  "refund": { "amount": <số nguyên đồng>, "route": "wallet" | "original_method" | "none" },',
    '  "deduction": { "amount": <số nguyên đồng>, "from": "partner" | "shipper" | "none" },',
    '  "penalty": { "level": "none" | "reminder" | "warning" | "suspend_24h" | "suspend_review" | "fine_fraud" },',
    '  "customerPenalty": { "action": "none" | "block_cod", "days": <số ngày khi block_cod, mặc định 30> },',
    '  "citations": ["DT-3.3", "PL-VIII-1"],',
    '  "autoApply": true | false,',
    '  "customerMessage": "<3 đến 5 câu tiếng Việt gửi khách, nêu rõ căn cứ>",',
    '  "reasoning": "<2 đến 3 câu vì sao chọn bên chịu trách nhiệm và mức xử lý>"',
    '}',
  ].join('\n');
}

/** Lấy object JSON đầu tiên trong câu trả lời của agent. */
function parseDecision(text) {
  if (!text) return null;
  const s = String(text);
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [];
  if (fenced) candidates.push(fenced[1]);
  candidates.push(s);
  for (const c of candidates) {
    const start = c.indexOf('{');
    if (start < 0) continue;
    // quét cân bằng ngoặc để lấy đúng object
    let depth = 0;
    for (let i = start; i < c.length; i += 1) {
      if (c[i] === '{') depth += 1;
      else if (c[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          try { return JSON.parse(c.slice(start, i + 1)); } catch (_) { break; }
        }
      }
    }
  }
  return null;
}

/** Rút text từ nhiều kiểu phản hồi API khác nhau. */
function extractText(payload) {
  if (!payload) return '';
  if (typeof payload === 'string') return payload;
  const paths = [
    payload.data && payload.data.message && payload.data.message.content,
    payload.data && payload.data.message && payload.data.message.text,
    payload.data && payload.data.reply,
    payload.data && payload.data.content,
    payload.data && payload.data.text,
    payload.message && payload.message.content,
    payload.message && payload.message.text,
    payload.reply,
    payload.content,
    payload.text,
    payload.answer,
  ];
  for (const p of paths) {
    if (typeof p === 'string' && p.trim()) return p;
    if (Array.isArray(p)) {
      const joined = p.map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') return String(part.text || part.content || '');
        return '';
      }).join('').trim();
      if (joined) return joined;
    }
  }
  try { return JSON.stringify(payload); } catch (_) { return ''; }
}

// Base44 không có conversation mang tên 'default': phải gọi POST
// /conversations để lấy id thật (trả về conversation trực tiếp của agent).
// Cache theo apiUrl trong bộ nhớ tiến trình; cấu hình sẵn id cụ thể trong
// SUPERAGENT_CONVERSATION_ID thì dùng luôn, không cần tạo.
const conversationCache = new Map();

function conversationIdFrom(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const id = payload.id || payload._id
    || (payload.data && (payload.data.id || payload.data._id)) || null;
  return id ? String(id) : null;
}

async function resolveConversationId(agent, doFetch, signal) {
  const configured = String(agent.conversationId || 'default');
  if (configured !== 'default') return configured;
  const cached = conversationCache.get(agent.apiUrl);
  if (cached) return cached;
  try {
    const res = await doFetch(`${agent.apiUrl}/conversations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${agent.apiKey}` },
      body: JSON.stringify({}),
      signal,
    });
    const text = await res.text();
    let payload = null;
    try { payload = JSON.parse(text); } catch (_) { payload = null; }
    const id = conversationIdFrom(payload);
    if (id) {
      conversationCache.set(agent.apiUrl, id);
      return id;
    }
  } catch (_) { /* rơi xuống dùng id cấu hình bên dưới */ }
  return configured;
}

// ── Pool tài khoản luân phiên ────────────────────────────────────
// Mỗi tài khoản Base44 có quota 5 credit/ngày (trừ vào hạn mức 25/tháng,
// reset 08:00 giờ Hà Nội): hết quota ngày (CreditsExhaustedError) hoặc token
// lỗi (401/403) thì bridge tự chuyển tài khoản kế tiếp trong cùng một lần
// gọi. Tài khoản đã hết credit trong ngày bị xếp xuống cuối danh sách thử
// và tự trở lại đầu danh sách sau mốc reset 08:00 hôm sau.
const exhaustedAgents = new Map(); // apiUrl -> thời điểm hết credit (ms)
let rotationCursor = 0;

// Mốc reset quota ngày tiếp theo (08:00 Asia/Ho_Chi_Minh, UTC+7 không DST)
function nextDailyResetAfter(ts) {
  const HANOI_OFFSET = 7 * 3600e3;
  const d = new Date(ts + HANOI_OFFSET);
  const resetToday = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8, 0, 0) - HANOI_OFFSET;
  return resetToday > ts ? resetToday : resetToday + 86400e3;
}

function pruneExhausted(nowMs = Date.now()) {
  for (const [url, at] of [...exhaustedAgents.entries()]) {
    if (nextDailyResetAfter(at) <= nowMs) exhaustedAgents.delete(url);
  }
}

function isCreditsError(err) {
  const m = String((err && err.message) || '');
  return /CreditsExhausted/i.test(m) || /limit of messages/i.test(m);
}

function isRotatableError(err) {
  // Hết credit / token lỗi: tài khoản cụ thể có vấn đề -> chuyển tài khoản kế.
  // Timeout/abort: sandbox của tài khoản đó chậm -> cũng thử tài khoản kế
  // trước khi rơi về bộ luật nội bộ.
  const m = String((err && err.message) || '');
  return isCreditsError(err) || err.status === 401 || err.status === 403
    || /abort|timeout|timed out/i.test(m);
}

// ── Ảnh bằng chứng: tải lên Base44 rồi gửi kèm dạng file_urls ─────
// Chuẩn Base44 (OpenAPI): POST /api/files/apps/{app_id}/upload (multipart)
// trả về url công khai; tin nhắn nhận thêm "file_urls" để agent xem ảnh
// trực tiếp (đã xác thực: agent đọc được chữ trong ảnh qua luồng này).
// Cache theo (agent, url nguồn) để cùng một ảnh không upload lại.
const uploadedFileCache = new Map();

async function uploadEvidenceFile(agent, sourceUrl, doFetch, signal) {
  const cacheKey = `${agent.apiUrl}|${sourceUrl}`;
  if (uploadedFileCache.has(cacheKey)) return uploadedFileCache.get(cacheKey);
  const origin = new URL(agent.apiUrl).origin;
  const appId = agent.apiUrl.split('/').filter(Boolean).pop();
  const imgRes = await doFetch(sourceUrl, { signal });
  if (!imgRes || imgRes.ok === false) throw new Error(`tải ảnh bằng chứng lỗi HTTP ${imgRes && imgRes.status}`);
  const ctype = (imgRes.headers && typeof imgRes.headers.get === 'function' && imgRes.headers.get('content-type')) || '';
  if (ctype && !ctype.startsWith('image/')) throw new Error(`định dạng không phải ảnh: ${ctype}`);
  if (typeof imgRes.arrayBuffer !== 'function') throw new Error('không đọc được dữ liệu ảnh');
  const buf = Buffer.from(await imgRes.arrayBuffer());
  if (!buf.length || buf.length > 20 * 1024 * 1024) throw new Error('ảnh quá lớn hoặc rỗng');
  const ext = ((String(sourceUrl).match(/\.([a-z0-9]{3,4})(?:\?|$)/i) || [])[1] || 'jpg').toLowerCase();
  const fd = new FormData();
  fd.append('file', new Blob([buf], { type: ctype || 'image/jpeg' }), `evidence.${ext}`);
  fd.append('visibility', 'public');
  const up = await doFetch(`${origin}/api/files/apps/${appId}/upload`, {
    method: 'POST',
    headers: { authorization: `Bearer ${agent.apiKey}` },
    body: fd,
    signal,
  });
  const upText = await up.text();
  let payload = null;
  try { payload = JSON.parse(upText); } catch (_) { payload = null; }
  const url = payload && payload.url;
  if (!up.ok || !url) throw new Error(`upload ảnh lỗi HTTP ${up.status}: ${String(upText).slice(0, 160)}`);
  uploadedFileCache.set(cacheKey, url);
  return url;
}

async function resolveEvidenceFileUrls(agent, sources, doFetch, signal) {
  const urls = [];
  for (const src of (sources || []).slice(0, 4)) {
    if (!src || typeof src !== 'string' || !/^https?:\/\//i.test(src)) continue;
    try {
      urls.push(await uploadEvidenceFile(agent, src, doFetch, signal));
    } catch (_) { /* ảnh lỗi thì bỏ qua ảnh đó, hồ sơ vẫn xử lý bằng phần còn lại */ }
  }
  return urls;
}

async function askOneAgent(agent, prompt, doFetch, fileSources) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), agent.timeoutMs || 45000) : null;
  const signal = ctrl ? ctrl.signal : undefined;
  try {
    const fileUrls = fileSources && fileSources.length
      ? await resolveEvidenceFileUrls(agent, fileSources, doFetch, signal)
      : [];
    const postMessage = async (conversationId) => {
      const url = `${agent.apiUrl}/conversations/${encodeURIComponent(conversationId)}/messages`;
      const res = await doFetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${agent.apiKey}` },
        body: JSON.stringify(fileUrls.length ? { content: prompt, file_urls: fileUrls } : { content: prompt }),
        signal,
      });
      const bodyText = await res.text();
      let payload = null;
      try { payload = JSON.parse(bodyText); } catch (_) { payload = bodyText; }
      return { res, bodyText, payload };
    };

    let conversationId = await resolveConversationId(agent, doFetch, signal);
    let { res, bodyText, payload } = await postMessage(conversationId);

    // Conversation không tồn tại (id cấu hình sai/hết hạn): tạo mới và thử lại một lần.
    if (!res.ok && res.status === 404 && /conversation not found/i.test(String(bodyText))) {
      conversationCache.delete(agent.apiUrl);
      const fresh = await resolveConversationId(
        { ...agent, conversationId: 'default' }, doFetch, signal,
      );
      if (fresh && fresh !== conversationId) {
        conversationId = fresh;
        ({ res, bodyText, payload } = await postMessage(conversationId));
      }
    }

    if (!res.ok) {
      const err = new Error(`Superagent API ${res.status}: ${String(bodyText).slice(0, 300)}`);
      err.status = res.status;
      throw err;
    }
    return { text: extractText(payload), raw: payload };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function askAgent({ prompt, config, fetchImpl, logger, fileSources = [] }) {
  const doFetch = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) throw new Error('Môi trường không có fetch');

  const pool = ((config && config.agentPool && config.agentPool.length)
    ? config.agentPool
    : [(config && config.agent) || {}])
    .filter((a) => a && a.apiUrl && a.apiKey);
  if (!pool.length) throw new Error('Chưa cấu hình SUPERAGENT_API_URL / SUPERAGENT_API_KEY');

  // Thứ tự thử: xoay vòng điểm bắt đầu để chia tải giữa các tài khoản;
  // tài khoản hết credit trong ngày xếp cuối (tự trở lại sau mốc 08:00).
  pruneExhausted();
  const start = rotationCursor % pool.length;
  rotationCursor += 1;
  const rotated = [...pool.slice(start), ...pool.slice(0, start)];
  const ordered = [
    ...rotated.filter((a) => !exhaustedAgents.has(a.apiUrl)),
    ...rotated.filter((a) => exhaustedAgents.has(a.apiUrl)),
  ];

  const started = Date.now();
  let lastErr = null;
  for (const agent of ordered) {
    try {
      const out = await askOneAgent(agent, prompt, doFetch, fileSources);
      return { ...out, ms: Date.now() - started, agentUrl: agent.apiUrl };
    } catch (e) {
      lastErr = e;
      if (isCreditsError(e)) exhaustedAgents.set(agent.apiUrl, Date.now());
      if (!isRotatableError(e) || ordered.length === 1) {
        if (logger) logger.warn('[Support Agent] gọi Superagent lỗi: ' + e.message);
        throw e;
      }
      if (logger) logger.warn(`[Support Agent] tài khoản ${agent.apiUrl} lỗi (${e.message.slice(0, 120)}), chuyển tài khoản kế tiếp`);
    }
  }
  throw lastErr || new Error('Superagent: không có tài khoản nào gọi được');
}

/**
 * Tạo bộ quyết định bằng agent.
 * Trả { decision, error, ms, prompt }. decision = null nghĩa là phải dùng dự phòng.
 */
function createAgentDecider({ config, fetchImpl = null, logger = console }) {
  return async function agentDecider(ctx) {
    const prompt = buildPrompt({ ...ctx, config });
    try {
      const out = await askAgent({ prompt, config, fetchImpl, logger, fileSources: ctx.evidenceUrls || [] });
      const decision = parseDecision(out.text);
      if (!decision) {
        return { decision: null, error: 'Agent trả lời không có JSON quyết định', ms: out.ms, prompt, text: out.text };
      }
      return { decision, error: null, ms: out.ms, prompt, text: out.text };
    } catch (e) {
      return { decision: null, error: e.message, ms: 0, prompt };
    }
  };
}

/**
 * Dựng prompt trả lời tư vấn từ landing page (khách/shipper/partner điền form).
 * Dữ liệu chính thống trích từ Thỏa thuận hợp tác của từng vai trò — agent chỉ
 * diễn đạt lại theo đúng câu hỏi trong ghi chú, không tự chế thêm số liệu.
 */
function buildConsultationPrompt({ role = 'customer', name = '', note = '', baseUrl = 'https://crabor.asia' } = {}) {
  const r = String(role || 'customer').toLowerCase();
  const base = String(baseUrl || 'https://crabor.asia').replace(/\/+$/, '');
  const FACTS = {
    customer: [
      `- Ứng dụng CRABOR CHƯA có trên App Store/Google Play ở thời điểm này: CRABOR đang hoàn tất khai báo với Bộ Công Thương và dự kiến đầu tháng 2/2027 sẽ có thông báo ra mắt chính thức.`,
      `- Khách theo dõi thông tin tại ${base}; email khách để lại ở biểu mẫu tư vấn đã được ghi nhận để CRABOR chủ động thông báo khi ra mắt.`,
      `- Trang đăng ký hồ sơ trên website chỉ dành cho SHIPPER/ĐỐI TÁC nộp hồ sơ làm việc cùng CRABOR — tuyệt đối không hướng khách hàng vào trang đó, không nói khách "đăng ký tại đó để nhận thông báo" và không khuyên khách tải ứng dụng tại đó.`,
      `- Tuyệt đối không gửi link kho ứng dụng (App Store/Google Play) vì chưa phát hành.`,
    ],
    shipper: [
      `- Phí hồ sơ đăng ký shipper: một lần 200.000 đồng (Điều 3.1 Thỏa thuận shipper) — gồm chi phí thẩm định, xử lý hồ sơ, đối chiếu giấy tờ, xác thực danh tính, tạo và kích hoạt tài khoản.`,
      `- Phí chỉ thu SAU khi hồ sơ được duyệt và TRƯỚC khi kích hoạt tài khoản, có chứng từ; đây là phí dịch vụ, không phải ký quỹ/đặt cọc. Đã kích hoạt thì không hoàn lại, trừ trường hợp CRABOR không kích hoạt được hoặc lỗi của CRABOR thì hoàn đủ trong 05 ngày làm việc (Điều 3.2).`,
      `- Hồ sơ cần nộp (Điều 2): giấy tờ tùy thân (CCCD), giấy đăng ký xe, giấy phép lái xe theo danh mục CRABOR công bố, và xác thực danh tính điện tử (eKYC) khi đăng ký.`,
      `- CRABOR không cung cấp đồng phục/túi/thùng đựng đồ ăn — shipper tự chuẩn bị phương tiện và dụng cụ giao hàng (Điều 3.5).`,
      `- Thu nhập: thù lao từng cuốc hiển thị trước khi nhận đơn; CRABOR khấu trừ chiết khấu 20% trên tổng thu nhập mỗi cuốc (Điều 3.3). Ngoài phí hồ sơ và các khoản nêu trên, không thu phí tham gia/ký quỹ/đặt cọc/trả trước nào khác.`,
      `- Link đăng ký: ${base}/register#shipper`,
    ],
    partner: [
      `- Phí đăng ký đối tác: không thu phí tham gia/ký quỹ/đặt cọc (Điều 5.1e Thỏa thuận đối tác).`,
      `- Hoa hồng: 20% trên giá trị đơn hàng thành công; phí xử lý thanh toán trực tuyến thu đúng bằng mức đơn vị thanh toán (Ví MoMo) tính cho CRABOR trên phần giá trị thuộc về đối tác (hiện 1% giá trị giao dịch, chưa gồm thuế GTGT), không áp dụng cho đơn COD (Điều 5.1).`,
      `- Gói ưu tiên hiển thị là tùy chọn: 50.000 đồng/giờ nếu đối tác tự mua trong ứng dụng (Điều 5.1d).`,
      `- Hồ sơ cần có (Điều 2): giấy tờ tùy thân hoặc giấy đăng ký kinh doanh (hoặc giấy tờ hợp pháp tương đương) và các giấy phép/chứng nhận bắt buộc theo loại dịch vụ (ví dụ giấy chứng nhận đủ điều kiện an toàn thực phẩm với đồ ăn).`,
      `- Link đăng ký: ${base}/register#partner`,
    ],
  };
  const facts = FACTS[r] || FACTS.customer;
  const roleLabel = { customer: 'Khách hàng', shipper: 'Shipper (đối tác giao hàng)', partner: 'Đối tác (quán/tiệm/dịch vụ)' }[r] || 'Khách hàng';
  const userText = String(note || '').slice(0, 2000);
  return [
    `Bạn là đội ngũ tư vấn của CRABOR (nền tảng thương mại điện tử trung gian gồm đồ ăn, giặt là, dọn nhà và giao hàng).`,
    `Một người dùng vừa gửi biểu mẫu tư vấn từ landing page với vai trò: ${roleLabel}${name ? `, họ tên: ${name}` : ''}.`,
    '',
    '[NỘI DUNG NGƯỜI DÙNG GỬI]',
    userText,
    '',
    '[DỮ LIỆU CHÍNH THỐNG — chỉ dùng các số liệu/diễn đạt dưới đây, không bịa thêm]',
    ...facts,
    '',
    '[YÊU CẦU TRẢ LỜI]',
    '- Trả lời TRỰC TIẾP đúng câu hỏi/ghi chú của người gửi, bằng tiếng Việt thân thiện, xưng hô "bạn", độ dài khoảng 120-260 từ.',
    '- Hiểu ngữ cảnh: nếu họ hỏi tải app mà app chưa phát hành thì nói rõ lý do và mốc thời gian như dữ liệu trên, tuyệt đối không gửi link kho ứng dụng bịa.',
    '- Nếu họ hỏi chi phí/điều kiện đăng ký: nêu đúng mức phí, giấy tờ cần có và dẫn link đăng ký ở dữ liệu trên.',
    '- Chỉ trả về nội dung thư thuần văn bản (các đoạn văn, gạch đầu dòng bằng dấu "-" nếu cần), KHÔNG JSON, KHÔNG markdown đậm/nghiêng, KHÔNG nhắc đến AI/agent/hệ thống nội bộ hay quy trình xử lý.',
    '- Kết thư bằng lời cảm ơn và dòng liên hệ hỗ trợ@crabor.asia nếu còn thắc mắc. Ký tên "Đội ngũ CRABOR".',
  ].join('\n');
}

module.exports = { buildPrompt, parseDecision, extractText, askAgent, createAgentDecider, buildConsultationPrompt, nextDailyResetAfter, BASE_CLAUSES };
