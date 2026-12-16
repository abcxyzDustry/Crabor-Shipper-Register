'use strict';
/**
 * TEST luồng nghiệp vụ đầy đủ (không cần MongoDB).
 * Chạy: node --test agent-support/tests/
 */

const test = require('node:test');
const assert = require('node:assert');

const baseConfig = require('../config');
const { createService } = require('../service');
const { createFakeRepos } = require('./fakes');

const T0 = new Date('2026-12-16T10:00:00+07:00');

function makeWorld({ paymentMethod = 'wallet', paymentStatus = 'paid', partnerBalance = 500000, deliveredAt = T0, items } = {}) {
  const repos = createFakeRepos({
    orders: [{
      orderId: 'ORD-1', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
      items: items || [
        { name: 'Cơm gà xối mỡ', qty: 2, price: 45000 },
        { name: 'Trà đào cam sả', qty: 1, price: 25000 },
      ],
      total: 115000, shipFee: 15000, finalTotal: 130000,
      paymentMethod, paymentStatus,
      createdAt: deliveredAt, deliveredAt,
    }],
    partners: [{ _id: 'p1', bizName: 'Quán Cơm Cô Ba', commission: 20 }],
    shippers: [{ _id: 's1', fullName: 'Trần Văn Ship' }],
    customers: [{ _id: 'u1', fullName: 'Khách A' }],
    wallets: { 'partner:p1': partnerBalance, 'shipper:s1': partnerBalance, 'user:u1': 0 },
  });
  const clock = { now: T0 };
  const service = createService({
    repos,
    config: baseConfig,
    clock: () => clock.now,
    logger: { error() {}, warn() {}, log() {} },
  });
  return { repos, service, clock };
}

// ── 1. Tự áp dụng khi đủ căn cứ ──────────────────────────────
test('thiếu món + có ảnh + đơn ví: hoàn ví khách, khấu trừ đối tác, đóng case', async () => {
  const { repos, service } = makeWorld();
  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, mình chụp ảnh hộp đồ rồi',
    orderId: 'ORD-1', customerId: 'u1', evidenceUrls: ['https://x/anh1.jpg'],
  });

  assert.equal(out.status, 'resolved');
  assert.equal(out.refund.status, 'credited');
  assert.equal(repos.db.wallets['user:u1'], 45000);
  assert.equal(repos.db.wallets['partner:p1'], 500000 - 45000);
  assert.equal(out.deduction.status, 'debited');

  const events = repos.db.events.map((e) => e.type);
  for (const t of ['created', 'decided', 'refunded', 'deducted', 'resolved']) {
    assert.ok(events.includes(t), 'thiếu event ' + t);
  }
  // push tới app đối tác và khách
  assert.ok(repos.db.notifications.some((n) => n.ownerType === 'partner' && n.ownerId === 'p1'));
  assert.ok(repos.db.notifications.some((n) => n.ownerType === 'user' && n.ownerId === 'u1'));
  // ticket gương cho admin
  assert.equal(repos.db.tickets.length, 1);
});

// ── 2. Chờ đối tác phản hồi rồi mới áp dụng ─────────────────
test('không có ảnh: chờ đối tác 24h, hết hạn thì tự áp dụng', async () => {
  const { repos, service, clock } = makeWorld();
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });

  assert.equal(row.status, 'awaiting_partner');
  assert.equal(repos.db.wallets['user:u1'], 0);
  const deadline = new Date(row.partnerDeadline).getTime();
  assert.ok(Math.abs(deadline - (T0.getTime() + 24 * 3600e3)) < 1000, 'hạn phản hồi phải là 24h');

  // trước hạn: chưa có gì xảy ra
  clock.now = new Date(T0.getTime() + 3600e3);
  let tick = await service.tick();
  assert.equal(tick.expired.length, 0);

  // sau hạn: áp dụng
  clock.now = new Date(T0.getTime() + 25 * 3600e3);
  tick = await service.tick();
  assert.deepEqual(tick.expired, [row.caseId]);
  const after = repos.db.cases[0];
  assert.equal(after.status, 'resolved');
  assert.equal(repos.db.wallets['user:u1'], 45000);
});

// ── 3. Đối tác gửi bằng chứng: đánh giá lại và quyết định ngay ───
// Hành vi cũ: chuyển admin. Nay: bằng chứng được đưa cho agent/bộ luật
// đánh giá lại (DT-6.4) — ở test offline (engine), có bằng chứng là đủ căn
// cứ áp dụng quyết định thiếu món.
test('đối tác phản hồi kèm ảnh: đánh giá lại bằng chứng, áp dụng quyết định', async () => {
  const { repos, service } = makeWorld();
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  assert.equal(row.status, 'awaiting_partner');

  const after = await service.partnerRespond({
    caseId: row.caseId, text: 'Quán đã đóng đủ 2 phần, có ảnh cân và ảnh giao', evidenceUrls: ['https://x/q1.jpg'],
  });
  assert.equal(after.status, 'resolved');
  assert.equal(repos.db.wallets['user:u1'], 45000);
  assert.ok(repos.db.events.some((e) => e.type === 'partner_responded'));

  // case đã đóng nên tick không xử lý lại
  const tick = await service.tick();
  assert.equal(tick.expired.length, 0);
});

