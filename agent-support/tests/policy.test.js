'use strict';
/**
 * TEST bộ luật + bộ máy quyết định (không cần DB).
 * Chạy: node --test agent-support/tests/
 */

const test = require('node:test');
const assert = require('node:assert');

const config = require('../config');
const { classify, normalize } = require('../classify');
const { decide, matchItems, addWorkingDays, countWorkingDays } = require('../engine');

const NOW = new Date('2026-12-16T10:00:00+07:00');

function foodOrder(over = {}) {
  return {
    orderId: 'ORD-TEST1', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
    items: [
      { name: 'Cơm gà xối mỡ', qty: 2, price: 45000 },
      { name: 'Trà đào cam sả', qty: 1, price: 25000 },
    ],
    total: 115000, shipFee: 15000, serviceFee: 0, discount: 0, finalTotal: 130000,
    paymentMethod: 'momo', paymentStatus: 'paid',
    createdAt: new Date('2026-12-16T09:00:00+07:00'),
    deliveredAt: new Date('2026-12-16T09:40:00+07:00'),
    ...over,
  };
}

const partner = { _id: 'p1', bizName: 'Quán Cơm Cô Ba', commission: 20 };

function decideFor({ text, order = foodOrder(), hasEvidence = true, claimedItemValue, repeatCount = 0, evidenceUrls = [] }) {
  const cls = classify({ text, order, hasEvidence, evidenceUrls });
  return {
    cls,
    decision: decide({
      order, party: partner, classification: cls,
      complaint: { text, hasEvidence, evidenceUrls, claimedItemValue },
      config, repeatCount, now: NOW,
    }),
  };
}

// ── PHÂN LOẠI ────────────────────────────────────────────────
test('phân loại: đồ ăn thiu vào nhóm an toàn thực phẩm', () => {
  const { cls } = decideFor({ text: 'Đồ ăn bị thiu, có mùi chua, không dám ăn' });
  assert.equal(cls.module, 'food');
  assert.equal(cls.issueType, 'food_safety');
  assert.equal(cls.severity, 'critical');
});

test('phân loại: thiếu món', () => {
  const { cls } = decideFor({ text: 'Đơn của mình thiếu 1 phần cơm gà, chỉ có 1 hộp' });
  assert.equal(cls.issueType, 'food_missing_item');
});

test('phân loại: giao muộn', () => {
  const { cls } = decideFor({ text: 'Đặt lúc 9h mà 10h mới giao, quá muộn' });
  assert.equal(cls.issueType, 'food_late');
});

test('phân loại: đồ nguội', () => {
  const { cls } = decideFor({ text: 'Đồ ăn giao đến nguội lạnh, không còn nóng' });
  assert.equal(cls.issueType, 'food_cold');
});

test('phân loại: giặt là mất đồ', () => {
  const order = { orderId: 'LAU-1', module: 'laundry', customerId: 'u1', partnerId: 'g1', finalTotal: 150000, shipFee: 30000, paymentMethod: 'cash', paymentStatus: 'paid', createdAt: NOW };
  const cls = classify({ text: 'Tiệm làm mất 1 áo sơ mi trắng của mình', order, hasEvidence: true });
  assert.equal(cls.module, 'laundry');
  assert.equal(cls.issueType, 'laundry_lost_at_shop');
});

test('phân loại: dọn nhà không đến', () => {
  const order = { orderId: 'CLN-1', module: 'cleaning', customerId: 'u1', shipperId: 's9', price: 200000, finalTotal: 200000, paymentMethod: 'momo', paymentStatus: 'paid', createdAt: NOW };
  const cls = classify({ text: 'Người làm không đến dọn như đã hẹn', order, hasEvidence: false });
  assert.equal(cls.module, 'cleaning');
  assert.equal(cls.issueType, 'cleaning_noshow');
});

test('phân loại: ngộ độc thì bật cờ leo thang', () => {
  const { cls } = decideFor({ text: 'Con mình ăn xong bị ngộ độc phải nhập viện' });
  assert.equal(cls.issueType, 'food_safety');
  assert.ok(cls.escalate);
  assert.ok(cls.escalateReasons.includes('an_toan_suc_khoe'));
});

test('phân loại: chữ không dấu vẫn nhận đúng', () => {
  const { cls } = decideFor({ text: 'do an bi thiu, khong an duoc' });
  assert.equal(cls.issueType, 'food_safety');
  assert.equal(normalize('Đồ Ăn Bị Thiu'), 'do an bi thiu');
});

