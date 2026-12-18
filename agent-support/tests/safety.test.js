'use strict';
/**
 * TEST các chốt an toàn bổ sung: claim nguyên tử chống áp trùng, kẹp tiền
 * override theo trần tuyệt đối + giá trị đơn, nhận lại case kẹt 'applying',
 * và phiên viewer bị chặn ở API quyết định của Support Agent.
 */

const test = require('node:test');
const assert = require('node:assert');

const baseConfig = require('../config');
const { createService } = require('../service');
const { createRoutes } = require('../routes');
const { askAgent, extractText, buildConsultationPrompt, nextDailyResetAfter } = require('../agent-bridge');
const { validateDecision } = require('../validate-decision');
const { createFakeRepos } = require('./fakes');

const T0 = new Date('2026-12-16T10:00:00+07:00');

function makeWorld() {
  const repos = createFakeRepos({
    orders: [{
      orderId: 'ORD-1', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
      items: [
        { name: 'Cơm gà xối mỡ', qty: 2, price: 45000 },
        { name: 'Trà đào cam sả', qty: 1, price: 25000 },
      ],
      total: 115000, shipFee: 15000, finalTotal: 130000,
      paymentMethod: 'wallet', paymentStatus: 'paid',
      createdAt: T0, deliveredAt: T0,
    }],
    partners: [{ _id: 'p1', bizName: 'Quán Cơm Cô Ba', commission: 20 }],
    shippers: [{ _id: 's1', fullName: 'Trần Văn Ship' }],
    customers: [{ _id: 'u1', fullName: 'Khách A' }],
    wallets: { 'partner:p1': 500000, 'shipper:s1': 500000, 'user:u1': 0 },
  });
  const clock = { now: T0 };
  const service = createService({
    repos, config: baseConfig, clock: () => clock.now,
    logger: { error() {}, warn() {}, log() {} },
  });
  return { repos, service, clock };
}

// ── 1. Hai luồng áp dụng song song: tiền chỉ đi một lần ─────────
test('áp dụng quyết định song song hai lần: chỉ hoàn/khấu trừ một lần', async () => {
  const { repos, service } = makeWorld();
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  assert.equal(row.status, 'awaiting_partner');

  const [a, b] = await Promise.all([
    service.applyDecision({ caseId: row.caseId, actor: 'admin:a' }),
    service.applyDecision({ caseId: row.caseId, actor: 'admin:b' }),
  ]);
  const skipped = [a, b].filter((x) => x.skipped);
  assert.equal(skipped.length, 1, 'luồng thứ hai phải bị claim chặn');
  assert.equal(repos.db.wallets['user:u1'], 45000, 'ví khách chỉ được cộng một lần');
  assert.equal(repos.db.wallets['partner:p1'], 500000 - 45000, 'ví đối tác chỉ bị trừ một lần');
  assert.equal(repos.db.cases[0].status, 'resolved');
});

// ── 2. Override tiền bị kẹp theo trần + giá trị đơn ─────────────
test('admin override số tiền khổng lồ: kẹp theo giá trị đơn, khấu trừ không vượt khoản hoàn', async () => {
  const { repos, service } = makeWorld();
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });

  const out = await service.adminDecide({
    caseId: row.caseId, action: 'modify', note: 'test clamp',
    override: { refundAmount: 999999999, deductionAmount: 888888888, refundRoute: 'wallet' },
  });

  assert.equal(out.case.status, 'resolved');
  // Giá trị đơn = finalTotal 130000 là trần thực tế (trần tuyệt đối 2.000.000 cao hơn).
  assert.equal(repos.db.wallets['user:u1'], 130000);
  assert.equal(repos.db.wallets['partner:p1'], 500000 - 130000);
  assert.equal(out.result.refund.amount, 130000);
  assert.equal(out.result.deduction.amount, 130000);
});