// ── 4. Admin từ chối ────────────────────────────────────────
test('admin từ chối khiếu nại: đóng case, không hoàn tiền', async () => {
  const { repos, service } = makeWorld();
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  const after = await service.adminDecide({ caseId: row.caseId, action: 'reject', note: 'Ảnh giao hàng đủ 2 phần' });

  assert.equal(after.status, 'rejected');
  assert.equal(repos.db.wallets['user:u1'], 0);
  assert.equal(repos.db.refunds.length, 0);
});

test('admin duyệt: áp dụng đúng quyết định', async () => {
  const { repos, service } = makeWorld({ paymentMethod: 'momo' });
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  const out = await service.adminDecide({ caseId: row.caseId, action: 'approve', note: 'OK' });

  assert.equal(out.case.status, 'resolved');
  assert.equal(repos.db.refunds.length, 1);
  assert.equal(repos.db.refunds[0].amount, 45000);
  assert.equal(repos.db.refunds[0].status, 'pending_transfer');
});

// ── 5. Chống trùng ─────────────────────────────────────────
test('gửi 2 lần cho cùng một đơn: lần sau bị chặn', async () => {
  const { service } = makeWorld();
  await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  await assert.rejects(
    () => service.createCase({ text: 'Đơn thiếu món nữa', orderId: 'ORD-1', customerId: 'u1' }),
    (e) => e.status === 409,
  );
});

test('khách không phải chủ đơn: bị chặn', async () => {
  const { service } = makeWorld();
  await assert.rejects(
    () => service.createCase({ text: 'Thiếu món', orderId: 'ORD-1', customerId: 'u2' }),
    (e) => e.status === 403,
  );
});

// ── 6. Ví đối tác không đủ: ghi nợ vào bảng kê ─────────────
test('ví đối tác không đủ: ghi khoản khấu trừ chờ bảng kê (DT-7.3)', async () => {
  const { repos, service } = makeWorld({ partnerBalance: 1000 });
  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: 'u1',
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.deduction.status, 'pending_statement');
  assert.equal(repos.db.deductions.length, 1);
  assert.equal(repos.db.deductions[0].amount, 45000);
  assert.equal(repos.db.deductions[0].status, 'pending');
  // khách vẫn được hoàn đủ
  assert.equal(repos.db.wallets['user:u1'], 45000);
});

// ── 7. COD chưa thu tiền ───────────────────────────────────
test('COD chưa thanh toán: không hoàn tiền, vẫn ghi nhận khấu trừ doanh thu', async () => {
  const { repos, service } = makeWorld({ paymentMethod: 'cash', paymentStatus: 'unpaid' });
  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: 'u1',
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.status, 'resolved');
  assert.equal(repos.db.refunds.length, 0);
  assert.equal(repos.db.wallets['user:u1'], 0);
  assert.equal(out.refund.status, 'none');
  assert.ok(repos.db.events.some((e) => e.type === 'deducted'));
});

// ── 8. An toàn thực phẩm: hoàn ngay, hạ mức phạt khi thiếu bằng chứng ──
test('an toàn thực phẩm không có ảnh: vẫn hoàn tiền ngay, mức phạt hạ xuống cảnh cáo', async () => {
  const { repos, service } = makeWorld({ paymentMethod: 'momo' });
  const out = await service.createCase({ text: 'Cơm bị thiu, có mùi chua, không ăn được', orderId: 'ORD-1', customerId: 'u1' });

  assert.equal(out.status, 'resolved');
  assert.equal(repos.db.refunds.length, 1);
  assert.equal(repos.db.refunds[0].amount, 130000);
  // đề xuất tạm ngưng nhưng thiếu bằng chứng -> hạ xuống cảnh cáo
  assert.equal(out.penalty.level, 'warning');
  assert.ok(repos.db.events.some((e) => e.message.includes('thiếu bằng chứng')));
});

// ── 9. Tái phạm: tạm ngưng 24h rồi tự mở lại ───────────────
test('tái phạm 5 lần: tạm ngưng nhận đơn 24h, hết hạn tự mở lại', async () => {
  const { repos, service, clock } = makeWorld();
  // tạo 5 case cũ đã xử lý của cùng đối tác
  for (let i = 0; i < 5; i += 1) {
    repos.db.cases.push({
      caseId: 'OLD-' + i, partnerId: 'p1', status: 'resolved',
      createdAt: new Date(T0.getTime() - (i + 1) * 86400e3), penalty: {}, decision: {},
    });
  }
  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: 'u1',
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.penalty.level, 'suspend_24h');
  assert.ok(repos.db.penalties.some((p) => p.level === 'suspend_24h'));

  clock.now = new Date(T0.getTime() + 25 * 3600e3);
  const tick = await service.tick();
  assert.equal(tick.restored.length, 1);
  assert.ok(repos.db.penalties.some((p) => p.level === 'restored'));
});

