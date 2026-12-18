'use strict';
/**
 * ROUTES - API cho Support Agent.
 *
 * Ba nhóm quyền:
 *  - Agent (header x-agent-key = AGENT_API_KEY): tạo case, chạy tick, duyệt.
 *  - Khách (cookie session userId): tự gửi khiếu nại, xem case của mình.
 *  - Đối tác (cookie session partnerId/shipperId): xem case của mình, gửi bằng chứng.
 */

const crypto = require('crypto');

function safeEqual(a, b) {
  const A = Buffer.from(String(a || '')); const B = Buffer.from(String(b || ''));
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

function createRoutes({ service, repos, config, io, logger = console }) {
  const express = require('express');
  const router = express.Router();

  const agentAuth = (req, res, next) => {
    const key = String(process.env.AGENT_API_KEY || '').trim();
    if (!key) return res.status(503).json({ success: false, message: 'Chưa cấu hình AGENT_API_KEY trên server' });
    if (safeEqual(req.headers['x-agent-key'], key)) return next();
    return res.status(401).json({ success: false, message: 'Unauthorized agent' });
  };

  const isAdmin = (req) => {
    try {
      const s = req.session;
      if (!s) return false;
      // Tài khoản viewer (Bộ Công Thương) chỉ-xem: role 'viewer' bị chặn ghi
      // bất kể adminId còn sót trong phiên. Cờ previewViewer cũng vậy, trừ khi
      // phiên đã có tài khoản thật (đăng nhập customer/shipper/partner/admin
      // thật) thì cờ preview hết hiệu lực — khớp logic ở server.js.
      if (s.role === 'viewer') return false;
      const hasRealAccount = !!(s.userId || s.shipperId || s.partnerId
        || (s.adminId && s.role && s.role !== 'viewer'));
      if (s.previewViewer && !hasRealAccount) return false;
      return !!(s.isAdmin || s.adminId || s.admin === true);
    } catch (_) { return false; }
  };

  const adminOrAgent = (req, res, next) => {
    const key = String(process.env.AGENT_API_KEY || '').trim();
    if (key && safeEqual(req.headers['x-agent-key'], key)) return next();
    if (isAdmin(req)) return next();
    return res.status(401).json({ success: false, message: 'Cần quyền admin hoặc agent' });
  };

  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); }
    catch (e) {
      const status = e.status || 500;
      if (status >= 500) logger.error('[SupportAgent][route]', e.message);
      res.status(status).json({ success: false, message: status >= 500 ? 'Lỗi xử lý khiếu nại' : e.message });
    }
  };

  // Chống spam tối thiểu: 5 khiếu nại/giờ cho mỗi khách (server.js có rateLimit
  // riêng nhưng không export, nên agent tự giữ một bộ đếm nhỏ trong bộ nhớ).
  const hits = new Map();
  const allow = (key, max = 5, windowMs = 3600e3) => {
    const nowMs = Date.now();
    const arr = (hits.get(key) || []).filter((t) => nowMs - t < windowMs);
    if (arr.length >= max) { hits.set(key, arr); return false; }
    arr.push(nowMs);
    hits.set(key, arr);
    if (hits.size > 5000) hits.clear();
    return true;
  };

  const emitAdmin = (event, payload) => {
    try { if (io) io.to('admin').emit(event, payload); } catch (_) {}
  };

  // ── AGENT ────────────────────────────────────────────────
  // POST /api/agent/support/cases
  router.post('/api/agent/support/cases', agentAuth, wrap(async (req, res) => {
    const b = req.body || {};
    const out = await service.createCase({
      text: b.text || b.message,
      orderId: b.orderId,
      module: b.module,
      customerId: b.customerId,
      evidenceUrls: b.evidenceUrls || b.images || [],
      claimedItemValue: b.claimedItemValue,
      source: b.source || 'agent',
      actor: 'agent',
    });
    emitAdmin('supportCase', { caseId: out.caseId, issueType: out.issueType, severity: out.severity, status: out.status });
    res.json({ success: true, data: out });
  }));

  // GET /api/agent/support/cases?status=&module=&orderId=&limit=
  // (admin desktop xem bằng phiên đăng nhập admin — adminOrAgent)
  router.get('/api/agent/support/cases', adminOrAgent, wrap(async (req, res) => {
    const filter = {};
    for (const k of ['status', 'module', 'issueType', 'orderId', 'caseId']) {
      if (req.query[k]) filter[k] = req.query[k];
    }
    const limit = Math.min(200, Number(req.query.limit) || 50);
    const data = await repos.listCases(filter, { limit, skip: Number(req.query.skip) || 0 });
    const total = await repos.countCases(filter);
    res.json({ success: true, data, total });
  }));

  // GET /api/agent/support/cases/:id (kèm nhật ký xử lý cho admin xem)
  router.get('/api/agent/support/cases/:id', adminOrAgent, wrap(async (req, res) => {
    const row = await repos.getCase(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: 'Không tìm thấy case' });
    const events = typeof repos.listEvents === 'function'
      ? await repos.listEvents(req.params.id).catch(() => [])
      : [];
    res.json({ success: true, data: { ...(row.toObject ? row.toObject() : row), events } });
  }));

  // POST /api/agent/support/cases/:id/decide  { action: approve|reject|modify, note, refundAmount, deductionAmount }
  router.post('/api/agent/support/cases/:id/decide', adminOrAgent, wrap(async (req, res) => {
    const b = req.body || {};
    const action = String(b.action || 'approve');
    if (!['approve', 'reject', 'modify', 'escalate'].includes(action)) {
      return res.status(400).json({ success: false, message: 'action không hợp lệ' });
    }
    const override = (action === 'modify' || b.refundAmount != null)
      ? { refundAmount: b.refundAmount, deductionAmount: b.deductionAmount, refundRoute: b.refundRoute }
      : null;
    const out = await service.adminDecide({
      caseId: req.params.id, action, note: b.note || '',
      by: b.by || (req.session && (req.session.adminName || req.session.adminId)) || 'admin',
      override,
    });
    emitAdmin('supportCaseDecided', { caseId: req.params.id, action });
    res.json({ success: true, data: out });
  }));

  // POST /api/agent/support/cases/:id/respond  (agent ghi nhận phản hồi đối tác)
  router.post('/api/agent/support/cases/:id/respond', agentAuth, wrap(async (req, res) => {
    const b = req.body || {};
    const out = await service.partnerRespond({
      caseId: req.params.id, text: b.text, evidenceUrls: b.evidenceUrls || [], by: b.by || 'partner',
    });
    res.json({ success: true, data: out });
  }));

  // POST /api/agent/support/tick  (cron gọi: hết hạn phản hồi, quá SLA, mở lại tạm ngưng)
  router.post('/api/agent/support/tick', agentAuth, wrap(async (req, res) => {
    const out = await service.tick();
    if (out.overdue.length) emitAdmin('supportCaseSlaOverdue', { caseIds: out.overdue });
    res.json({ success: true, data: out });
  }));

  // GET /api/agent/support/stats
  router.get('/api/agent/support/stats', adminOrAgent, wrap(async (req, res) => {
    const [open, awaiting, escalated, pending, resolved] = await Promise.all([
      repos.countCases({ status: { $in: ['awaiting_partner', 'auto_applied', 'pending_approval', 'escalated'] } }),
      repos.countCases({ status: 'awaiting_partner' }),
      repos.countCases({ status: 'escalated' }),
      repos.countCases({ status: 'pending_approval' }),
      repos.countCases({ status: 'resolved' }),
    ]);
    res.json({ success: true, data: { open, awaitingPartner: awaiting, escalated, pendingApproval: pending, resolved } });
  }));

  // ── KHÁCH ────────────────────────────────────────────────
  // POST /api/support/cases  { orderId, text, evidenceUrls, claimedItemValue }
  router.post('/api/support/cases', wrap(async (req, res) => {
    const b = req.body || {};
    const customerId = req.session && req.session.userId;
    if (!customerId) return res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    if (!allow('case:' + customerId)) {
      return res.status(429).json({ success: false, message: 'Bạn gửi khiếu nại quá nhiều lần. Vui lòng thử lại sau ít phút.' });
    }
    const out = await service.createCase({
      text: b.text || b.message,
      orderId: b.orderId,
      module: b.module,
      customerId,
      evidenceUrls: b.evidenceUrls || b.images || [],
      claimedItemValue: b.claimedItemValue,
      source: 'app',
      actor: 'customer',
    });
    emitAdmin('supportCase', { caseId: out.caseId, issueType: out.issueType, severity: out.severity, status: out.status });
    res.json({
      success: true,
      data: {
        caseId: out.caseId,
        status: out.status,
        issueType: out.issueType,
        message: (out.aiDraftReply || (out.decision && out.decision.customerMessage) || ''),
        refundAmount: out.refund && out.refund.amount || 0,
        resolveBy: out.resolveBy,
      },
    });
  }));

  // GET /api/support/cases/my
  router.get('/api/support/cases/my', wrap(async (req, res) => {
    const customerId = req.session && req.session.userId;
    if (!customerId) return res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    const data = await repos.listCases({ customerId }, { limit: 50 });
    res.json({ success: true, data });
  }));

  // ── ĐỐI TÁC ──────────────────────────────────────────────
  // GET /api/partner/support/cases  (đối tác / người làm xem khiếu nại của mình)
  router.get('/api/partner/support/cases', wrap(async (req, res) => {
    const ownerId = (req.session && (req.session.partnerId || req.session.shipperId)) || null;
    if (!ownerId) return res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    const data = await repos.listCases({ partnerId: ownerId }, { limit: 50 });
    res.json({ success: true, data });
  }));

  // GET /api/partner/support/cases/:id (đối tác/shipper xem chi tiết case của mình)
  router.get('/api/partner/support/cases/:id', wrap(async (req, res) => {
    const ownerId = (req.session && (req.session.partnerId || req.session.shipperId)) || null;
    if (!ownerId) return res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    const row = await repos.getCase(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: 'Không tìm thấy case' });
    if (String(row.partnerId) !== String(ownerId) && String(row.shipperId) !== String(ownerId)) {
      return res.status(403).json({ success: false, message: 'Case này không thuộc tài khoản của bạn' });
    }
    res.json({ success: true, data: row });
  }));

  // POST /api/partner/support/cases/:id/respond  { text, evidenceUrls }
  router.post('/api/partner/support/cases/:id/respond', wrap(async (req, res) => {
    const ownerId = (req.session && (req.session.partnerId || req.session.shipperId)) || null;
    if (!ownerId) return res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
    const row = await repos.getCase(req.params.id);
    if (!row) return res.status(404).json({ success: false, message: 'Không tìm thấy case' });
    // Chấp nhận cả shipper của đơn (đối tác giao hàng cũng có quyền giải trình
    // — trước đây chỉ so partnerId khiến shipper không nộp giải trình được).
    if (String(row.partnerId) !== String(ownerId) && String(row.shipperId) !== String(ownerId)) {
      return res.status(403).json({ success: false, message: 'Case này không thuộc tài khoản của bạn' });
    }
    const b = req.body || {};
    const out = await service.partnerRespond({
      caseId: req.params.id, text: b.text, evidenceUrls: b.evidenceUrls || [], by: 'partner',
    });
    emitAdmin('supportCaseEscalated', { caseId: req.params.id, reason: 'partner_evidence' });
    res.json({ success: true, data: out });
  }));

  return router;
}

module.exports = { createRoutes };