// ── 3. Nhận lại case kẹt 'applying' sau sự cố, không hoàn trùng ──
test('case kẹt applying quá 5 phút: tick nhận lại, khoản hoàn đã ghi không bị cộng lần hai', async () => {
  const { repos, service } = makeWorld();
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });

  // Giả lập lượt thi hành trước đã kịp cộng ví khách rồi tiến trình chết.
  const stored = repos.db.cases[0];
  stored.status = 'applying';
  stored.decision = { ...stored.decision, applyingAt: new Date(T0.getTime() - 10 * 60e3), applyingBy: 'agent' };
  stored.refund = { ...stored.refund, status: 'credited', amount: 45000 };
  repos.db.wallets['user:u1'] = 45000;

  const tick = await service.tick();
  assert.deepEqual(tick.retried, [row.caseId]);
  assert.equal(repos.db.wallets['user:u1'], 45000, 'không cộng ví khách lần hai');
  assert.equal(repos.db.wallets['partner:p1'], 500000 - 45000, 'khấu trừ vẫn thực hiện khi nhận lại');
  assert.equal(repos.db.cases[0].status, 'resolved');
});

// ── 4. Bridge gọi Base44 đúng chuẩn thực tế (Bearer + {content}) ──
test('askAgent gửi Authorization Bearer và body {content}, đọc được content dạng mảng', async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return {
      ok: true, status: 200,
      text: async () => JSON.stringify({ content: [{ type: 'text', text: '{"ok":true}' }] }),
    };
  };
  const out = await askAgent({
    prompt: 'hồ sơ khiếu nại',
    config: { agent: { apiUrl: 'https://app.base44.com/api/agents/x', apiKey: 'tok-123', conversationId: 'default', timeoutMs: 5000 } },
    fetchImpl, logger: { warn() {} },
  });
  assert.equal(seen.url, 'https://app.base44.com/api/agents/x/conversations/default/messages');
  assert.equal(seen.init.headers.authorization, 'Bearer tok-123');
  assert.equal(seen.init.headers.api_key, undefined);
  assert.deepEqual(JSON.parse(seen.init.body), { content: 'hồ sơ khiếu nại' });
  assert.equal(out.text, '{"ok":true}');
  assert.equal(extractText({ content: [{ text: 'a' }, { content: 'b' }] }), 'ab');
});

test('askAgent với conversationId=default: tự tạo conversation rồi mới gửi tin nhắn', async () => {
  const urls = [];
  const fetchImpl = async (url) => {
    urls.push(url);
    if (url.endsWith('/conversations')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'conv-9' }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ content: 'ok' }) };
  };
  const out = await askAgent({
    prompt: 'hồ sơ', fetchImpl, logger: { warn() {} },
    config: { agent: { apiUrl: 'https://app.base44.com/api/agents/y', apiKey: 'tok', conversationId: 'default', timeoutMs: 5000 } },
  });
  assert.equal(out.text, 'ok');
  assert.ok(urls[1].includes('/conversations/conv-9/messages'));
});

test('askAgent gặp 404 Conversation not found: tạo conversation mới và thử lại', async () => {
  let messageCalls = 0;
  const fetchImpl = async (url) => {
    if (url.endsWith('/conversations')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'conv-10' }) };
    }
    messageCalls += 1;
    if (messageCalls === 1) {
      return { ok: false, status: 404, text: async () => JSON.stringify({ message: 'Conversation not found' }) };
    }
    assert.ok(url.includes('/conversations/conv-10/messages'));
    return { ok: true, status: 200, text: async () => JSON.stringify({ content: 'recovered' }) };
  };
  const out = await askAgent({
    prompt: 'hồ sơ', fetchImpl, logger: { warn() {} },
    config: { agent: { apiUrl: 'https://app.base44.com/api/agents/z', apiKey: 'tok', conversationId: 'dead-id', timeoutMs: 5000 } },
  });
  assert.equal(out.text, 'recovered');
  assert.equal(messageCalls, 2);
});

test('pool tài khoản: hết credit ở tài khoản đầu thì tự chuyển tài khoản kế', async () => {
  const usedUrls = [];
  const fetchImpl = async (url) => {
    usedUrls.push(url);
    if (url.includes('/agents/dead/')) {
      return {
        ok: false, status: 400,
        text: async () => JSON.stringify({ error_type: 'CreditsExhaustedError', message: 'You have reached your limit of messages for this month.' }),
      };
    }
    if (url.endsWith('/conversations')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'conv-live' }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ content: 'từ tài khoản sống' }) };
  };
  const dead = { apiUrl: 'https://app.base44.com/api/agents/dead', apiKey: 'tok-dead', conversationId: 'default', timeoutMs: 5000 };
  const live = { apiUrl: 'https://app.base44.com/api/agents/live', apiKey: 'tok-live', conversationId: 'default', timeoutMs: 5000 };
  // Nạp lại module để con trỏ xoay vòng về 0: tài khoản đầu (dead) bị thử trước.
  delete require.cache[require.resolve('../agent-bridge')];
  const { askAgent: freshAskAgent } = require('../agent-bridge');
  const out = await freshAskAgent({
    prompt: 'hồ sơ', fetchImpl, logger: { warn() {} },
    config: { agent: dead, agentPool: [dead, live] },
  });
  assert.equal(out.text, 'từ tài khoản sống');
  assert.ok(usedUrls.some((u) => u.includes('/agents/dead/')), 'phải thử tài khoản đã hết credit trước');
  assert.ok(usedUrls.some((u) => u.includes('/agents/live/')), 'phải chuyển sang tài khoản sống');
});