// ── QUYẾT ĐỊNH ───────────────────────────────────────────────
test('thiếu món + có ảnh: tự áp dụng, hoàn đúng giá món thiếu', () => {
  const { decision } = decideFor({ text: 'Thiếu 1 phần cơm gà, mình có chụp ảnh hộp đồ' });
  assert.equal(decision.liableParty, 'partner');
  assert.equal(decision.refund.amount, 45000);
  assert.equal(decision.refund.route, 'original_method');   // momo: hoàn về nguồn
  assert.equal(decision.deduction.amount, 45000);
  assert.equal(decision.autoApply, true);
  assert.ok(decision.citations.some((c) => c.id === 'DT-3.3'));
});

test('thiếu món không có ảnh: chờ đối tác 24h, chưa tự áp dụng', () => {
  const { decision } = decideFor({ text: 'Thiếu 1 phần cơm gà', hasEvidence: false });
  assert.equal(decision.autoApply, false);
  assert.equal(decision.needPartnerResponse, true);
  assert.equal(decision.partnerWindowHours, config.partnerResponseHours);
  assert.ok(decision.flags.includes('thieu_bang_chung'));
});

test('đơn ví CRABOR: hoàn vào ví', () => {
  const { decision } = decideFor({ text: 'Thiếu 1 phần cơm gà', order: foodOrder({ paymentMethod: 'wallet' }) });
  assert.equal(decision.refund.route, 'wallet');
});

test('đơn COD chưa thu tiền: không có khoản hoàn, nhưng vẫn khấu trừ đối tác', () => {
  const { decision } = decideFor({ text: 'Thiếu 1 phần cơm gà', order: foodOrder({ paymentMethod: 'cash', paymentStatus: 'unpaid' }) });
  assert.equal(decision.refund.amount, 0);
  assert.ok(decision.flags.includes('chua_thanh_toan_khong_co_khoan_hoan'));
});

test('đơn COD đã thu tiền: phải hoàn về phương thức ban đầu', () => {
  const { decision } = decideFor({ text: 'Thiếu 1 phần cơm gà', order: foodOrder({ paymentMethod: 'cash', paymentStatus: 'paid' }) });
  assert.equal(decision.refund.amount, 45000);
  assert.equal(decision.refund.route, 'original_method');
});

test('an toàn thực phẩm: hoàn 100% và đề xuất tạm ngưng', () => {
  const { decision } = decideFor({ text: 'Cơm bị thiu, có mùi lạ' });
  assert.equal(decision.refund.amount, 130000);
  assert.equal(decision.penalty.level, 'suspend_review');
  assert.ok(decision.citations.some((c) => c.id === 'DT-9.1'));
});

test('giao muộn do shipper: chuyển trách nhiệm sang shipper, không hoàn tiền', () => {
  const order = foodOrder({
    confirmedAt: new Date('2026-12-16T09:00:00+07:00'),
    pickedUpAt: new Date('2026-12-16T09:10:00+07:00'),
    deliveredAt: new Date('2026-12-16T10:30:00+07:00'),
  });
  const { decision } = decideFor({ text: 'Giao muộn quá, đợi 80 phút', order });
  assert.equal(decision.issueType, 'food_late');
  assert.equal(decision.liableParty, 'shipper');
  assert.equal(decision.refund.amount, 0);
  assert.ok(decision.flags.some((f) => f.startsWith('giao_tre_')));
});

test('quá hạn 3 ngày làm việc: không tự áp dụng', () => {
  const order = foodOrder({ deliveredAt: new Date('2026-12-01T09:00:00+07:00'), createdAt: new Date('2026-12-01T08:00:00+07:00') });
  const { decision } = decideFor({ text: 'Thiếu 1 phần cơm gà', order });
  assert.equal(decision.withinWindow, false);
  assert.equal(decision.autoApply, false);
  assert.ok(decision.flags.includes('ngoai_han_3_ngay_lam_viec'));
});

test('vượt ngưỡng tự quyết: chờ admin duyệt', () => {
  const order = foodOrder({
    items: [{ name: 'Combo lẩu hải sản', qty: 2, price: 350000 }],
    total: 700000, finalTotal: 715000,
  });
  const { decision } = decideFor({ text: 'Thiếu 1 phần combo lẩu hải sản, có ảnh', order });
  // 1 phần bị thiếu của combo 2 phần: 350.000, vẫn vượt ngưỡng tự quyết 150.000
  assert.equal(decision.refund.amount, 350000);
  assert.equal(decision.autoApply, false);
  assert.ok(decision.flags.some((f) => f.startsWith('vuot_nguong_tu_quyet')));
});

