'use strict';
/**
 * TEST BỘ QUYẾT ĐỊNH BẰNG AGENT.
 * Kiểm tra: agent (Claude) quyết định, backend chỉ kẹp lại theo luật;
 * agent lỗi/trả rác thì rơi về bộ luật nội bộ, không làm hỏng hồ sơ.
 */

const test = require('node:test');
const assert = require('node:assert');

const baseConfig = require('../config');
const { createService, HttpError } = require('../service');
const { createFakeRepos } = require('./fakes');
const { buildPrompt, parseDecision, extractText } = require('../agent-bridge');
const { validateDecision, sanitizeMessage } = require('../validate-decision');

const T0 = new Date('2026-12-16T10:00:00+07:00');

function world() {
  const repos = createFakeRepos({
    orders: [{
      orderId: 'ORD-1', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
      items: [{ name: 'Cơm gà xối mỡ', qty: 2, price: 45000 }, { name: 'Trà đào cam sả', qty: 1, price: 25000 }],
      total: 115000, shipFee: 15000, finalTotal: 130000,
      paymentMethod: 'wallet', paymentStatus: 'paid',
      createdAt: T0, deliveredAt: T0,
    }],
    partners: [{ _id: 'p1', bizName: 'Quán Cơm Cô Ba' }],
    shippers: [{ _id: 's1', fullName: 'Trần Văn Ship' }],
    customers: [{ _id: 'u1' }],
    wallets: { 'partner:p1': 500000, 'user:u1': 0 },
  });
  return repos;
}

function agentConfig(extra = {}) {
  return {
    ...baseConfig,
    useAgentDecider: true,
    decider: 'agent',
    agent: {
      apiUrl: 'https://agent.test/api/agents/test', apiKey: 'test-key',
      conversationId: 'default', timeoutMs: 5000, fallbackToEngine: true,
      ...(extra.agent || {}),
    },
  };
}

// fetch giả: trả về đúng JSON agent
const replyWith = (obj) => async () => ({
  ok: true, status: 200,
  text: async () => JSON.stringify({ data: { message: { content: JSON.stringify(obj) } } }),
});
const replyText = (txt) => async () => ({
  ok: true, status: 200, text: async () => JSON.stringify({ data: { message: { content: txt } } }),
});
const replyFail = (msg) => async () => { throw new Error(msg); };

function svc(fetchImpl, extra = {}) {
  const repos = world();
  const config = agentConfig(extra);
  const service = createService({
    repos, config, clock: () => T0, logger: { warn() {}, error() {} }, fetchImpl,
  });
  return { repos, service, config };
}

// ── 1. Dựng hồ sơ gửi agent ────────────────────────────────
test('hồ sơ gửi agent có khiếu nại, điều khoản, trần tiền và mẫu JSON', () => {
  const prompt = buildPrompt({
    order: { orderId: 'ORD-1', items: [{ name: 'Cơm gà', qty: 1, price: 45000 }], paymentMethod: 'wallet' },
    module: 'food',
    text: 'Đơn thiếu 1 phần cơm gà',
    cls: { issueType: 'food_missing_item', confidence: 'high', matches: ['thiếu'], escalateReasons: [] },
    party: { doc: { bizName: 'Quán Cơm Cô Ba' } },
    config: baseConfig,
    repeatCount: 1,
    hasEvidence: true,
    evidenceUrls: ['https://x/a.jpg'],
    orderValues: { goodsValue: 45000, shipFee: 15000, total: 60000 },
    workingDaysOld: 0,
  });
  assert.match(prompt, /Đơn thiếu 1 phần cơm gà/);
  assert.match(prompt, /DT-3\.3/);            // điều khoản của loại khiếu nại
  assert.match(prompt, /PL-VIII-1/);          // điều khoản hoàn tiền
  assert.match(prompt, /Trần hoàn tiền tuyệt đối/);
  assert.match(prompt, /"issueType"/);        // mẫu JSON trả về
  assert.match(prompt, /Quán Cơm Cô Ba/);
});

// ── 2. Bóc JSON từ câu trả lời ─────────────────────────────
test('bóc JSON quyết định từ nhiều kiểu trả lời', () => {
  assert.deepEqual(parseDecision('{"issueType":"food_late"}').issueType, 'food_late');
  assert.deepEqual(parseDecision('Đây là kết quả:\n```json\n{"a":1}\n```\ncảm ơn').a, 1);
  assert.deepEqual(parseDecision('mở đầu {"b":{"c":2}} kết thúc').b.c, 2);
  assert.equal(parseDecision('không có json'), null);
  assert.equal(parseDecision(''), null);
});