test('pool tài khoản: timeout ở một tài khoản thì chuyển tài khoản kế', async () => {
  const fetchImpl = async (url) => {
    if (url.includes('/agents/slow/')) throw new Error('This operation was aborted');
    if (url.endsWith('/conversations')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'conv-fast' }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ content: 'từ tài khoản nhanh' }) };
  };
  const slow = { apiUrl: 'https://app.base44.com/api/agents/slow', apiKey: 'tok-slow', conversationId: 'default', timeoutMs: 5000 };
  const fast = { apiUrl: 'https://app.base44.com/api/agents/fast', apiKey: 'tok-fast', conversationId: 'default', timeoutMs: 5000 };
  delete require.cache[require.resolve('../agent-bridge')];
  const { askAgent: freshAskAgent } = require('../agent-bridge');
  const out = await freshAskAgent({
    prompt: 'hồ sơ', fetchImpl, logger: { warn() {} },
    config: { agent: slow, agentPool: [slow, fast] },
  });
  assert.equal(out.text, 'từ tài khoản nhanh');
});

test('createCase với mirrorToSupportTicket=false: không tạo ticket gương trùng', async () => {
  const { repos, service } = makeWorld();
  await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1',
    mirrorToSupportTicket: false,
  });
  assert.equal(repos.db.tickets.length, 0);
});

// ── 6. validate: phạt gian dối 8% (Điều 6.5/7.4) + khóa COD khách (PL-IX-4) ──
function fakeFallback() {
  return {
    module: 'food', issueType: 'food_missing_item', severity: 'high', confidence: 'high',
    liableParty: 'shipper', withinWindow: true, workingDaysOld: 0,
    refund: { amount: 45000, percent: 100, route: 'wallet' },
    deduction: { from: 'shipper', amount: 45000 },
    penalty: { level: 'warning', label: 'cảnh cáo bằng văn bản', repeatCount: 0 },
    autoApply: true, escalate: false, escalateReasons: [], flags: [],
    citations: [{ id: 'DT-3.3', doc: 'x', ref: 'Điều 3.3', text: 'y' }],
    customerMessage: 'mặc định', partnerMessage: 'đối tác', needPartnerResponse: false, partnerWindowHours: 24,
    rule: { module: 'food', citations: ['DT-3.3'], needEvidence: true, penalty: 'warning' },
    orderValues: { total: 130000 },
  };
}

test('validate: fine_fraud bị hạ còn cảnh cáo khi thiếu bằng chứng', () => {
  const d = validateDecision(
    { issueType: 'food_missing_item', liableParty: 'shipper', refund: { amount: 45000, route: 'wallet' }, deduction: { amount: 45000, from: 'shipper' }, penalty: { level: 'fine_fraud', fineAmount: 999999 }, citations: ['DT-7.4'], autoApply: true, customerMessage: 'x' },
    { fallback: fakeFallback(), module: 'food', config: baseConfig, hasEvidence: false, withinWindow: true, orderCap: 130000, afterPartnerResponse: true },
  );
  assert.equal(d.penalty.level, 'warning');
  assert.equal(d.penalty.fineAmount, 0);
});

test('validate: fine_fraud có bằng chứng + sau giải trình -> phạt 8% giá trị đơn (10.400đ), tự thi hành', () => {
  const d = validateDecision(
    { issueType: 'food_missing_item', liableParty: 'shipper', refund: { amount: 45000, route: 'wallet' }, deduction: { amount: 45000, from: 'shipper' }, penalty: { level: 'fine_fraud', fineAmount: 999999 }, citations: ['DT-7.4'], autoApply: true, customerMessage: 'x' },
    { fallback: fakeFallback(), module: 'food', config: baseConfig, hasEvidence: true, withinWindow: true, orderCap: 130000, afterPartnerResponse: true },
  );
  assert.equal(d.penalty.level, 'fine_fraud');
  assert.equal(d.penalty.fineAmount, 10400, '8% của 130.000đ, backend tự tính');
  assert.equal(d.autoApply, true);
});

