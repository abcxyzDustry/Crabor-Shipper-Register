'use strict';
/**
 * CHỐT AN TOÀN cho quyết định của agent.
 *
 * Agent (Claude) tự luận ra quyết định, nhưng backend không tin tuyệt đối:
 * mọi con số và mức xử lý đều bị kẹp lại theo đúng luật nội bộ và trần tiền.
 * Nhờ vậy agent có thể linh hoạt theo tình huống mà không thể vượt quyền.
 */

const { CLAUSES, ISSUES, ISSUE_LABELS } = require('./policy-book');

const LIABLE = ['partner', 'shipper', 'customer', 'none'];
const ROUTES = ['wallet', 'original_method', 'none'];
const PENALTIES = ['none', 'reminder', 'warning', 'suspend_24h', 'suspend_review', 'fine_fraud'];
const PENALTY_LABEL = {
  none: 'không xử lý', reminder: 'nhắc nhở', warning: 'cảnh cáo bằng văn bản',
  suspend_24h: 'tạm ngưng nhận đơn 24 giờ', suspend_review: 'tạm ngưng để xác minh',
  fine_fraud: 'phạt vi phạm do gian dối bằng chứng',
};

const int = (v) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : 0;
};

function citeFrom(ids, fallbackIds) {
  const list = (Array.isArray(ids) ? ids : []).map((x) => String(x).trim()).filter((id) => CLAUSES[id]);
  const use = list.length ? list : (fallbackIds || []);
  return [...new Set(use)].map((id) => ({ id, doc: CLAUSES[id].doc, ref: CLAUSES[id].ref, text: CLAUSES[id].text }));
}

/**
 * @param {object} raw       quyết định thô của agent
 * @param {object} ctx       { fallback, module, config, hasEvidence, withinWindow, workingDaysOld, order }
 * @returns {object}         quyết định cuối cùng, cùng hình dạng với engine.decide()
 */