// ── 10. Ngoài hạn 3 ngày làm việc ──────────────────────────
test('khiếu nại ngoài hạn: vẫn tiếp nhận nhưng chờ admin duyệt', async () => {
  const { repos, service } = makeWorld({ deliveredAt: new Date('2026-12-01T09:00:00+07:00') });
  const row = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: 'u1',
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(row.status, 'pending_approval');
  assert.equal(repos.db.wallets['user:u1'], 0);
  assert.ok(repos.db.events.some((e) => e.type === 'created'));
});

// ── 11. Quá SLA thì báo admin ──────────────────────────────
test('quá hạn xử lý 7 ngày làm việc: đánh dấu SLA và báo admin', async () => {
  const { repos, service, clock } = makeWorld();
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  assert.equal(row.status, 'awaiting_partner');

  // đẩy hạn phản hồi ra xa để không bị tick xử lý trước
  const target = repos.db.cases.find((c) => c.caseId === row.caseId);
  target.partnerDeadline = new Date(T0.getTime() + 365 * 86400e3);

  clock.now = new Date(T0.getTime() + 30 * 86400e3);
  const tick = await service.tick();
  assert.deepEqual(tick.overdue, [row.caseId]);
  assert.equal(repos.db.cases.find((c) => c.caseId === row.caseId).slaOverdue, true);
});

// ── 12. Không có nội dung ──────────────────────────────────
test('thiếu nội dung khiếu nại: báo lỗi 400', async () => {
  const { service } = makeWorld();
  await assert.rejects(() => service.createCase({ text: '   ', orderId: 'ORD-1', customerId: 'u1' }),
    (e) => e.status === 400);
});

// ── 13. Lỗi thuộc shipper: không trừ tiền quán ─────────────
test('giao muộn do shipper: cảnh báo shipper, không trừ tiền quán', async () => {
  const repos = createFakeRepos({
    orders: [{
      orderId: 'ORD-2', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
      items: [{ name: 'Cơm gà xối mỡ', qty: 1, price: 45000 }],
      total: 45000, shipFee: 15000, finalTotal: 60000,
      paymentMethod: 'wallet', paymentStatus: 'paid',
      createdAt: new Date(T0.getTime() - 2 * 3600e3),
      confirmedAt: new Date(T0.getTime() - 90 * 60000),
      pickedUpAt: new Date(T0.getTime() - 80 * 60000),
      deliveredAt: T0,
    }],
    partners: [{ _id: 'p1', bizName: 'Quán Cơm Cô Ba' }],
    shippers: [{ _id: 's1', fullName: 'Trần Văn Ship' }],
    customers: [{ _id: 'u1' }],
    wallets: { 'partner:p1': 500000, 'shipper:s1': 200000, 'user:u1': 0 },
  });
  const clock = { now: T0 };
  const service = createService({
    repos, config: baseConfig, clock: () => clock.now, logger: { error() {} },
  });

  const row = await service.createCase({ text: 'Giao muộn quá, mình đợi 80 phút', orderId: 'ORD-2', customerId: 'u1' });

  assert.equal(row.issueType, 'food_late');
  // đối tác và shipper có 24h giải trình trước khi cảnh cáo có hiệu lực (Điều 6.4)
  assert.equal(row.status, 'awaiting_partner');
  assert.equal(row.refund.amount, 0);
  // shipper nhận push ngay
  assert.ok(repos.db.notifications.some((n) => n.ownerType === 'shipper' && n.ownerId === 's1'));

  clock.now = new Date(T0.getTime() + 25 * 3600e3);
  await service.tick();

  // không hoàn tiền, không trừ quán, chỉ cảnh báo shipper
  assert.equal(repos.db.wallets['partner:p1'], 500000);
  assert.equal(repos.db.wallets['user:u1'], 0);
  assert.ok(repos.db.penalties.some((p) => p.partyType === 'shipper' && p.ownerId === 's1'));
  assert.equal(repos.db.cases.find((c) => c.caseId === row.caseId).status, 'resolved');
});

// ── 14. Thái độ shipper: không đụng tiền ───────────────────
test('phản ánh thái độ shipper: cảnh cáo shipper, không hoàn tiền', async () => {
  const { repos, service, clock } = makeWorld();
  const row = await service.createCase({
    text: 'Shipper có thái độ rất khó chịu, quát khách', orderId: 'ORD-1', customerId: 'u1',
  });
  assert.equal(row.issueType, 'shipper_attitude');
  assert.equal(row.refund.amount, 0);
  assert.equal(row.status, 'awaiting_partner');

  clock.now = new Date(T0.getTime() + 25 * 3600e3);
  await service.tick();

  assert.equal(repos.db.wallets['user:u1'], 0);
  assert.equal(repos.db.wallets['partner:p1'], 500000);
  assert.ok(repos.db.penalties.some((p) => p.partyType === 'shipper' && p.ownerId === 's1'));
});