test('validate: fine_fraud ở lần tiếp nhận đầu (chưa giải trình) không tự thi hành', () => {
  const d = validateDecision(
    { issueType: 'food_missing_item', liableParty: 'shipper', refund: { amount: 45000, route: 'wallet' }, deduction: { amount: 45000, from: 'shipper' }, penalty: { level: 'fine_fraud' }, citations: ['DT-7.4'], autoApply: true, customerMessage: 'x' },
    { fallback: fakeFallback(), module: 'food', config: baseConfig, hasEvidence: true, withinWindow: true, orderCap: 130000, afterPartnerResponse: false },
  );
  assert.equal(d.penalty.level, 'fine_fraud');
  assert.equal(d.autoApply, false);
});

test('validate: khách gian dối (liable customer + bằng chứng) -> khóa COD, hoàn tiền về 0', () => {
  const fb = fakeFallback(); fb.liableParty = 'customer';
  const d = validateDecision(
    { issueType: 'food_missing_item', liableParty: 'customer', refund: { amount: 45000, route: 'wallet' }, deduction: { amount: 0, from: 'none' }, penalty: { level: 'none' }, customerPenalty: { action: 'block_cod', days: 45 }, citations: ['PL-IX-4'], autoApply: true, customerMessage: 'x' },
    { fallback: fb, module: 'food', config: baseConfig, hasEvidence: true, withinWindow: true, orderCap: 130000, afterPartnerResponse: true },
  );
  assert.equal(d.refund.amount, 0);
  assert.deepEqual(d.customerPenalty, { action: 'block_cod', days: 45 });
  assert.equal(d.autoApply, true);
});

test('validate: khóa COD bị bỏ khi thiếu bằng chứng', () => {
  const fb = fakeFallback(); fb.liableParty = 'customer';
  const d = validateDecision(
    { issueType: 'food_missing_item', liableParty: 'customer', refund: { amount: 0, route: 'none' }, customerPenalty: { action: 'block_cod', days: 30 }, citations: ['PL-IX-4'], autoApply: true, customerMessage: 'x' },
    { fallback: fb, module: 'food', config: baseConfig, hasEvidence: false, withinWindow: true, orderCap: 130000, afterPartnerResponse: true },
  );
  assert.deepEqual(d.customerPenalty, { action: 'none', days: 0 });
});

test('validate: agent chọn route hoàn sai cho đơn ví vẫn bị chốt về wallet', () => {
  const d = validateDecision(
    { issueType: 'food_missing_item', liableParty: 'shipper', refund: { amount: 45000, route: 'original_method' }, deduction: { amount: 45000, from: 'shipper' }, penalty: { level: 'warning' }, citations: ['DT-3.3'], autoApply: true, customerMessage: 'x' },
    { fallback: fakeFallback(), module: 'food', config: baseConfig, hasEvidence: true, withinWindow: true, orderCap: 130000 },
  );
  assert.equal(d.refund.route, 'wallet');
});

// ── 7. Bridge đính ảnh bằng chứng qua file_urls ──────────────────
test('askAgent với fileSources: upload ảnh lên Base44 rồi gửi kèm file_urls', async () => {
  const seen = [];
  const fetchImpl = async (url, init = {}) => {
    seen.push({ url, init });
    if (String(url).startsWith('https://cdn.test/')) {
      return {
        ok: true, status: 200,
        headers: { get: () => 'image/jpeg' },
        arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
        text: async () => '',
      };
    }
    if (String(url).includes('/api/files/apps/')) {
      assert.ok(init.body instanceof FormData, 'upload phải là multipart FormData');
      return { ok: true, status: 200, text: async () => JSON.stringify({ url: 'https://media.base44.test/img.jpg' }) };
    }
    if (String(url).endsWith('/conversations')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ id: 'conv-img' }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ content: 'đã xem ảnh' }) };
  };
  delete require.cache[require.resolve('../agent-bridge')];
  const { askAgent: freshAsk } = require('../agent-bridge');
  const out = await freshAsk({
    prompt: 'kiểm tra ảnh', fetchImpl, logger: { warn() {} },
    fileSources: ['https://cdn.test/evidence1.jpg'],
    config: { agent: { apiUrl: 'https://app.base44.com/api/agents/accZ', apiKey: 'tok', conversationId: 'default', timeoutMs: 5000 } },
  });
  assert.equal(out.text, 'đã xem ảnh');
  const msgCall = seen.find((s) => s.url.includes('/messages'));
  const body = JSON.parse(msgCall.init.body);
  assert.deepEqual(body.file_urls, ['https://media.base44.test/img.jpg']);
});