function validateDecision(raw, ctx) {
  const { fallback, module, config, hasEvidence, withinWindow, workingDaysOld = 0 } = ctx;
  const notes = [];
  const d = { ...fallback };

  // 1. Loại khiếu nại: phải tồn tại và đúng dịch vụ
  const issueType = raw && ISSUES[raw.issueType] ? raw.issueType : null;
  if (issueType && ISSUES[issueType].module === (module || ISSUES[issueType].module)) {
    d.issueType = issueType;
    d.rule = ISSUES[issueType];
    d.severity = ISSUES[issueType].severity;
  } else {
    notes.push('loai_khieu_nai_khong_hop_le');
    d.issueType = fallback.issueType;
    d.rule = ISSUES[fallback.issueType];
    d.severity = fallback.severity;
  }
  const rule = d.rule;

  // 2. Bên chịu trách nhiệm
  const liable = raw && LIABLE.includes(raw.liableParty) ? raw.liableParty : fallback.liableParty;
  d.liableParty = liable;

  // 3. Tiền: kẹp theo trần tuyệt đối và giá trị đơn
  const absMax = Number(config.absoluteMaxRefund) || 0;
  const orderCap = Math.max(0, int(ctx.orderCap != null ? ctx.orderCap : fallback.orderValues && fallback.orderValues.total));
  const hardCap = Math.min(absMax || Infinity, orderCap || Infinity);
  const rawRefund = raw && raw.refund ? int(raw.refund.amount) : fallback.refund.amount;
  let refundAmount = Math.max(0, rawRefund);
  if (Number.isFinite(hardCap) && refundAmount > hardCap) {
    refundAmount = hardCap;
    notes.push('hoan_bi_kep_theo_tran');
  }
  // Không ai chịu trách nhiệm thì không hoàn tự động
  if (liable === 'none' || liable === 'customer') {
    if (refundAmount > 0) notes.push('khong_co_ben_chiu_trach_nhiem');
    refundAmount = 0;
  }

  const rawRoute = raw && raw.refund && ROUTES.includes(raw.refund.route) ? raw.refund.route : null;
  // Route hoàn do bộ luật nội bộ chốt theo phương thức thanh toán của đơn
  // (ví -> wallet, BNPL -> bnpl, còn lại -> original_method) — agent chọn
  // route sai như "original_method" cho đơn ví sẽ làm tiền không về ví khách.
  let route = fallback.refund.route;
  if (refundAmount === 0) route = 'none';
  else if (route === 'none') route = (rawRoute && rawRoute !== 'none') ? rawRoute : 'original_method';

  d.refund = {
    ...fallback.refund,
    amount: refundAmount,
    percent: fallback.refund.percent,
    route,
    byAgent: !!(raw && raw.refund),
  };

  // 4. Khấu trừ: không vượt khoản hoàn khi có hoàn, và không vượt trần
  const rawDed = raw && raw.deduction ? int(raw.deduction.amount) : fallback.deduction.amount;
  let dedAmount = Math.max(0, rawDed);
  if (refundAmount > 0 && dedAmount > refundAmount) dedAmount = refundAmount;
  if (Number.isFinite(hardCap) && dedAmount > hardCap) dedAmount = hardCap;
  if (!['partner', 'shipper'].includes(liable)) dedAmount = 0;
  const dedFrom = dedAmount > 0 ? (raw && raw.deduction && ['partner', 'shipper'].includes(raw.deduction.from) ? raw.deduction.from : (liable === 'partner' || liable === 'shipper' ? liable : null)) : null;
  d.deduction = { from: dedFrom, amount: dedAmount };

  // 5. Mức xử lý vi phạm
  const rawPenalty = raw && raw.penalty && PENALTIES.includes(raw.penalty.level) ? raw.penalty.level : fallback.penalty.level;
  let level = rawPenalty;
  // Không có bên chịu trách nhiệm cụ thể thì không xử lý vi phạm
  if (!['partner', 'shipper'].includes(liable)) level = 'none';
  // Tạm ngưng chỉ khi có bằng chứng hoặc tái phạm đủ ngưỡng (PL-IX-2)
  const repeat = Number(fallback.penalty && fallback.penalty.repeatCount || 0);
  if (level === 'suspend_24h' && !hasEvidence && repeat < (config.repeatSuspendAt || 5)) {
    level = 'warning';
    notes.push('tam_ngung_bi_ha_do_thieu_bang_chung');
  }
  // Phạt gian dối khi giải quyết khiếu nại (Điều 6.5/7.4, Phần IX): backend tự
  // tính = % giá trị đơn bị khiếu nại (gồm tiền hàng + phí giao) theo cấu hình
  // — không tin con số agent đề xuất.
  let fineAmount = 0;
  if (level === 'fine_fraud') {
    const pct = Math.min(100, Math.max(0, Number(config.fraudFinePct) || 8));
    const computed = orderCap > 0 ? Math.round(orderCap * pct / 100) : 0;
    if (!hasEvidence || computed <= 0) {
      level = 'warning';
      notes.push(!hasEvidence ? 'phat_bi_ha_do_thieu_bang_chung' : 'phat_bi_ha_do_thieu_gia_tri_don');
    } else {
      fineAmount = absMax > 0 ? Math.min(computed, absMax) : computed;
    }
  }
  d.penalty = { ...fallback.penalty, level, label: PENALTY_LABEL[level] || level, fineAmount };

  // 5b. Xử lý khách khiếu nại gian dối (PL-IX-4): bằng chứng chứng minh ngược
  // lại khiếu nại (đủ món, khớp thời gian) -> bác khiếu nại (liable customer
  // đã ép hoàn tiền về 0 ở mục 3) và backend khóa COD + khiếu nại tự động.
  const rawCustPenalty = raw && raw.customerPenalty && typeof raw.customerPenalty === 'object'
    ? raw.customerPenalty : null;
  if (rawCustPenalty && rawCustPenalty.action === 'block_cod') {
    if (liable === 'customer' && hasEvidence) {
      const maxDays = 90;
      const wantDays = Math.round(Number(rawCustPenalty.days) || Number(config.fraudBlockDays) || 30);
      d.customerPenalty = {
        action: 'block_cod',
        days: Math.min(maxDays, Math.max(1, wantDays)),
      };
    } else {
      notes.push(liable !== 'customer' ? 'khoa_cod_khong_dung_ben_chiu_trach_nhiem' : 'khoa_cod_bi_bo_do_thieu_bang_chung');
      d.customerPenalty = { action: 'none', days: 0 };
    }
  } else {
    d.customerPenalty = { action: 'none', days: 0 };
  }

  // 6. Trích dẫn: chỉ nhận mã có thật, thiếu thì lấy theo bộ luật nội bộ
  d.citations = citeFrom(raw && raw.citations, rule.citations);
  if (raw && Array.isArray(raw.citations) && raw.citations.length && d.citations.length !== raw.citations.filter((x) => CLAUSES[x]).length) {
    notes.push('co_trich_dan_khong_ton_tai');
  }

  // 7. Quyền tự thi hành: agent muốn nhưng vẫn phải qua cổng an toàn
  const autoMax = Number(config.autoRefundMax && config.autoRefundMax[rule.module]) || 0;
  const agentWantsAuto = !!(raw && raw.autoApply);
  const ruleEscalatesAlways = rule.penalty === 'suspend_review' && !hasEvidence && repeat < (config.repeatSuspendAt || 5);
  // Phạt gian dối (Điều 6.5/7.4) và khóa COD khách gian dối (PL-IX-4) chỉ tự
  // thi hành ở giai đoạn đã có giải trình của đối tác/shipper kèm bằng chứng
  // — không phạt ngay ở lần tiếp nhận đầu tiên.
  const heavyPenalty = level === 'fine_fraud'
    || (d.customerPenalty && d.customerPenalty.action === 'block_cod');
  const heavyAllowed = !heavyPenalty || ctx.afterPartnerResponse === true;
  let autoApply = agentWantsAuto && fallback.autoApply !== undefined
    && refundAmount <= autoMax
    && withinWindow !== false
    && (!rule.needEvidence || !!hasEvidence)
    && !ruleEscalatesAlways
    && heavyAllowed
    && level !== 'suspend_review';
  if (agentWantsAuto && !autoApply) notes.push('khong_du_dieu_kien_tu_dong');

  d.autoApply = autoApply;
  d.escalate = !autoApply && (level === 'suspend_review' || liable === 'none' || withinWindow === false);
  d.escalateReasons = [...new Set([...(fallback.escalateReasons || []), ...notes])];
  d.needPartnerResponse = !autoApply && liable !== 'none' && !d.escalate;
  d.partnerWindowHours = fallback.partnerWindowHours || (config.partnerResponseHours || 24);
  d.withinWindow = withinWindow !== false;
  d.workingDaysOld = workingDaysOld;
  d.flags = [...new Set([...(fallback.flags || []), 'agent_decision', ...notes])];

  // 8. Lời nhắn: ưu tiên agent viết, nhưng phải đúng giọng và không lộ số nội bộ
  const msg = raw && typeof raw.customerMessage === 'string' ? raw.customerMessage.trim() : '';
  d.customerMessage = msg ? sanitizeMessage(msg) : fallback.customerMessage;
  d.partnerMessage = fallback.partnerMessage;

  d.by = 'agent';
  d.reasoning = raw && typeof raw.reasoning === 'string' ? raw.reasoning.slice(0, 800) : '';
  d.guardNotes = notes;
  d.issueLabel = ISSUE_LABELS[d.issueType] || d.issueType;
  return d;
}

/** Chặn lộ thông tin nội bộ và cắt độ dài câu trả lời cho khách. */
function sanitizeMessage(text) {
  let s = String(text).replace(/\s+/g, ' ').trim();
  s = s.replace(/(chiết khấu|hoa hồng)\s*(nội bộ)?\s*[:=]?\s*\d+[.,]?\d*\s*%?/gi, '');
  s = s.replace(/140[.,]?000\s*(đ|vnđ|vnd)?/gi, 'mức thu nhập của đối tác');
  return s.slice(0, 800);
}

module.exports = { validateDecision, sanitizeMessage, PENALTY_LABEL, LIABLE, ROUTES, PENALTIES };
