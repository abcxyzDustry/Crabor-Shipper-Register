'use strict';
/**
 * ENGINE - bộ máy ra quyết định (hàm thuần, không I/O).
 *
 * Vào: đơn hàng + thông tin đối tác + kết quả phân loại + cấu hình
 * Ra : quyết định có trích dẫn điều khoản, số tiền, bên chịu trách nhiệm,
 *      mức xử lý vi phạm, có được tự áp dụng hay phải chờ.
 *
 * Toàn bộ hàm ở đây không gọi DB, nên test được 100% offline.
 */

const { CLAUSES, ISSUES } = require('./policy-book');

const PENALTY_RANK = { none: 0, reminder: 1, warning: 2, suspend_24h: 3, suspend_review: 4, suspend_until_fine: 5 };
const PENALTY_LABEL = {
  none: 'không xử lý',
  reminder: 'nhắc nhở',
  warning: 'cảnh cáo bằng văn bản',
  suspend_24h: 'tạm ngưng nhận đơn 24 giờ',
  suspend_review: 'tạm ngưng để xác minh',
  suspend_until_fine: 'tạm ngưng nhận đơn đến khi nộp đủ phạt',
};
const SEVERITY_RANK = { low: 1, medium: 2, high: 3, critical: 4 };

const money = (n) => Math.max(0, Math.round(Number(n) || 0));
const clamp = (n, lo, hi) => Math.min(Math.max(n, lo), hi);

// ── Giá trị đơn ─────────────────────────────────────────────
function orderValues(order) {
  const o = order || {};
  const items = Array.isArray(o.items) ? o.items : [];
  const goodsValue = money(items.reduce((s, it) => s + (Number(it.price) || 0) * (Number(it.qty) || 0), 0));
  const total = money(o.finalTotal != null ? o.finalTotal : (Number(o.total) || 0) + (Number(o.shipFee) || 0) + (Number(o.serviceFee) || 0) - (Number(o.discount) || 0));
  const serviceValue = goodsValue > 0 ? goodsValue : money(total - (Number(o.shipFee) || 0));
  const paid = String(o.paymentStatus || '') === 'paid';
  return { goodsValue, total, serviceValue, paid, paymentMethod: String(o.paymentMethod || 'cash') };
}

// ── Ngày làm việc (mặc định bỏ Thứ Bảy và Chủ nhật) ─────────
const DEFAULT_WEEKEND = [0, 6];
const isWeekend = (d, weekendDays) => (weekendDays || DEFAULT_WEEKEND).includes(d.getDay());

function addWorkingDays(date, days, weekendDays = DEFAULT_WEEKEND) {
  const d = new Date(date);
  let left = Math.max(0, Math.round(days));
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    if (!isWeekend(d, weekendDays)) left -= 1;
  }
  return d;
}

function countWorkingDays(from, to, weekendDays = DEFAULT_WEEKEND) {
  const a = new Date(from); const b = new Date(to);
  if (!(b > a)) return 0;
  let n = 0; const cur = new Date(a);
  while (cur < b) {
    cur.setDate(cur.getDate() + 1);
    if (!isWeekend(cur, weekendDays)) n += 1;
  }
  return n;
}

// ── Tìm món khách nói bị thiếu/sai trong đơn ────────────────
const GENERIC_WORDS = new Set(['phan', 'combo', 'mon', 'hop', 'suat', 'ly', 'coc', 'cai', 'chiec', 'bat', 'to', 'them', 'va', 'cua', 'cho']);

function matchItems(text, items) {
  const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const t = ' ' + norm(text).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const hit = [];
  for (const it of (items || [])) {
    const name = norm(it.name).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!name) continue;
    const tokens = name.split(' ').filter((w) => w.length >= 2 && !GENERIC_WORDS.has(w));
    if (!tokens.length) continue;
    // khớp khi >=50% số từ đặc trưng của tên món xuất hiện trong nội dung
    const found = tokens.filter((w) => t.includes(' ' + w + ' ') || t.includes(' ' + w));
    if (found.length && found.length >= Math.ceil(tokens.length / 2)) hit.push(it);
  }
  return hit;
}