// ── 8. Đánh giá lại sau giải trình: phạt shipper / khóa khách gian dối ──
function worldWithAgent(agentDecision) {
  const repos = createFakeRepos({
    orders: [{
      orderId: 'ORD-1', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
      items: [{ name: 'Cơm gà xối mỡ', qty: 2, price: 45000 }, { name: 'Trà đào cam sả', qty: 1, price: 25000 }],
      total: 115000, shipFee: 15000, finalTotal: 130000,
      paymentMethod: 'wallet', paymentStatus: 'paid', createdAt: T0, deliveredAt: T0,
    }],
    partners: [{ _id: 'p1', bizName: 'Quán Cơm Cô Ba' }],
    shippers: [{ _id: 's1', fullName: 'Trần Văn Ship' }],
    customers: [{ _id: 'u1', fullName: 'Khách A' }],
    wallets: { 'partner:p1': 500000, 'shipper:s1': 500000, 'user:u1': 0 },
  });
  const fetchImpl = async () => ({
    ok: true, status: 200,
    text: async () => JSON.stringify({ content: JSON.stringify(agentDecision) }),
  });
  const config = {
    ...baseConfig, useAgentDecider: true, decider: 'agent',
    agent: { apiUrl: 'https://agent.test/api/agents/t', apiKey: 'k', conversationId: 'default', timeoutMs: 5000, fallbackToEngine: true },
  };
  const service = createService({ repos, config, clock: () => T0, logger: { error() {}, warn() {}, log() {} }, fetchImpl });
  return { repos, service };
}

test('shipper gian dối bằng chứng: agent phạt 8% giá trị đơn (Điều 7.4), tạm dừng nhận đơn', async () => {
  const { repos, service } = worldWithAgent({
    issueType: 'food_missing_item', liableParty: 'shipper',
    refund: { amount: 45000, route: 'wallet' }, deduction: { amount: 45000, from: 'shipper' },
    penalty: { level: 'fine_fraud', fineAmount: 999999 },
    citations: ['DT-7.4', 'DT-6.4'], autoApply: true,
    customerMessage: 'CRABOR xác minh giao thiếu và đã hoàn 45.000đ.', reasoning: 'Ảnh giao hàng bị chỉnh sửa, không khớp mốc thời gian.',
  });
  const row = await service.createCase({ text: 'Shipper giao thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  assert.notEqual(row.status, 'resolved', 'chưa giải trình thì chưa phạt ngay');

  const after = await service.partnerRespond({
    caseId: row.caseId, text: 'Ảnh lấy hàng đủ, ảnh giao hàng đây ạ',
    evidenceUrls: ['https://x/pickup.jpg', 'https://x/delivery.jpg'],
  });
  assert.equal(after.status, 'resolved');
  assert.equal(repos.db.wallets['user:u1'], 45000);
  const pen = repos.db.penalties.find((p) => p.level === 'fine_fraud');
  assert.ok(pen, 'phải có phạt fine_fraud');
  assert.equal(pen.fineAmount, 10400, '8% của giá trị đơn 130.000đ, bất chấp agent đề xuất khác');
  const fine = repos.db.deductions.find((d) => d.status === 'pending' && d.ownerType === 'shipper' && d.amount === 10400);
  assert.ok(fine, 'phải ghi sổ phạt chờ nộp');
  assert.equal(repos.db.shippers[0].finePending, 10400);

  // Chuông thông báo không lẫn chéo: quán (partner) không nhận bảng kê điều
  // chỉnh/phạt của shipper; shipper mới là người nhận thông báo khoản phạt.
  const partnerAdj = repos.db.notifications.filter((n) => n.ownerType === 'partner' && n.title === 'Bảng kê điều chỉnh từ khiếu nại');
  assert.equal(partnerAdj.length, 0, 'partner không được nhận thông báo khấu trừ/phạt của shipper');
  const shipperAdj = repos.db.notifications.filter((n) => n.ownerType === 'shipper' && n.title === 'Bảng kê điều chỉnh từ khiếu nại');
  assert.equal(shipperAdj.length, 1, 'shipper nhận đúng 1 thông báo bảng kê của mình');
  const partnerCreate = repos.db.notifications.find((n) => n.ownerType === 'partner' && n.type === 'support_case');
  assert.ok(partnerCreate && !partnerCreate.body.includes('Khấu trừ dự kiến'), 'thông báo tạo hồ sơ gửi quán không nhắc khoản khấu trừ của shipper');
});

test('ảnh chứng minh khách gian dối: bác khiếu nại, khóa COD 30 ngày (PL-IX-4)', async () => {
  const { repos, service } = worldWithAgent({
    issueType: 'food_missing_item', liableParty: 'customer',
    refund: { amount: 0, route: 'none' }, deduction: { amount: 0, from: 'none' },
    penalty: { level: 'none' }, customerPenalty: { action: 'block_cod', days: 30 },
    citations: ['PL-IX-4', 'PL-VIII-2'], autoApply: true,
    customerMessage: 'CRABOR đã đối chiếu ảnh giao hàng: đơn giao đủ món. Khiếu nại bị bác theo PL-VIII-2.',
    reasoning: 'Ảnh giao hàng đủ 2 phần cơm, niêm phong nguyên vẹn.',
  });
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });
  const after = await service.partnerRespond({
    caseId: row.caseId, text: 'Giao đủ 2 phần, có ảnh hộp niêm phong',
    evidenceUrls: ['https://x/delivery.jpg'],
  });
  assert.equal(after.status, 'resolved');
  assert.equal(repos.db.wallets['user:u1'], 0, 'không hoàn tiền cho khiếu nại sai');
  assert.equal(repos.db.customerPenalties.length, 1);
  assert.equal(repos.db.customerPenalties[0].days, 30);
  assert.ok(repos.db.customers[0].codBlockedUntil, 'khách bị khóa COD tạm thời');
});