test('đọc được text từ nhiều hình dạng phản hồi API', () => {
  assert.equal(extractText({ data: { message: { content: 'x' } } }), 'x');
  assert.equal(extractText({ reply: 'y' }), 'y');
  assert.equal(extractText('z'), 'z');
});

// ── 3. Agent quyết định thay bộ luật ──────────────────────
test('agent quyết định: dùng đúng mức agent chọn, không phải mức mặc định', async () => {
  const { repos, service } = svc(replyWith({
    issueType: 'food_missing_item',
    liableParty: 'partner',
    refund: { amount: 40000, route: 'wallet' },
    deduction: { amount: 40000, from: 'partner' },
    penalty: { level: 'reminder' },
    citations: ['DT-3.3', 'DT-6.2'],
    autoApply: true,
    customerMessage: 'CRABOR đã kiểm tra và hoàn lại phần món thiếu theo Điều 3.3.',
    reasoning: 'Ảnh hộp đồ chỉ có 1 phần cơm gà, đối chiếu mô tả đơn.',
  }));

  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, mình có ảnh', orderId: 'ORD-1', customerId: 'u1',
    evidenceUrls: ['https://x/a.jpg'],
  });

  assert.equal(out.decision.by, 'agent');
  assert.equal(out.refund.amount, 40000);       // mức agent chọn, không phải 45000
  assert.equal(out.penalty.level, 'reminder');  // hạ từ warning xuống theo agent
  assert.equal(out.status, 'resolved');
  assert.equal(repos.db.wallets['user:u1'], 40000);
  assert.match(out.aiDraftReply, /Điều 3\.3/);
  assert.match(out.decision.reasoning, /hộp đồ/);
  const ev = repos.db.events.filter((e) => e.type === 'decided').pop();
  assert.equal(ev.meta.by, 'agent');
});

// ── 4. Chốt an toàn: kẹp tiền ─────────────────────────────
test('agent đề xuất vượt trần: bị kẹp theo trần tuyệt đối', async () => {
  const { service } = svc(replyWith({
    issueType: 'food_safety', liableParty: 'partner',
    refund: { amount: 90000000, route: 'wallet' },
    deduction: { amount: 90000000, from: 'partner' },
    penalty: { level: 'suspend_review' }, citations: ['DT-3.2'], autoApply: true,
    customerMessage: 'Xin lỗi bạn.', reasoning: 'thử vượt trần',
  }));
  const out = await service.createCase({ text: 'Đồ ăn thiu', orderId: 'ORD-1', customerId: 'u1' });
  assert.ok(out.refund.amount <= baseConfig.absoluteMaxRefund);
  assert.ok(out.refund.amount <= 130000);            // không vượt giá trị đơn
  assert.equal(out.decision.guardNotes.includes('hoan_bi_kep_theo_tran'), true);
});

test('agent đề xuất tạm ngưng khi không có bằng chứng: hạ xuống cảnh cáo', async () => {
  const { service } = svc(replyWith({
    issueType: 'food_safety', liableParty: 'partner',
    refund: { amount: 70000, route: 'original_method' },
    deduction: { amount: 70000, from: 'partner' },
    penalty: { level: 'suspend_24h' }, citations: ['DT-3.2', 'PL-IX-2'], autoApply: true,
    customerMessage: 'Xin lỗi bạn.', reasoning: 'nghi ngờ an toàn thực phẩm',
  }));
  const out = await service.createCase({ text: 'Đồ ăn thiu', orderId: 'ORD-1', customerId: 'u1' });
  assert.equal(out.penalty.level, 'warning');
  assert.ok(out.decision.guardNotes.includes('tam_ngung_bi_ha_do_thieu_bang_chung'));
});

