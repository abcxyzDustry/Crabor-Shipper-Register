'use strict';
/**
 * PHÂN LOẠI KHIẾU NẠI (deterministic, không phụ thuộc LLM).
 *
 * Vì sao không dùng LLM làm bước quyết định: mọi quyết định tiền bạc phải
 * truy vết được và lặp lại được. LLM chỉ dùng để soạn câu trả lời cho khách
 * (nếu bật), không dùng để chọn ai chịu trách nhiệm.
 */

const { KEYWORDS, MODULE_KEYWORDS, ISSUES } = require('./policy-book');

// Bỏ dấu tiếng Việt để so khớp được cả khi khách gõ không dấu
function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Cờ leo thang: các trường hợp agent KHÔNG được tự quyết
const ESCALATE_PATTERNS = [
  { re: /(ngộ độc|ngo doc|nhập viện|nhap vien|cấp cứu|cap cuu|nôn|non ra máu|đi bệnh viện|di benh vien)/, reason: 'an_toan_suc_khoe' },
  { re: /(trộm|trom|mất vàng|mat vang|mất tiền|mat tien|trang sức|trang suc)/, reason: 'mat_tai_san' },
  { re: /(đe dọa|de doa|hành hung|hanh hung|đánh|danh nhau|chửi bới nặng|quấy rối|quay roi)/, reason: 'an_ninh' },
  { re: /(công an|toa an|tòa án|luật sư|luat su|khởi kiện|khoi kien|báo chí|bao chi|pháp lý|phap ly)/, reason: 'phap_ly' },
  { re: /(dị ứng|di ung|sốc phản vệ|soc phan ve|khó thở|kho tho)/, reason: 'di_ung' },
  { re: /(bom hàng|bom hang|không nhận hàng|khong nhan hang)/, reason: 'khach_bom_hang' },
];

const EVIDENCE_HINTS = /(ảnh|anh|hình|hinh|video|clip|bằng chứng|bang chung|chụp|chup)/;

function detectModule(text, orderModule) {
  const n = normalize(text);
  const scores = { food: 0, laundry: 0, cleaning: 0 };
  for (const [mod, words] of Object.entries(MODULE_KEYWORDS)) {
    for (const w of words) if (n.includes(normalize(w))) scores[mod] += 1;
  }
  if (orderModule && scores[orderModule] !== undefined) {
    // Đơn hàng là nguồn sự thật: cộng điểm mạnh cho module của đơn
    scores[orderModule] += 3;
  }
  let best = orderModule || 'food';
  let bestScore = -1;
  for (const [mod, s] of Object.entries(scores)) {
    if (s > bestScore) { best = mod; bestScore = s; }
  }
  return best;
}

/**
 * Phân loại một khiếu nại.
 * @param {object} input { text, order, hasEvidence }
 * @returns {{module, issueType, severity, confidence, matches, escalate, escalateReasons, hasEvidence}}
 */
function classify(input) {
  const text = String(input.text || '');
  const n = normalize(text).replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
  const hasEvidence = input.hasEvidence !== undefined
    ? !!input.hasEvidence
    : EVIDENCE_HINTS.test(n) || !!(input.evidenceUrls && input.evidenceUrls.length);

  const module = detectModule(text, input.order && input.order.module);

  // Chấm điểm từng loại khiếu nại thuộc module đã chọn.
  // Khớp theo RANH GIỚI TỪ, và khớp trên bản giữ dấu khi từ khóa có dấu.
  // Lý do: bỏ dấu làm "đồ" và "đổ" cùng thành "do", nếu khớp chuỗi con thì
  // "đồ ăn bị thiu" sẽ bị nhận nhầm là "đổ vỡ".
  // Bỏ cả chữ số khi so khớp để "mất 1 áo" vẫn khớp "mất áo"
  const lower = String(text).toLowerCase().replace(/[.,;:!?()"'\/]/g, ' ')
    .replace(/\d+/g, ' ').replace(/\s+/g, ' ').trim();
  // Từ không dấu dễ nhập nhằng khi bỏ dấu (muốn/muộn, đồ/đổ, hư/hứ...):
  // chỉ khớp khi từ khóa còn dấu, hoặc là cụm nhiều từ.
  const AMBIGUOUS = new Set(['muon', 'do', 'hu', 'o', 'cham', 'tre', 'vo', 'mat', 'to', 'coc', 'ly', 'cai', 'bep', 'mon']);

  const hit = (kw) => {
    const k = String(kw || '').toLowerCase().trim();
    if (!k) return false;
    const hasDiacritics = /[^\x00-\x7F]/.test(k);
    if (!hasDiacritics) {
      const parts = normalize(k).split(' ');
      if (parts.length === 1 && AMBIGUOUS.has(parts[0])) return false;
    }
    const target = hasDiacritics ? lower : n;
    const needle = hasDiacritics ? k : normalize(k);
    if (!needle) return false;
    const esc = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp('(^|[^a-z0-9])' + esc + '([^a-z0-9]|$)').test(target);
  };

  const scored = [];
  for (const [issueType, meta] of Object.entries(ISSUES)) {
    if (meta.module !== module) continue;
    let score = 0;
    const matched = [];
    for (const kw of (KEYWORDS[issueType] || [])) {
      if (!hit(kw)) continue;
      // từ khóa càng dài càng đặc hiệu
      score += 1 + Math.min(2, Math.floor(normalize(kw).length / 12));
      matched.push(kw);
    }
    if (score > 0) scored.push({ issueType, score, matched, severity: meta.severity });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const order = { critical: 4, high: 3, medium: 2, low: 1 };
    return (order[b.severity] || 0) - (order[a.severity] || 0);
  });

  const escalateReasons = [];
  for (const p of ESCALATE_PATTERNS) if (p.re.test(n)) escalateReasons.push(p.reason);

  let picked = scored[0];
  if (!picked) {
    // Không khớp từ khóa nào: mặc định theo module, mức thấp, chờ admin
    const fallback = module === 'food' ? 'food_cold'
      : module === 'laundry' ? 'laundry_damaged'
        : 'cleaning_incomplete';
    picked = { issueType: fallback, score: 0, matched: [], severity: 'low' };
    escalateReasons.push('khong_khop_tu_khoa');
  }

  // Tin cậy: 1 từ khóa = thấp, >=3 điểm = cao
  const confidence = picked.score >= 3 ? 'high' : picked.score >= 1 ? 'medium' : 'low';

  return {
    module,
    issueType: picked.issueType,
    severity: picked.severity,
    confidence,
    matches: picked.matched,
    hasEvidence,
    escalate: escalateReasons.length > 0,
    escalateReasons,
  };
}

module.exports = { classify, normalize, detectModule, ESCALATE_PATTERNS, EVIDENCE_HINTS };