test('khách bị khóa COD vẫn gửi khiếu nại được (Phần IX: vẫn tiếp nhận, xử lý khiếu nại)', async () => {
  const { repos, service } = makeWorld();
  repos.db.customers[0].codBlockedUntil = new Date(T0.getTime() + 10 * 86400e3);
  const row = await service.createCase({ text: 'Đơn thiếu món', orderId: 'ORD-1', customerId: 'u1' });
  assert.ok(row.caseId, 'khiếu nại vẫn được tiếp nhận dù đang bị khóa COD');
});

test('BNPL: khiếu nại được hoàn -> tự gỡ Ví Trả Sau, không lập lệnh hoàn tay', async () => {
  const repos = createFakeRepos({
    orders: [{
      orderId: 'ORD-BNPL', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
      items: [{ name: 'Cơm gà xối mỡ', qty: 2, price: 45000 }, { name: 'Trà đào cam sả', qty: 1, price: 25000 }],
      total: 115000, shipFee: 15000, finalTotal: 130000,
      paymentMethod: 'bnpl', paymentStatus: 'paid', createdAt: T0, deliveredAt: T0,
    }],
    partners: [{ _id: 'p1', bizName: 'Quán Cơm Cô Ba' }],
    shippers: [{ _id: 's1', fullName: 'Trần Văn Ship' }],
    customers: [{ _id: 'u1', fullName: 'Khách A' }],
    wallets: { 'partner:p1': 500000, 'shipper:s1': 0, 'user:u1': 0 },
    bnplTxs: [{ orderId: 'ORD-BNPL', amount: 133900, baseAmount: 130000, fee: 3900, status: 'pending_bill' }],
  });
  const service = createService({
    repos, config: baseConfig, clock: () => T0,
    logger: { error() {}, warn() {}, log() {} },
  });
  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, mình chụp ảnh hộp đồ rồi',
    orderId: 'ORD-BNPL', customerId: 'u1', evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.status, 'resolved');
  assert.equal(out.refund.status, 'reversed');
  assert.equal(repos.db.refunds.length, 0, 'không lập lệnh hoàn tay');
  assert.equal(repos.db.bnplTxs.length, 1, 'giao dịch trả sau còn lại phần chưa hoàn');
  assert.equal(repos.db.bnplTxs[0].amount, 133900 - 45000);
  assert.equal(repos.db.bnplTxs[0].baseAmount, 130000 - Math.round(130000 * 45000 / 133900));
  assert.equal(repos.db.wallets['partner:p1'], 500000 - 45000, 'vẫn khấu trừ bên chịu trách nhiệm');
  assert.equal(repos.db.wallets['user:u1'], 0, 'không cộng ví (hoàn qua hạn mức trả sau)');
});