test('agent trích điều khoản không tồn tại: bị loại, dùng điều khoản gốc', async () => {
  const { service } = svc(replyWith({
    issueType: 'food_missing_item', liableParty: 'partner',
    refund: { amount: 45000, route: 'wallet' }, deduction: { amount: 45000, from: 'partner' },
    penalty: { level: 'warning' }, citations: ['DT-99.9', 'BỊA-1'], autoApply: true,
    customerMessage: 'Đã hoàn tiền.', reasoning: 'thử trích bậy',
  }));
  const out = await service.createCase({ text: 'Thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  const ids = out.decision.citations.map((c) => c.id);
  assert.ok(ids.includes('DT-3.3'));
  assert.ok(!ids.includes('DT-99.9'));
});

test('agent không được tự quyết khi thiếu bằng chứng mà luật yêu cầu', async () => {
  const { service } = svc(replyWith({
    issueType: 'food_missing_item', liableParty: 'partner',
    refund: { amount: 45000, route: 'wallet' }, deduction: { amount: 45000, from: 'partner' },
    penalty: { level: 'warning' }, citations: ['DT-3.3'], autoApply: true,
    customerMessage: 'Đã ghi nhận.', reasoning: 'khách không gửi ảnh',
  }));
  const out = await service.createCase({ text: 'Thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  assert.notEqual(out.status, 'resolved');
  assert.equal(out.decision.autoApply, false);
});

// ── 5. Dự phòng khi agent lỗi ─────────────────────────────
test('agent trả lời không có JSON: rơi về bộ luật nội bộ, hồ sơ vẫn xong', async () => {
  const { repos, service } = svc(replyText('Xin lỗi, tôi chưa rõ yêu cầu.'));
  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: 'u1',
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.decision.by, 'engine');
  assert.equal(out.status, 'resolved');
  assert.equal(repos.db.wallets['user:u1'], 45000);
  assert.ok(out.decision.agentError);
});

test('gọi agent lỗi mạng: rơi về bộ luật nội bộ', async () => {
  const { service } = svc(replyFail('ECONNREFUSED'));
  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: 'u1',
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.decision.by, 'engine');
  assert.equal(out.status, 'resolved');
});

test('tắt dự phòng: agent lỗi thì trả lỗi 503, không tự quyết', async () => {
  const { service } = svc(replyFail('timeout'), { agent: { fallbackToEngine: false } });
  await assert.rejects(
    () => service.createCase({ text: 'Thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' }),
    (e) => e instanceof HttpError && e.status === 503,
  );
});

test('không cấu hình agent: chạy bằng bộ luật nội bộ', async () => {
  const repos = world();
  const service = createService({
    repos, config: { ...baseConfig, useAgentDecider: false }, clock: () => T0, logger: { warn() {} },
    fetchImpl: replyFail('không được gọi'),
  });
  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: 'u1',
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.decision.by, 'engine');
  assert.equal(out.status, 'resolved');
});

// ── 6. Chặn lộ thông tin nội bộ trong lời nhắn ─────────────
test('lời nhắn cho khách bị lọc mức thu nhập nội bộ của đối tác', () => {
  const s = sanitizeMessage('Đối tác nhận 140.000đ mỗi đơn, chiết khấu nội bộ: 20%. CRABOR xin lỗi bạn.');
  assert.ok(!/140[.,]?000/.test(s));
  assert.ok(!/chiết khấu nội bộ/i.test(s));
  assert.match(s, /CRABOR xin lỗi bạn/);
});

// ── 7. validateDecision không tin dữ liệu agent ────────────
test('validateDecision: bên chịu trách nhiệm lạ thì giữ theo bộ luật', () => {
  const fallback = {
    module: 'food', issueType: 'food_missing_item', severity: 'high', confidence: 'high',
    liableParty: 'partner', withinWindow: true, workingDaysOld: 0,
    refund: { amount: 45000, percent: 100, route: 'wallet' },
    deduction: { from: 'partner', amount: 45000 },
    penalty: { level: 'warning', label: 'cảnh cáo bằng văn bản', repeatCount: 0 },
    autoApply: true, escalate: false, escalateReasons: [], flags: [],
    citations: [{ id: 'DT-3.3', doc: 'x', ref: 'Điều 3.3', text: 'y' }],
    customerMessage: 'mặc định', partnerMessage: 'đối tác', needPartnerResponse: false, partnerWindowHours: 24,
    rule: { module: 'food', citations: ['DT-3.3'], needEvidence: true, penalty: 'warning' },
    orderValues: { total: 130000 },
  };
  const d = validateDecision(
    { issueType: 'khong_ton_tai', liableParty: 'hacker', refund: { amount: 'abc' }, citations: [] },
    { fallback, module: 'food', config: baseConfig, hasEvidence: false, withinWindow: true },
  );
  assert.equal(d.issueType, 'food_missing_item');
  assert.equal(d.liableParty, 'partner');
  assert.equal(d.refund.amount, 0);      // amount rác thành 0
  assert.equal(d.autoApply, false);      // thiếu bằng chứng
  assert.equal(d.by, 'agent');
});