// Số lượng khách nói bị thiếu/sai: "thiếu 1 phần", "mất 2 cái"
function missingQtyFromText(text, fallbackQty = 1) {
  const t = String(text || '').toLowerCase();
  const m = t.match(/(\d+)\s*(phần|phan|hộp|hop|suất|suat|ly|cốc|coc|cái|cai|chiếc|chiec|bát|bat|tô|to|món|mon)\b/);
  const n = m ? Number(m[1]) : 1;
  if (!Number.isFinite(n) || n < 1) return fallbackQty;
  return Math.min(Math.max(1, n), Math.max(1, Number(fallbackQty) || 1));
}

// ── Quyết định ──────────────────────────────────────────────
/**
 * @param {object} p
 * @param {object} p.order           đơn hàng (food: Order, laundry: LaundryOrder, cleaning: CleaningOrder)
 * @param {object} p.party           đối tác (hoặc người làm) liên quan
 * @param {object} p.classification  kết quả classify()
 * @param {object} p.complaint       { text, hasEvidence, evidenceUrls, claimedItemValue }
 * @param {object} p.config          agent-support/config
 * @param {number} p.repeatCount     số case đã xử lý của bên chịu trách nhiệm trong 30 ngày
 * @param {Date}   p.now
 */
function decide({ order, party, classification, complaint, config, repeatCount = 0, now = new Date() }) {
  const rule = ISSUES[classification.issueType];
  if (!rule) throw new Error('Không có quy định cho loại khiếu nại: ' + classification.issueType);

  const v = orderValues(order);
  const module = rule.module;
  const flags = [];
  const escalateReasons = [...(classification.escalateReasons || [])];

  // 1. Trong hạn 3 ngày làm việc? (DT-6.3, PL-VII-1)
  const anchor = order && (order.deliveredAt || order.completedAt || order.createdAt);
  const workingDaysOld = anchor ? countWorkingDays(anchor, now, config.weekendDays) : 0;
  const withinWindow = !anchor || workingDaysOld <= config.complaintWindowWorkingDays;
  if (!withinWindow) flags.push('ngoai_han_3_ngay_lam_viec');

  // 2. Bên chịu trách nhiệm
  let liable = rule.liable;
  // Đồ nguội/muộn: nếu shipper lấy hàng đúng giờ nhưng giao trễ nhiều thì chuyển sang shipper
  if (['food_cold', 'food_late'].includes(classification.issueType)) {
    const late = deliveryDelayMinutes(order, now);
    if (late != null && late > 45) {
      liable = 'shipper';
      flags.push('giao_tre_' + late + '_phut');
    } else if (late != null) {
      flags.push('giao_tre_' + late + '_phut');
    }
  }
  // Giặt là: mất/hỏng trong lúc vận chuyển thì shipper chịu (DT-9.2)
  if (module === 'laundry' && classification.matches) {
    const m = classification.matches.join(' ');
    if (/(tren duong|trên đường|shipper|rơi)/.test(m)) liable = 'shipper';
  }

  // 3. Số tiền
  const baseValue = rule.base === 'order' ? (v.paid ? v.total : v.total)
    : rule.base === 'goods' ? (v.serviceValue || v.goodsValue)
      : 0;

  let refundAmount = 0;
  if (rule.refundPercent > 0 && rule.base !== 'compensation') {
    refundAmount = money(baseValue * rule.refundPercent / 100);
  }

  // Thiếu món / sai món: tính đúng phần món bị ảnh hưởng nếu nhận diện được
  if (['food_missing_item', 'food_wrong_item'].includes(classification.issueType)) {
    const hit = matchItems(complaint.text, order && order.items);
    if (hit.length) {
      refundAmount = money(hit.reduce((sum, it) => {
        const qty = missingQtyFromText(complaint.text, it.qty);
        return sum + (Number(it.price) || 0) * qty;
      }, 0));
      flags.push('tinh_theo_mon:' + hit.map((i) => i.name).join('|'));
    }
  }

  // Bồi thường (giặt là / tài sản): theo giá trị thực tế hợp lý, có trần
  if (rule.base === 'compensation') {
    const claimed = money(complaint.claimedItemValue) || money(config.defaultItemValue);
    const capByService = module === 'laundry'
      ? money((v.serviceValue || 0) * config.laundryCompensationMultiple)
      : config.absoluteMaxRefund;
    const cap = Math.min(config.absoluteMaxRefund, capByService || config.absoluteMaxRefund);
    refundAmount = Math.min(claimed, cap);
    flags.push(`boi_thuong_theo_gia_tri:${refundAmount}`);
  }

  // Chưa thu tiền (COD chưa giao/thanh toán) thì không có khoản hoàn nào,
  // trừ bồi thường thiệt hại tài sản (không phụ thuộc việc đã trả tiền hay chưa).
  if (!v.paid && rule.base !== 'compensation') {
    refundAmount = 0;
    flags.push('chua_thanh_toan_khong_co_khoan_hoan');
  }
  // Trần: không vượt quá số tiền khách đã trả (trừ bồi thường tài sản, vì giá trị
  // đồ có thể cao hơn giá trị đơn dịch vụ) và trần tuyệt đối
  if (v.paid && v.total > 0 && rule.base !== 'compensation') refundAmount = Math.min(refundAmount, v.total);
  refundAmount = Math.min(refundAmount, config.absoluteMaxRefund);

  // 4. Đường hoàn tiền (DT-6.1, PL-VIII-3)
  let refundRoute = 'none';
  if (refundAmount > 0) {
    if (!v.paid) refundRoute = 'none';                       // COD chưa thu tiền: không có khoản hoàn
    else if (v.paymentMethod === 'wallet') refundRoute = 'wallet';
    else if (v.paymentMethod === 'bnpl') refundRoute = 'bnpl';
    else refundRoute = 'original_method';                    // MoMo/PayOS/SePay/chuyển khoản: hoàn về nguồn
    if (refundRoute === 'none' && !v.paid) flags.push('cod_chua_thu_tien_khong_hoan');
  }

  // 5. Khấu trừ bên chịu trách nhiệm (DT-6.2, DT-7.2, DT-7.3)
  let deduction = 0;
  if (liable === 'partner' || liable === 'shipper') {
    deduction = refundAmount > 0
      ? refundAmount
      : money((v.serviceValue || 0) * (rule.refundPercent > 0 ? rule.refundPercent : 0) / 100);
  }

  // 6. Mức xử lý vi phạm + ladder tái phạm (PL-IX-2, DT-11.1)
  let penalty = rule.penalty || 'none';
  if (liable === 'partner' || liable === 'shipper') {
    if (repeatCount >= config.repeatSuspendAt) penalty = maxPenalty(penalty, 'suspend_24h');
    else if (repeatCount >= config.repeatWarningAt) penalty = maxPenalty(penalty, 'warning');
  }
  if (repeatCount >= config.repeatSuspendAt) flags.push('tai_pham_' + repeatCount + '_lan_30_ngay');

  // 7. Có phải chờ đối tác phản hồi? (DT-6.4)
  // Chỉ chờ khi thực sự thiếu dữ kiện: thiếu bằng chứng, thiếu giá trị đồ,
  // hoặc quy định buộc phải đối chiếu trước khi quyết định.
  const evidenceMissing = !!rule.needEvidence && !complaint.hasEvidence;
  const itemValueMissing = !!rule.needItemValue && !money(complaint.claimedItemValue);
  const needPartnerResponse = rule.autoApply === false || evidenceMissing || itemValueMissing;
  const partnerWindowHours = needPartnerResponse ? config.partnerResponseHours : 0;

  // 8. Được tự áp dụng hay phải chờ người duyệt
  let autoApply = rule.autoApply !== false;
  const autoMax = config.autoRefundMax[module] != null ? config.autoRefundMax[module] : config.autoRefundMax.food;
  if (refundAmount > autoMax) { autoApply = false; flags.push('vuot_nguong_tu_quyet_' + autoMax); }
  if (classification.confidence === 'low') { autoApply = false; flags.push('do_tin_cay_thap'); }
  if (!withinWindow) { autoApply = false; flags.push('cho_duyet_vi_ngoai_han'); }
  if (liable === 'undetermined') { autoApply = false; flags.push('chua_xac_dinh_ben_loi'); }
  if (evidenceMissing) { autoApply = false; flags.push('thieu_bang_chung'); }
  if (rule.escalateAlways) { autoApply = false; }

  // 9. Leo thang lên người thật
  if (rule.escalateAlways) escalateReasons.push('loai_viec_nghiem_trong');
  if (SEVERITY_RANK[rule.severity] >= 4 && (liable === 'shipper' || liable === 'partner') && penalty === 'suspend_review') {
    escalateReasons.push('de_xuat_tam_ngung');
  }
  if (repeatCount >= config.repeatSuspendAt) escalateReasons.push('tai_pham_nhieu_lan');
  const escalate = escalateReasons.length > 0 && !autoApply ? true : escalateReasons.some((r) => r !== 'khong_khop_tu_khoa');

  // 10. Câu trả lời
  const fill = (tpl) => String(tpl || '')
    .replace(/\{orderId\}/g, String((order && order.orderId) || ''))
    .replace(/\{amount\}/g, refundAmount.toLocaleString('vi-VN') + 'đ')
    .replace(/\{partnerName\}/g, String((party && (party.bizName || party.fullName || party.name)) || 'đối tác'))
    .replace(/\{penalty\}/g, PENALTY_LABEL[penalty] || penalty);

  const citations = (rule.citations || []).map((id) => ({ id, ...(CLAUSES[id] || {}) })).filter((c) => c.text);

  const confirmBy = new Date(now.getTime() + 24 * 3600e3);                        // xác nhận trong 24h
  const resolveBy = addWorkingDays(now, config.slaWorkingDays, config.weekendDays); // 3-7 ngày làm việc

  return {
    module,
    issueType: classification.issueType,
    severity: rule.severity,
    confidence: classification.confidence,
    liableParty: liable,
    withinWindow,
    workingDaysOld,
    refund: { amount: refundAmount, percent: rule.refundPercent, route: refundRoute, paid: v.paid, paymentMethod: v.paymentMethod },
    deduction: { from: liable === 'partner' || liable === 'shipper' ? liable : null, amount: deduction },
    penalty: { level: penalty, label: PENALTY_LABEL[penalty] || penalty, repeatCount, fineAmount: 0 },
    // Bộ luật nội bộ không xem được ảnh nên không tự kết luận gian dối/phạt (DT-12.1, PL-IX-3)
    customerPenalty: { action: 'none', days: 0 },
    needPartnerResponse,
    partnerWindowHours,
    autoApply,
    escalate,
    escalateReasons: [...new Set(escalateReasons)],
    flags,
    citations,
    customerMessage: fill(rule.customer),
    partnerMessage: fill(rule.partner),
    confirmBy,
    resolveBy,
    orderValues: v,
    rule,
  };
}

function maxPenalty(a, b) {
  return (PENALTY_RANK[b] || 0) > (PENALTY_RANK[a] || 0) ? b : a;
}

// Chênh lệch giữa lúc shipper lấy hàng và lúc giao (phút)
function deliveryDelayMinutes(order, now) {
  if (!order) return null;
  const picked = order.pickedUpAt || order.atPartnerAt || order.confirmedAt;
  const done = order.deliveredAt || now;
  if (!picked) return null;
  const mins = (new Date(done).getTime() - new Date(picked).getTime()) / 60000;
  return Number.isFinite(mins) ? Math.round(mins) : null;
}

module.exports = { decide, orderValues, matchItems, missingQtyFromText, addWorkingDays, countWorkingDays, deliveryDelayMinutes, PENALTY_LABEL, PENALTY_RANK };