test('prompt tư vấn shipper: chứa phí 200.000đ, giấy tờ Điều 2 và link đăng ký', () => {
  const p = buildConsultationPrompt({
    role: 'shipper', name: 'Nguyen Van A',
    note: 'Đăng ký Shipper qua landing page.\nHọ tên: Nguyen Van A\nGhi chú: chi phí đăng ký làm shipper như nào ạ?',
    baseUrl: 'https://crabor.asia',
  });
  assert.match(p, /200\.000/);
  assert.match(p, /CCCD/);
  assert.match(p, /giấy phép lái xe/);
  assert.match(p, /\/register#shipper/);
  assert.match(p, /chi phí đăng ký làm shipper/);
});

test('prompt tư vấn khách: nêu rõ app chưa lên kho ứng dụng, mốc 2/2027', () => {
  const p = buildConsultationPrompt({
    role: 'customer', name: 'Bùi Thị Kim Ngân',
    note: 'Đăng ký Khách hàng qua landing page.\nGhi chú: Cho e xin đường link để tải app ạk, hk thấy trên app store ạk',
    baseUrl: 'https://crabor.asia',
  });
  assert.match(p, /CHƯA có trên App Store/);
  assert.match(p, /đầu tháng 2\/2027/);
  assert.match(p, /Tuyệt đối không gửi link kho ứng dụng/);
  // /register là trang hồ sơ shipper/đối tác — không được hướng khách vào đó
  // và không in URL /register trong dữ liệu của khách.
  assert.match(p, /không hướng khách hàng vào trang đó/);
  assert.ok(!p.includes('/register'), 'prompt khách không được chứa URL /register');
});

test('reset quota ngày: mốc 08:00 giờ Hà Nội (UTC+7)', () => {
  // 07:30 Hà Nội (00:30Z) -> reset hôm nay 08:00 Hà Nội (01:00Z)
  assert.equal(nextDailyResetAfter(Date.UTC(2026, 11, 18, 0, 30)), Date.UTC(2026, 11, 18, 1, 0));
  // Đúng 08:00 Hà Nội -> reset ngày mai
  assert.equal(nextDailyResetAfter(Date.UTC(2026, 11, 18, 1, 0)), Date.UTC(2026, 11, 19, 1, 0));
  // 22:00 Hà Nội (15:00Z) -> reset ngày mai 08:00 Hà Nội
  assert.equal(nextDailyResetAfter(Date.UTC(2026, 11, 18, 15, 0)), Date.UTC(2026, 11, 19, 1, 0));
});

// ── 5. Phiên viewer không qua được cổng quyết định ───────────────
test('viewer (kể cả còn adminId trong phiên) bị chặn 401 ở endpoint decide', async () => {
  const { repos, service } = makeWorld();
  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: 'u1' });

  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    try { req.session = JSON.parse(req.headers['x-session'] || '{}'); } catch (_) { req.session = {}; }
    next();
  });
  app.use(createRoutes({ service, repos, config: baseConfig, io: null, logger: { error() {} } }));

  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const decide = (session) => fetch(`${base}/api/agent/support/cases/${row.caseId}/decide`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-session': JSON.stringify(session) },
      body: JSON.stringify({ action: 'reject', note: 'test' }),
    });

    const asViewer = await decide({ role: 'viewer', adminId: 'admin-seed', previewViewer: true });
    assert.equal(asViewer.status, 401, 'viewer phải bị chặn ngay cổng quyền');
    assert.equal(repos.db.cases[0].status, 'awaiting_partner', 'case không bị đổi bởi viewer');

    const asPreviewOnly = await decide({ previewViewer: true, adminId: 'admin-seed' });
    assert.equal(asPreviewOnly.status, 401, 'phiên preview chưa có tài khoản thật cũng bị chặn');

    const asAdmin = await decide({ role: 'admin', adminId: 'admin-1' });
    assert.equal(asAdmin.status, 200, 'admin thật vẫn quyết được');
    assert.equal(repos.db.cases[0].status, 'rejected');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
