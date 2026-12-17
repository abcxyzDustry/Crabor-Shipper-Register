'use strict';
/**
 * CRABOR SUPPORT AGENT - điểm cài đặt.
 *
 * CÁCH DÙNG (một dòng trong server.js, ngay sau khối server-coco-patch):
 *
 *   require('./agent-support')(app, io, {
 *     mongoose,
 *     models: { Order, LaundryOrder, CleaningOrder, User, Shipper,
 *               FoodPartner, GiatLa, GiupViec, ChinaShop, SupportTicket },
 *     notifyUser, walletCredit, walletDebit,
 *   });
 *
 * Không sửa gì khác trong server.js.
 */

const config = require('./config');
const { build } = require('./models');
const { createMongoRepos } = require('./repos');
const { createService } = require('./service');
const { createRoutes } = require('./routes');

module.exports = function installSupportAgent(app, io, deps = {}) {
  const mongoose = deps.mongoose || require('mongoose');
  const { notifyUser, walletCredit, walletDebit } = deps;

  if (!notifyUser || !walletCredit || !walletDebit) {
    throw new Error('Support Agent cần notifyUser, walletCredit, walletDebit từ server.js');
  }

  const own = build(mongoose);
  const models = {
    ...own,
    Order: deps.models && deps.models.Order,
    LaundryOrder: deps.models && deps.models.LaundryOrder,
    CleaningOrder: deps.models && deps.models.CleaningOrder,
    User: deps.models && deps.models.User,
    Shipper: deps.models && deps.models.Shipper,
    FoodPartner: deps.models && deps.models.FoodPartner,
    GiatLa: deps.models && deps.models.GiatLa,
    GiupViec: deps.models && deps.models.GiupViec,
    ChinaShop: deps.models && deps.models.ChinaShop,
    SupportTicket: deps.models && deps.models.SupportTicket,
    BNPLTx: deps.models && deps.models.BNPLTx,
    BNPLInvoice: deps.models && deps.models.BNPLInvoice,
  };

  const repos = createMongoRepos({ mongoose, models, notifyUser, walletCredit, walletDebit });
  const service = createService({ repos, config });

  app.use(createRoutes({ service, repos, config, io }));

  // Cron nội bộ: quét case hết hạn phản hồi / quá SLA / mở lại tạm ngưng
  if (config.tickMinutes > 0) {
    try {
      const cron = require('node-cron');
      cron.schedule(`*/${config.tickMinutes} * * * *`, async () => {
        try {
          const out = await service.tick();
          const n = out.expired.length + out.overdue.length + out.restored.length;
          if (n > 0) {
            console.log(`[SupportAgent] tick: ${out.expired.length} hết hạn phản hồi, ${out.overdue.length} quá SLA, ${out.restored.length} mở lại`);
            if (io && out.overdue.length) io.to('admin').emit('supportCaseSlaOverdue', { caseIds: out.overdue });
          }
        } catch (e) { console.error('[SupportAgent] tick lỗi:', e.message); }
      });
      console.log(`[SupportAgent] cron quét case mỗi ${config.tickMinutes} phút`);
    } catch (e) {
      console.warn('[SupportAgent] không đăng ký được cron (node-cron?):', e.message);
    }
  }

  /**
   * Cầu nối cho luồng cũ POST /api/support/order: trước đây Coco AI (Groq) tự phán
   * quyết rồi cảnh cáo tài khoản. Nay hồ sơ được đưa cho Support Agent (Claude)
   * quyết định theo điều khoản, Coco chỉ còn là chatbot.
   * Trả về dữ liệu gọn để route cũ hiển thị cho khách.
   */
  async function handleOrderComplaint(input = {}) {
    const out = await service.createCase({
      orderId: input.orderId,
      text: input.text,
      customerId: input.customerId,
      evidenceUrls: input.evidenceUrls || [],
      claimedItemValue: input.claimedItemValue,
      mirrorToSupportTicket: input.mirrorToSupportTicket,
      source: input.source || 'app',
      actor: 'agent',
    });
    const d = out.decision || {};
    return {
      caseId: out.caseId,
      issueType: out.issueType,
      issueLabel: d.issueLabel || out.issueType,
      status: out.status,
      refund: out.refund,
      deduction: out.deduction,
      penalty: out.penalty,
      decisionBy: d.by || 'engine',
      reasoning: d.reasoning || '',
      citations: (d.citations || []).map((c) => ({ ref: c.ref, doc: c.doc })),
      customerReply: out.aiDraftReply,
      guardNotes: d.guardNotes || [],
    };
  }

  // Cho các route khác trong server.js dùng lại
  if (app && app.locals) app.locals.supportAgent = { service, repos, config, handleOrderComplaint };

  const decider = config.useAgentDecider ? 'Superagent (Claude)' : 'bộ luật nội bộ (chưa cấu hình SUPERAGENT_API_KEY)';
  console.log('[SupportAgent] sẵn sàng: /api/support/cases, /api/partner/support/cases, /api/agent/support/*');
  console.log('[SupportAgent] bộ quyết định khiếu nại: ' + decider + ' — Coco AI chỉ làm chatbot');
  return { service, repos, config, handleOrderComplaint };
};
