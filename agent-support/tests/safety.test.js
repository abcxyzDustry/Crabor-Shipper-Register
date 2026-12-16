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
const { askAgent, extractText } = require('../agent-bridge');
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
