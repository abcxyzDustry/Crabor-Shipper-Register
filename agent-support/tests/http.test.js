'use strict';
/**
 * TEST HTTP: bật Express thật, gọi API thật, kiểm tra quyền và dữ liệu trả về.
 * Không cần MongoDB (repo giả) và không cần server.js.
 */

const test = require('node:test');
const assert = require('node:assert');
const express = require('express');

const baseConfig = require('../config');
const { createService } = require('../service');
const { createRoutes } = require('../routes');
const { createFakeRepos } = require('./fakes');

const T0 = new Date('2026-12-16T10:00:00+07:00');
const AGENT_KEY = 'test-agent-key';

function boot() {
  process.env.AGENT_API_KEY = AGENT_KEY;
  const repos = createFakeRepos({
    orders: [{
      orderId: 'ORD-1', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
      items: [{ name: 'Cơm gà xối mỡ', qty: 2, price: 45000 }],
      total: 90000, shipFee: 15000, finalTotal: 105000,
      paymentMethod: 'wallet', paymentStatus: 'paid',
      createdAt: T0, deliveredAt: T0,
    }],
    partners: [{ _id: 'p1', bizName: 'Quán Cơm Cô Ba' }],
    shippers: [{ _id: 's1', fullName: 'Trần Văn Ship' }],
    customers: [{ _id: 'u1' }],
    wallets: { 'partner:p1': 300000, 'user:u1': 0 },
  });
  const service = createService({ repos, config: baseConfig, clock: () => T0, logger: { error() {} } });

  const app = express();
  app.use(express.json());
  // giả lập session của server.js (cookie -> req.session)
  app.use((req, res, next) => {
    req.session = {};
    if (req.headers['x-test-user']) req.session.userId = req.headers['x-test-user'];
    if (req.headers['x-test-partner']) req.session.partnerId = req.headers['x-test-partner'];
    next();
  });
  app.use(createRoutes({ service, repos, config: baseConfig, io: null }));
  return { app, repos, service };
}

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { return await fn(base); } finally { server.close(); }
}

const post = (url, body, headers = {}) => fetch(url, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body || {}),
});

test('HTTP: khách chưa đăng nhập không gửi được khiếu nại', async () => {
  const { app } = boot();
  await withServer(app, async (base) => {
    const r = await post(`${base}/api/support/cases`, { orderId: 'ORD-1', text: 'Thiếu món' });
    assert.equal(r.status, 401);
  });
});

test('HTTP: khách đăng nhập gửi khiếu nại và nhận câu trả lời có căn cứ', async () => {
  const { app, repos } = boot();
  await withServer(app, async (base) => {
    const r = await post(`${base}/api/support/cases`,
      { orderId: 'ORD-1', text: 'Đơn thiếu 1 phần cơm gà, có ảnh', evidenceUrls: ['https://x/a.jpg'] },
      { 'x-test-user': 'u1' });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.ok(j.data.caseId.startsWith('CASE-'));
    assert.equal(j.data.refundAmount, 45000);
    assert.ok(j.data.message.length > 20);
    assert.equal(repos.db.wallets['user:u1'], 45000);
  });
});

test('HTTP: đối tác xem được case của mình, không xem được case người khác', async () => {
  const { app } = boot();
  await withServer(app, async (base) => {
    const created = await (await post(`${base}/api/support/cases`,
      { orderId: 'ORD-1', text: 'Đơn thiếu 1 phần cơm gà' }, { 'x-test-user': 'u1' })).json();
    const caseId = created.data.caseId;

    const list = await fetch(`${base}/api/partner/support/cases`, { headers: { 'x-test-partner': 'p1' } });
    const listJson = await list.json();
    assert.equal(listJson.data.length, 1);

    const wrong = await post(`${base}/api/partner/support/cases/${caseId}/respond`,
      { text: 'Khiếu nại sai' }, { 'x-test-partner': 'p9' });
    assert.equal(wrong.status, 403);

    const right = await post(`${base}/api/partner/support/cases/${caseId}/respond`,
      { text: 'Quán đã giao đủ, có ảnh', evidenceUrls: ['https://x/q.jpg'] }, { 'x-test-partner': 'p1' });
    assert.equal(right.status, 200);
    const j = await right.json();
    // Bằng chứng được đánh giá lại ngay (không còn chuyển admin mặc định)
    assert.equal(j.data.status, 'resolved');
  });
});

test('HTTP: agent API cần đúng khóa', async () => {
  const { app } = boot();
  await withServer(app, async (base) => {
    const noKey = await post(`${base}/api/agent/support/cases`, { orderId: 'ORD-1', text: 'Thiếu món' });
    assert.equal(noKey.status, 401);

    const badKey = await post(`${base}/api/agent/support/cases`, { orderId: 'ORD-1', text: 'Thiếu món' },
      { 'x-agent-key': 'sai-khoa' });
    assert.equal(badKey.status, 401);

    const ok = await post(`${base}/api/agent/support/cases`,
      { orderId: 'ORD-1', text: 'Thiếu 1 phần cơm gà', customerId: 'u1' }, { 'x-agent-key': AGENT_KEY });
    assert.equal(ok.status, 200);
    const j = await ok.json();
    assert.ok(j.data.caseId);
  });
});

test('HTTP: agent chạy tick và xem thống kê', async () => {
  const { app } = boot();
  await withServer(app, async (base) => {
    const tick = await post(`${base}/api/agent/support/tick`, {}, { 'x-agent-key': AGENT_KEY });
    assert.equal(tick.status, 200);
    const t = await tick.json();
    assert.ok(Array.isArray(t.data.expired));

    const stats = await fetch(`${base}/api/agent/support/stats`, { headers: { 'x-agent-key': AGENT_KEY } });
    const s = await stats.json();
    assert.equal(typeof s.data.open, 'number');
  });
});

test('HTTP: admin duyệt được case đang chờ', async () => {
  const { app, repos } = boot();
  await withServer(app, async (base) => {
    const created = await (await post(`${base}/api/support/cases`,
      { orderId: 'ORD-1', text: 'Đơn thiếu 1 phần cơm gà' }, { 'x-test-user': 'u1' })).json();
    const caseId = created.data.caseId;

    const decide = await post(`${base}/api/agent/support/cases/${caseId}/decide`,
      { action: 'approve', note: 'Đã đối chiếu ảnh' }, { 'x-agent-key': AGENT_KEY });
    assert.equal(decide.status, 200);
    const j = await decide.json();
    assert.equal(j.data.case.status, 'resolved');
    assert.equal(repos.db.wallets['user:u1'], 45000);
  });
});

test('HTTP: action không hợp lệ bị từ chối', async () => {
  const { app } = boot();
  await withServer(app, async (base) => {
    const created = await (await post(`${base}/api/support/cases`,
      { orderId: 'ORD-1', text: 'Đơn thiếu 1 phần cơm gà' }, { 'x-test-user': 'u1' })).json();
    const r = await post(`${base}/api/agent/support/cases/${created.data.caseId}/decide`,
      { action: 'xoa-het' }, { 'x-agent-key': AGENT_KEY });
    assert.equal(r.status, 400);
  });
});