test('tái phạm 3 lần: nâng lên cảnh cáo; 5 lần: tạm ngưng 24h + leo thang', () => {
  const three = decideFor({ text: 'Thiếu 1 phần cơm gà', repeatCount: 3 }).decision;
  assert.equal(three.penalty.level, 'warning');
  const five = decideFor({ text: 'Thiếu 1 phần cơm gà', repeatCount: 5 }).decision;
  assert.equal(five.penalty.level, 'suspend_24h');
  assert.ok(five.escalateReasons.includes('tai_pham_nhieu_lan'));
});

test('giặt là: mất đồ có giá trị khai báo, trần theo giá dịch vụ', () => {
  const order = {
    orderId: 'LAU-2', module: 'laundry', customerId: 'u1', partnerId: 'g1',
    finalTotal: 150000, shipFee: 30000, paymentMethod: 'momo', paymentStatus: 'paid',
    createdAt: NOW, deliveredAt: NOW,
  };
  const cls = classify({ text: 'Mất 1 áo sơ mi', order, hasEvidence: true });
  const d = decide({
    order, party: { _id: 'g1', bizName: 'Tiệm Giặt A' }, classification: cls,
    complaint: { text: 'Mất 1 áo sơ mi', hasEvidence: true, claimedItemValue: 500000 },
    config, repeatCount: 0, now: NOW,
  });
  // serviceValue = 120.000, trần = 120.000 x 10 = 1.200.000 -> 500.000 hợp lệ
  assert.equal(d.refund.amount, 500000);
  assert.equal(d.autoApply, false);       // vượt ngưỡng tự quyết của giặt là
  assert.equal(d.liableParty, 'partner');
  assert.ok(d.citations.some((c) => c.id === 'DT-9.2'));
});

test('giặt là: mất đồ trong lúc vận chuyển thì shipper chịu', () => {
  const order = {
    orderId: 'LAU-3', module: 'laundry', customerId: 'u1', partnerId: 'g1', shipperId: 's1',
    finalTotal: 150000, shipFee: 30000, paymentMethod: 'momo', paymentStatus: 'paid', createdAt: NOW, deliveredAt: NOW,
  };
  const cls = classify({ text: 'Shipper làm mất đồ trên đường giao', order, hasEvidence: true });
  const d = decide({
    order, party: { _id: 'g1' }, classification: cls,
    complaint: { text: 'Shipper làm mất đồ trên đường', hasEvidence: true, claimedItemValue: 100000 },
    config, repeatCount: 0, now: NOW,
  });
  assert.equal(d.liableParty, 'shipper');
});

test('dọn nhà: mất tài sản luôn leo thang, không tự hoàn tiền', () => {
  const order = {
    orderId: 'CLN-2', module: 'cleaning', customerId: 'u1', shipperId: 's9',
    price: 250000, finalTotal: 250000, paymentMethod: 'momo', paymentStatus: 'paid', createdAt: NOW, completedAt: NOW,
  };
  const cls = classify({ text: 'Người dọn lấy mất tiền trong ví của mình', order, hasEvidence: true });
  const d = decide({
    order, party: { _id: 's9', fullName: 'Nguyễn Văn A' }, classification: cls,
    complaint: { text: 'Người dọn lấy mất tiền trong ví', hasEvidence: true },
    config, repeatCount: 0, now: NOW,
  });
  assert.equal(d.escalate, true);
  assert.equal(d.autoApply, false);
  assert.equal(d.refund.amount, 0);
  assert.equal(d.penalty.level, 'suspend_review');
});

test('không khớp từ khóa: độ tin cậy thấp, chờ admin', () => {
  const { decision } = decideFor({ text: 'Mình muốn hỏi về đơn này chút' });
  assert.equal(decision.confidence, 'low');
  assert.equal(decision.autoApply, false);
});

// ── TIỆN ÍCH ─────────────────────────────────────────────────
test('khớp tên món theo từ khóa', () => {
  const items = [{ name: 'Cơm gà xối mỡ', qty: 1, price: 45000 }, { name: 'Trà đào', qty: 1, price: 25000 }];
  const hit = matchItems('thiếu phần cơm gà', items);
  assert.equal(hit.length, 1);
  assert.equal(hit[0].name, 'Cơm gà xối mỡ');
});

test('ngày làm việc bỏ Thứ Bảy và Chủ nhật', () => {
  // Thứ Sáu 18/12/2026 + 3 ngày làm việc -> Thứ Tư 23/12 (bỏ Chủ nhật 20/12)
  const fri = new Date('2026-12-18T09:00:00+07:00');
  const out = addWorkingDays(fri, 3);
  assert.equal(out.getDay(), 3);
  assert.equal(out.getDate(), 23);
  assert.equal(countWorkingDays(new Date('2026-12-18T09:00:00+07:00'), new Date('2026-12-22T09:00:00+07:00')), 2);
});
