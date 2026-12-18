'use strict';
/**
 * SERVICE - luồng xử lý khiếu nại tự động.
 *
 * Nguyên tắc an toàn (quan trọng hơn tính "tự động"):
 *  1. Không có căn cứ điều khoản -> không tự quyết.
 *  2. Không có bằng chứng mà quy định yêu cầu bằng chứng -> chờ đối tác/khách.
 *  3. Quá ngưỡng tiền -> lập quyết định nhưng chờ admin duyệt.
 *  4. Mỗi đơn tối đa 2 case, mỗi loại khiếu nại chỉ 1 case đang mở (chống trùng).
 *  5. Mọi bước đều ghi event để đối soát.
 */

const { classify } = require('./classify');
const { decide, addWorkingDays, orderValues } = require('./engine');
const { ISSUE_LABELS } = require('./policy-book');
const { createAgentDecider } = require('./agent-bridge');
const { validateDecision } = require('./validate-decision');

const TERMINAL = ['resolved', 'rejected', 'closed'];
const OPEN_STATUSES = ['awaiting_partner', 'applying', 'auto_applied', 'pending_approval', 'escalated'];

function createService({ repos, config, clock = () => new Date(), logger = console, fetchImpl = null, agentDecider = null }) {
  // Bộ quyết định: Superagent (Claude) là chính; bộ luật nội bộ dựng khung an toàn
  // và là phương án dự phòng khi không gọi được agent.
  const askAgent = agentDecider || createAgentDecider({ config, fetchImpl, logger });

  /**
   * Ra quyết định cho một hồ sơ.
   * 1. Bộ luật nội bộ dựng khung: giá trị đơn, hạn khiếu nại, trần tiền, mức mặc định.
   * 2. Agent đọc hồ sơ + điều khoản rồi tự luận quyết định.
   * 3. validate-decision kẹp lại theo luật, trả quyết định cuối.
   */
  async function resolveDecision(ctx) {
    const fallback = decide({
      order: ctx.order || {},
      party: ctx.party ? ctx.party.doc : null,
      classification: ctx.cls,
      complaint: ctx.complaint,
      config,
      repeatCount: ctx.repeatCount || 0,
      now: ctx.at,
    });
    fallback.by = 'engine';

    if (!config.useAgentDecider) return { decision: fallback, agentError: null, agentMs: 0 };

    const out = await askAgent({
      order: ctx.order || {},
      module: ctx.module,
      text: ctx.complaint.text,
      cls: ctx.cls,
      party: ctx.party,
      repeatCount: ctx.repeatCount || 0,
      hasEvidence: ctx.complaint.hasEvidence,
      evidenceUrls: ctx.complaint.evidenceUrls,
      claimedItemValue: ctx.complaint.claimedItemValue,
      orderValues: orderValues(ctx.order || {}),
      workingDaysOld: fallback.workingDaysOld,
      partnerText: ctx.partnerText || '',
    });

    if (!out || !out.decision) {
      if (!config.agent.fallbackToEngine) {
        throw new HttpError(503, 'Bộ phận xử lý khiếu nại đang bận, vui lòng thử lại sau ít phút');
      }
      const err = (out && out.error) || 'không có quyết định';
      return { decision: { ...fallback, by: 'engine', agentError: err }, agentError: err, agentMs: (out && out.ms) || 0 };
    }

    const final = validateDecision(out.decision, {
      fallback,
      module: ctx.module,
      config,
      hasEvidence: ctx.complaint.hasEvidence,
      withinWindow: fallback.withinWindow,
      workingDaysOld: fallback.workingDaysOld,
      orderCap: orderValues(ctx.order || {}).total,
      afterPartnerResponse: ctx.afterPartnerResponse === true,
    });
    return { decision: final, agentError: null, agentMs: out.ms };
  }
  const now = () => clock();

  // ── 1. TẠO CASE ────────────────────────────────────────────
  async function createCase(input) {
    const at = now();
    const text = String(input.text || '').trim();
    if (!text) throw new HttpError(400, 'Thiếu nội dung khiếu nại');
    if (text.length > 2000) throw new HttpError(400, 'Nội dung quá dài (tối đa 2000 ký tự)');

    const found = await repos.findOrder({ orderId: input.orderId, module: input.module });
    const order = found ? found.order : null;
    const module = (found && found.module) || input.module || 'food';
    if (input.orderId && !order) throw new HttpError(404, 'Không tìm thấy đơn hàng');

    // Chủ đơn: khách chỉ khiếu nại đơn của mình
    if (order && input.customerId && String(order.customerId || order.userId || '') !== String(input.customerId)) {
      throw new HttpError(403, 'Đơn hàng không thuộc về tài khoản của bạn');
    }


    const cls = classify({
      text,
      order: { ...(order || {}), module },
      hasEvidence: Array.isArray(input.evidenceUrls) && input.evidenceUrls.length > 0,
      evidenceUrls: input.evidenceUrls,
    });

    // Chống trùng: mỗi đơn chỉ 1 case đang mở, và tối đa 2 case/đơn
    if (order && order.orderId) {
      const openCount = await repos.countCases({ orderId: order.orderId, status: { $in: OPEN_STATUSES } });
      if (openCount > 0) throw new HttpError(409, 'Đơn này đang có khiếu nại được xử lý, vui lòng chờ kết quả');
      const total = await repos.countCases({ orderId: order.orderId });
      if (total >= config.maxCasesPerOrder) {
        throw new HttpError(409, `Đơn này đã gửi hỗ trợ ${total} lần, vui lòng liên hệ hotline nếu cần thêm`);
      }
    }

    const party = await repos.findParty({
      module,
      partnerId: order && order.partnerId,
      shipperId: order && (order.shipperId || order.shipperReturnId),
    });

    const since = new Date(at.getTime() - config.repeatWindowDays * 86400e3);
    const repeatCount = party && party.doc
      ? await repos.countRecentCases({ ownerId: party.doc._id, since })
      : 0;

    const { decision, agentError, agentMs } = await resolveDecision({
      order: order || {},
      module,
      party,
      cls,
      complaint: {
        text,
        hasEvidence: cls.hasEvidence,
        evidenceUrls: input.evidenceUrls || [],
        claimedItemValue: input.claimedItemValue,
      },
      repeatCount,
      at,
    });

    const caseId = 'CASE-' + at.getTime().toString(36).toUpperCase()
      + Math.random().toString(36).slice(2, 6).toUpperCase();

    let status;
    if (decision.autoApply) status = 'auto_applied';
    else if (decision.escalate) status = 'escalated';
    else if (decision.needPartnerResponse) status = 'awaiting_partner';
    else status = 'pending_approval';
    // Case nghiêm trọng vẫn được xử lý ngay cho khách nhưng cần người xem lại
    const needsReview = !!decision.escalate;

    const partnerDeadline = decision.needPartnerResponse
      ? new Date(at.getTime() + decision.partnerWindowHours * 3600e3)
      : null;

    const row = await repos.saveCase({
      caseId,
      module,
      issueType: decision.issueType,
      severity: decision.severity,
      confidence: decision.confidence,
      orderId: order ? order.orderId : (input.orderId || ''),
      orderRef: order ? order._id : null,
      customerId: (order && order.customerId) || input.customerId || null,
      partnerId: party ? party.doc._id : (order && order.partnerId) || null,
      partnerType: party ? party.type : null,
      shipperId: (order && order.shipperId) || null,
      text,
      evidenceUrls: input.evidenceUrls || [],
      hasEvidence: cls.hasEvidence,
      claimedItemValue: Number(input.claimedItemValue) || 0,
      classification: { matches: cls.matches, escalateReasons: cls.escalateReasons, module },
      decision: {
        liableParty: decision.liableParty,
        refund: decision.refund,
        deduction: decision.deduction,
        penalty: decision.penalty,
        flags: decision.flags,
        citations: decision.citations,
        withinWindow: decision.withinWindow,
        workingDaysOld: decision.workingDaysOld,
        autoApply: decision.autoApply,
        customerPenalty: decision.customerPenalty || { action: 'none', days: 0 },
        by: decision.by || 'engine',
        reasoning: decision.reasoning || '',
        guardNotes: decision.guardNotes || [],
        agentMs: agentMs || 0,
        agentError: agentError || null,
      },
      status,
      refund: { amount: decision.refund.amount, route: decision.refund.route, status: decision.refund.amount > 0 ? 'pending' : 'none' },
      deduction: { from: decision.deduction.from, amount: decision.deduction.amount, status: 'none' },
      penalty: { level: decision.penalty.level, applied: false, note: decision.penalty.label, fineAmount: decision.penalty.fineAmount || 0 },
      customerPenalty: decision.customerPenalty || { action: 'none', days: 0 },
      receivedAt: at,
      partnerDeadline,
      confirmBy: decision.confirmBy,
      resolveBy: decision.resolveBy,
      source: input.source || 'app',
      aiDraftReply: decision.customerMessage,
      needsReview,
    });

    await repos.addEvent({
      caseId, type: 'created', actor: input.actor || 'agent',
      message: `Tiếp nhận khiếu nại: ${decision.issueType} (${decision.confidence})`,
      meta: { matches: cls.matches, escalateReasons: cls.escalateReasons }, at,
    });
    await repos.addEvent({
      caseId, type: 'decided', actor: 'agent',
      message: `${decision.by === 'agent' ? 'Agent quyết định' : 'Bộ luật nội bộ quyết định (dự phòng)'}: `
        + `${decision.liableParty} chịu trách nhiệm, hoàn ${decision.refund.amount}đ, ${decision.penalty.label}`
        + (decision.reasoning ? ` | ${decision.reasoning.slice(0, 300)}` : ''),
      meta: {
        by: decision.by || 'engine',
        flags: decision.flags,
        guardNotes: decision.guardNotes || [],
        citations: decision.citations.map((c) => c.id),
        agentError: agentError || undefined,
        agentMs: agentMs || undefined,
      }, at,
    });

    // Ticket gương để admin thấy trong màn hình hỗ trợ cũ. Luồng cũ
    // POST /api/support/order đã tự tạo ticket nên tắt mirror để tránh trùng.
    if (input.mirrorToSupportTicket !== undefined ? input.mirrorToSupportTicket : config.mirrorToSupportTicket) {
      const ticket = await repos.createSupportTicket({
        userId: (order && order.customerId) || input.customerId || null,
        role: 'customer',
        orderId: row.orderId,
        type: 'complaint',
        category: decision.issueType,
        message: `[${caseId}] ${text}`.slice(0, 1000),
        priority: decision.severity === 'critical' ? 'urgent' : decision.severity === 'high' ? 'high' : 'medium',
        aiReply: decision.customerMessage,
        status: decision.escalate ? 'in_progress' : 'open',
      });
      if (ticket && ticket._id) await repos.updateCase(caseId, { supportTicketId: ticket._id });
    }

    // Thông báo đối tác (push app đối tác) + khách.
    // Case tự áp dụng thì khách chỉ nhận 1 thông báo kết quả (tránh bắn 2 lần).
    await notifyPartner(row, decision, at);
    if (!decision.autoApply) await notifyCustomer(row, decision, at);

    // Tự áp dụng ngay nếu đủ căn cứ
    if (status === 'auto_applied') {
      const applied = await applyDecision({ caseId, actor: 'agent', reason: 'auto' });
      const fresh = (await repos.getCase(caseId)) || row;
      return { ...(fresh.toObject ? fresh.toObject() : fresh), decision, result: applied.result };
    }

    const plain = row.toObject ? row.toObject() : row;
    return { ...plain, decision };
  }

  // ── 2. ÁP DỤNG QUYẾT ĐỊNH ─────────────────────────────────
  async function applyDecision({ caseId, actor = 'agent', reason = 'manual', override = null }) {
    const at = now();
    let row = await repos.getCase(caseId);
    if (!row) throw new HttpError(404, 'Không tìm thấy case');
    if (TERMINAL.includes(row.status)) {
      return { case: row, skipped: 'case_da_dong' };
    }

    // Claim nguyên tử: chỉ một luồng được thi hành tiền trên case này. Luồng
    // thứ hai (admin bấm duyệt trùng, tick chạy song song...) nhận null thì
    // dừng ngay, không hoàn/khấu trừ lần hai. Case kẹt ở 'applying' quá 5
    // phút được nhận lại; các bước tiền đã ghi xong ở lượt trước sẽ được bỏ
    // qua ở 2a/2b/2c bên dưới.
    if (typeof repos.claimCase === 'function') {
      const claimed = await repos.claimCase(caseId, { at, actor });
      if (!claimed) {
        return { case: (await repos.getCase(caseId)) || row, skipped: 'dang_ap_dung' };
      }
      row = claimed;
    }

    // Kẹp tiền theo trần tuyệt đối + giá trị đơn gốc (đọc lại từ DB, không tin
    // số override của admin/agent gửi lên). Áp dụng cho cả số đã chốt ở case
    // lẫn override: khấu trừ không vượt khoản hoàn khi có phát sinh hoàn.
    let orderTotal = 0;
    try {
      const found = repos.findOrder ? await repos.findOrder({ orderId: row.orderId, module: row.module }) : null;
      if (found && found.order) orderTotal = orderValues(found.order).total;
    } catch (_) { /* không đọc được đơn thì chỉ kẹp theo trần tuyệt đối */ }
    const absMax = Number(config.absoluteMaxRefund) || 0;
    const hardCap = Math.min(absMax > 0 ? absMax : Infinity, orderTotal > 0 ? orderTotal : Infinity);
    const clampMoney = (v) => {
      const n = Math.round(Number(v));
      if (!Number.isFinite(n) || n <= 0) return 0;
      return Number.isFinite(hardCap) ? Math.min(n, hardCap) : n;
    };

    const refundAmount = clampMoney(override && override.refundAmount != null
      ? override.refundAmount
      : row.refund && row.refund.amount);
    const refundRoute = (override && override.refundRoute) || (row.refund && row.refund.route) || 'none';
    let deductionAmount = clampMoney(override && override.deductionAmount != null
      ? override.deductionAmount
      : row.deduction && row.deduction.amount);
    if (refundAmount > 0 && deductionAmount > refundAmount) deductionAmount = refundAmount;
    const deductionFrom = (row.deduction && row.deduction.from) || null;

    // Chủ thể chịu khấu trừ / xử lý: nếu lỗi thuộc shipper thì trừ đúng shipper
    // của đơn, không trừ nhầm quán (đơn đồ ăn có cả partnerId và shipperId).
    const liableOwner = (() => {
      if (deductionFrom === 'shipper') {
        const id = row.shipperId || (row.partnerType === 'shipper' ? row.partnerId : null);
        return id ? { id, type: 'shipper' } : null;
      }
      if (deductionFrom === 'partner') {
        return row.partnerId ? { id: row.partnerId, type: 'partner' } : null;
      }
      return null;
    })();

    const result = { refund: null, deduction: null, penalty: null };

    // 2a. Hoàn tiền cho khách (bỏ qua nếu lượt thi hành trước đã ghi nhận xong)
    if (refundAmount > 0 && row.customerId) {
      const prevRefundStatus = row.refund && row.refund.status;
      if (prevRefundStatus === 'credited') {
        result.refund = { status: 'credited', amount: Number(row.refund.amount) || refundAmount, skipped: true };
      } else if (prevRefundStatus === 'reversed') {
        result.refund = { status: 'reversed', amount: refundAmount, skipped: true };
      } else if (prevRefundStatus === 'manual_required' && refundRoute !== 'wallet') {
        result.refund = { status: 'manual_required', amount: refundAmount, skipped: true };
      } else if (refundRoute === 'wallet') {
        try {
          await repos.creditWallet({
            ownerId: row.customerId, ownerType: 'user', amount: refundAmount,
            ref: row.orderId || caseId,
            note: `Hoàn tiền khiếu nại ${caseId} (${row.issueType})`,
          });
          result.refund = { status: 'credited', amount: refundAmount };
          await repos.updateCase(caseId, { 'refund.status': 'credited', 'refund.txRef': caseId });
          await repos.addEvent({ caseId, type: 'refunded', actor, message: `Đã hoàn ${refundAmount}đ vào ví CRABOR`, meta: { route: 'wallet' }, at });
        } catch (e) {
          result.refund = { status: 'failed', error: e.message };
          await repos.updateCase(caseId, { 'refund.status': 'failed', 'refund.note': e.message });
          await repos.addEvent({ caseId, type: 'error', actor: 'system', message: 'Hoàn ví lỗi: ' + e.message, at });
        }
      } else if (refundRoute === 'none') {
        result.refund = { status: 'none', reason: 'cod_chua_thu_tien' };
        await repos.updateCase(caseId, { 'refund.status': 'none', 'refund.note': 'Đơn COD chưa thu tiền, không phát sinh khoản hoàn (PL-VIII-3)' });
      } else if (refundRoute === 'bnpl') {
        // Ví Trả Sau: tự gỡ khỏi hóa đơn (pending giảm/xóa; billed chưa trả
        // trừ khỏi hóa đơn). Phần hóa đơn đã trả rồi mới lập lệnh hoàn tay.
        let reversed = 0;
        try {
          const rev = await repos.reverseBnplRefund({ customerId: row.customerId, orderId: row.orderId, amount: refundAmount, caseId });
          reversed = rev && rev.reversed ? Number(rev.reversed) : 0;
        } catch (e) {
          result.refund = { status: 'failed', error: e.message };
          await repos.updateCase(caseId, { 'refund.status': 'failed', 'refund.note': e.message });
          await repos.addEvent({ caseId, type: 'error', actor: 'system', message: 'Gỡ Ví Trả Sau lỗi: ' + e.message, at });
        }
        if (!result.refund) {
          if (reversed >= refundAmount) {
            result.refund = { status: 'reversed', amount: refundAmount };
            await repos.updateCase(caseId, { 'refund.status': 'reversed', 'refund.txRef': caseId });
            await repos.addEvent({ caseId, type: 'refunded', actor, message: `Đã gỡ ${refundAmount}đ khỏi Ví Trả Sau của khách`, meta: { route: 'bnpl' }, at });
          } else {
            const remain = Math.max(0, refundAmount - reversed);
            const rec = await repos.createRefund({
              caseId, orderId: row.orderId, customerId: row.customerId,
              amount: remain, method: 'bnpl',
              status: 'pending_transfer',
              note: `Hoàn phần chưa gỡ được qua Ví Trả Sau của khiếu nại ${caseId} (${row.issueType})`,
            });
            result.refund = { status: 'manual_required', amount: remain, reversedAmount: reversed, refundId: rec && rec._id };
            await repos.updateCase(caseId, {
              'refund.status': 'manual_required',
              'refund.txRef': rec && rec._id ? String(rec._id) : caseId,
            });
            await repos.addEvent({
              caseId, type: 'refunded', actor,
              message: `Đã gỡ ${reversed}đ khỏi Ví Trả Sau; lập lệnh hoàn tay ${remain}đ còn lại`,
              meta: { route: 'bnpl', reversed }, at,
            });
          }
        }
      } else {
        // MoMo / PayOS / SePay / chuyển khoản: hoàn về đúng phương thức ban đầu (thủ công)
        const rec = await repos.createRefund({
          caseId, orderId: row.orderId, customerId: row.customerId,
          amount: refundAmount, method: refundRoute,
          status: 'pending_transfer',
          note: `Hoàn về phương thức ban đầu theo PL-VIII-3 (${row.issueType})`,
        });
        result.refund = { status: 'manual_required', amount: refundAmount, refundId: rec && rec._id };
        await repos.updateCase(caseId, {
          'refund.status': 'manual_required',
          'refund.txRef': rec && rec._id ? String(rec._id) : caseId,
        });
        await repos.addEvent({
          caseId, type: 'refunded', actor,
          message: `Lập lệnh hoàn ${refundAmount}đ về ${refundRoute}, chờ kế toán chuyển`,
          meta: { route: refundRoute }, at,
        });
      }
    }

    // 2b. Khấu trừ bên chịu trách nhiệm (DT-7.2, DT-7.3)
    //     Bỏ qua nếu lượt trước đã trừ ví hoặc đã ghi nợ bảng kê.
    if (deductionAmount > 0 && liableOwner && row.deduction
      && (row.deduction.status === 'debited' || row.deduction.status === 'pending_statement')) {
      result.deduction = {
        status: row.deduction.status,
        amount: Number(row.deduction.amount) || deductionAmount,
        skipped: true,
      };
    } else if (deductionAmount > 0 && liableOwner) {
      const ownerType = liableOwner.type;
      // Điều 7.2: đối tác bồi hoàn sau khi CRABOR đã chi tiền cho khách. Vì vậy chỉ
      // trừ ví ngay khi khoản hoàn đã thực sự vào ví khách (route wallet), hoặc khi
      // không phát sinh khoản hoàn (COD chưa thu tiền: chỉ mất phần doanh thu).
      const refundSettled = !!(result.refund && (result.refund.status === 'credited' || result.refund.status === 'reversed'));
      const noRefundDue = refundAmount === 0;
      try {
        const balance = await repos.getWalletBalance({ ownerId: liableOwner.id, ownerType });
        if (balance >= deductionAmount && (refundSettled || noRefundDue)) {
          await repos.debitWallet({
            ownerId: liableOwner.id, ownerType, amount: deductionAmount,
            ref: caseId, note: `Khấu trừ khiếu nại ${caseId} (${row.issueType})`,
          });
          result.deduction = { status: 'debited', amount: deductionAmount };
          await repos.updateCase(caseId, { 'deduction.status': 'debited', 'deduction.ref': caseId });
          await repos.addEvent({ caseId, type: 'deducted', actor, message: `Đã khấu trừ ${deductionAmount}đ từ ví ${ownerType}`, at });
        } else {
          const rec = await repos.createDeduction({
            caseId, ownerId: liableOwner.id, ownerType,
            amount: deductionAmount, status: 'pending',
            reason: `Khiếu nại ${row.issueType} đơn ${row.orderId}`,
            statementRef: 'STMT-' + at.toISOString().slice(0, 10),
          });
          result.deduction = { status: 'pending_statement', amount: deductionAmount, deductionId: rec && rec._id };
          await repos.updateCase(caseId, { 'deduction.status': 'pending_statement', 'deduction.ref': rec && rec._id ? String(rec._id) : caseId });
          const why = (refundSettled || noRefundDue)
            ? 'Ví không đủ'
            : 'Chờ chi xong khoản hoàn cho khách';
          await repos.addEvent({
            caseId, type: 'deducted', actor,
            message: `${why}: ghi nợ ${deductionAmount}đ vào bảng kê đối soát kế tiếp (DT-7.3)`, at,
          });
        }
      } catch (e) {
        result.deduction = { status: 'failed', error: e.message };
        await repos.updateCase(caseId, { 'deduction.status': 'failed' });
        await repos.addEvent({ caseId, type: 'error', actor: 'system', message: 'Khấu trừ lỗi: ' + e.message, at });
      }
    }

    // 2c. Mức xử lý vi phạm (có chốt an toàn)
    const wanted = (row.penalty && row.penalty.level) || 'none';
    let effective = wanted;
    const hasEvidence = !!row.hasEvidence || !!(row.evidenceUrls && row.evidenceUrls.length);
    const repeat = Number(row.decision && row.decision.penalty && row.decision.penalty.repeatCount || 0);
    if (wanted === 'suspend_review' && !hasEvidence && repeat < config.repeatSuspendAt) {
      // Không đủ bằng chứng để tạm ngưng ngay: hạ xuống cảnh cáo, chờ admin
      effective = 'warning';
      await repos.addEvent({
        caseId, type: 'escalated', actor: 'agent',
        message: 'Đề xuất tạm ngưng nhưng thiếu bằng chứng: hạ xuống cảnh cáo, chuyển admin xem xét', at,
      });
    }
    // Phạt gian dối khi giải quyết khiếu nại: mức đã chốt ở validate (8% giá trị đơn)
    const fineAmount = effective === 'fine_fraud'
      ? Math.max(0, Number(row.penalty && row.penalty.fineAmount) || 0)
      : 0;
    if (effective !== 'none' && liableOwner && row.penalty && row.penalty.applied) {
      result.penalty = { level: row.penalty.level || effective, applied: true, skipped: true, fineAmount };
    } else if (effective !== 'none' && liableOwner) {
      const restoreAt = effective === 'suspend_24h'
        ? new Date(at.getTime() + config.suspendHours * 3600e3) : null;
      try {
        await repos.applyPenalty({
          module: row.module,
          partyType: liableOwner.type,
          ownerId: liableOwner.id,
          level: effective,
          reason: `${row.issueType} (${caseId})`,
          hours: effective === 'suspend_24h' ? config.suspendHours : null,
          restoreAt,
          fineAmount,
          caseId,
        });
        result.penalty = { level: effective, applied: true, restoreAt, fineAmount };
        await repos.updateCase(caseId, {
          'penalty.level': effective, 'penalty.applied': true,
          'penalty.note': effective, 'penalty.restoreAt': restoreAt,
          'penalty.fineAmount': fineAmount,
        });
        await repos.addEvent({
          caseId, type: 'penalty', actor,
          message: fineAmount > 0 ? `Áp dụng: ${effective}, phạt ${fineAmount}đ (gian dối khiếu nại) - tạm dừng nhận đơn đến khi nộp đủ` : `Áp dụng: ${effective}`,
          meta: { restoreAt, fineAmount }, at,
        });
      } catch (e) {
        result.penalty = { level: effective, applied: false, error: e.message, fineAmount };
      }
    }

    // 2c2. Khách khiếu nại gian dối đã xác minh (PL-IX-4): chỉ khóa COD theo thời hạn tương xứng
    const custPen = row.customerPenalty && row.customerPenalty.action === 'block_cod'
      ? row.customerPenalty
      : (row.decision && row.decision.customerPenalty && row.decision.customerPenalty.action === 'block_cod'
        ? row.decision.customerPenalty : null);
    if (custPen && row.customerId && typeof repos.applyCustomerPenalty === 'function') {
      try {
        await repos.applyCustomerPenalty({
          customerId: row.customerId, days: Number(custPen.days) || Number(config.fraudBlockDays) || 30, caseId,
        });
        result.customerPenalty = { action: 'block_cod', days: Number(custPen.days) || 30, applied: true };
        await repos.addEvent({
          caseId, type: 'customer_penalized', actor,
          message: `Khách khiếu nại gian dối đã xác minh (PL-IX-4): tạm khóa COD ${result.customerPenalty.days} ngày (khiếu nại vẫn được tiếp nhận)`,
          at,
        });
      } catch (e) {
        result.customerPenalty = { action: 'block_cod', days: Number(custPen.days) || 30, applied: false, error: e.message };
      }
    }

    // 2d. Đóng case
    const patch = {
      status: 'resolved',
      resolvedAt: at,
      'decision.appliedAt': at,
      'decision.appliedBy': actor,
      'decision.applyReason': reason,
    };
    if (result.refund && result.refund.status === 'manual_required') patch['refund.status'] = 'manual_required';
    const updated = await repos.updateCase(caseId, patch);
    await repos.addEvent({
      caseId, type: 'resolved', actor,
      message: `Kết thúc: hoàn ${refundAmount}đ (${refundRoute}), khấu trừ ${deductionAmount}đ, xử lý ${effective}`,
      meta: { result }, at,
    });

    // Thông báo kết quả cho khách + đối tác
    const fresh = (await repos.getCase(caseId)) || row;
    await notifyResolved(fresh, result, at);

    return { case: updated || fresh, result };
  }

  // ── 3. ĐỐI TÁC PHẢN HỒI / GỬI BẰNG CHỨNG (DT-6.4) ─────────
  async function partnerRespond({ caseId, text, evidenceUrls = [], by = 'partner' }) {
    const at = now();
    const row = await repos.getCase(caseId);
    if (!row) throw new HttpError(404, 'Không tìm thấy case');
    if (TERMINAL.includes(row.status)) throw new HttpError(409, 'Case đã kết thúc, không thể phản hồi');
    if (row.status === 'applying') throw new HttpError(409, 'Case đang được xử lý kết quả, vui lòng chờ ít phút');

    await repos.updateCase(caseId, {
      partnerResponse: { text: String(text || '').slice(0, 2000), evidenceUrls, at, by },
      status: 'escalated',
    });
    await repos.addEvent({
      caseId, type: 'partner_responded', actor: 'partner',
      message: `Đối tác phản hồi (${evidenceUrls.length} ảnh): ${String(text || '').slice(0, 300)}`,
      meta: { evidenceUrls }, at,
    });

    // Có bằng chứng ảnh: đưa toàn bộ hồ sơ (gồm ảnh giải trình) cho agent
    // đánh giá lại và ra quyết định cuối (DT-6.4, Điều 6.5/7.4, Phần IX). Lỗi ở
    // bước này giữ nguyên trạng thái escalated để admin xử lý tay.
    if (evidenceUrls.length) {
      try {
        const cur = await repos.getCase(caseId);
        if (cur && !TERMINAL.includes(cur.status)) {
          const found = await repos.findOrder({ orderId: cur.orderId, module: cur.module });
          const party = await repos.findParty({
            module: cur.module, partnerId: cur.partnerId, shipperId: cur.shipperId,
          });
          const since = new Date(at.getTime() - config.repeatWindowDays * 86400e3);
          const repeatCount = cur.partnerId
            ? await repos.countRecentCases({ ownerId: cur.partnerId, since }) : 0;
          const cls = {
            issueType: cur.issueType, confidence: cur.confidence || 'medium', hasEvidence: true,
            matches: (cur.classification && cur.classification.matches) || [],
            escalateReasons: (cur.classification && cur.classification.escalateReasons) || [],
          };
          const { decision } = await resolveDecision({
            order: found ? found.order : {},
            module: cur.module,
            party,
            cls,
            complaint: {
              text: cur.text, hasEvidence: true, evidenceUrls,
              claimedItemValue: cur.claimedItemValue || 0,
            },
            repeatCount,
            at,
            partnerText: String(text || ''),
            afterPartnerResponse: true,
          });
          const mergedEvidence = [...new Set([...(cur.evidenceUrls || []), ...evidenceUrls])];
          const nextStatus = decision.autoApply ? 'auto_applied'
            : decision.escalate ? 'escalated' : 'pending_approval';
          await repos.updateCase(caseId, {
            evidenceUrls: mergedEvidence, hasEvidence: true,
            decision: {
              liableParty: decision.liableParty, refund: decision.refund,
              deduction: decision.deduction, penalty: decision.penalty,
              customerPenalty: decision.customerPenalty || { action: 'none', days: 0 },
              flags: decision.flags, citations: decision.citations,
              withinWindow: decision.withinWindow, workingDaysOld: decision.workingDaysOld,
              autoApply: decision.autoApply, by: decision.by || 'engine',
              reasoning: decision.reasoning || '', guardNotes: decision.guardNotes || [],
            },
            status: nextStatus,
            refund: {
              amount: decision.refund.amount, route: decision.refund.route,
              status: decision.refund.amount > 0 ? 'pending' : 'none',
            },
            deduction: {
              from: decision.deduction.from, amount: decision.deduction.amount, status: 'none',
            },
            penalty: {
              level: decision.penalty.level, applied: false, note: decision.penalty.label,
              fineAmount: decision.penalty.fineAmount || 0,
            },
            customerPenalty: decision.customerPenalty || { action: 'none', days: 0 },
            aiDraftReply: decision.customerMessage,
          });
          await repos.addEvent({
            caseId, type: 'decided', actor: 'agent',
            message: `Đánh giá lại sau giải trình kèm bằng chứng: ${decision.liableParty} chịu trách nhiệm, hoàn ${decision.refund.amount}đ`
              + (decision.penalty.fineAmount ? `, phạt ${decision.penalty.fineAmount}đ` : `, ${decision.penalty.label}`)
              + (decision.customerPenalty && decision.customerPenalty.action === 'block_cod' ? ', khóa COD khách gian dối' : ''),
            meta: { by: decision.by || 'engine', guardNotes: decision.guardNotes || [] }, at,
          });
          if (nextStatus === 'auto_applied') {
            await applyDecision({ caseId, actor: 'agent', reason: 'partner_evidence_review' });
          }
        }
      } catch (e) {
        logger.error('[SupportAgent] đánh giá lại bằng chứng giải trình lỗi', e.message);
      }
    }
    return repos.getCase(caseId);
  }

  // ── 4. ADMIN QUYẾT ────────────────────────────────────────
  async function adminDecide({ caseId, action, note = '', by = 'admin', override = null }) {
    const at = now();
    const row = await repos.getCase(caseId);
    if (!row) throw new HttpError(404, 'Không tìm thấy case');

    if (action === 'reject') {
      // Đóng case cũng phải tranh claim: nếu một luồng khác đang thi hành tiền
      // thì dừng, tránh rejected bị ghi đè thành resolved ở bước cuối.
      if (TERMINAL.includes(row.status)) return row;
      if (typeof repos.claimCase === 'function') {
        const claimed = await repos.claimCase(caseId, { at, actor: 'admin:' + by });
        if (!claimed) return (await repos.getCase(caseId)) || row;
      }
      await repos.updateCase(caseId, {
        status: 'rejected', resolvedAt: at,
        adminDecision: { by, action, note, at },
        'refund.status': 'none', 'deduction.status': 'none',
      });
      await repos.addEvent({ caseId, type: 'resolved', actor: 'admin', message: `Từ chối khiếu nại: ${note}`.slice(0, 500), at });
      const fresh = await repos.getCase(caseId);
      await notifyCustomer(fresh, {
        customerMessage: 'CRABOR đã kiểm tra lại đơn hàng và bằng chứng. Theo Chính sách hoàn tiền (Phần VIII), đơn đã được giao đúng mô tả và đúng chất lượng nên chưa có căn cứ hoàn tiền. Nếu bạn có thêm ảnh hoặc thông tin mới, vui lòng phản hồi trong ứng dụng để CRABOR xem xét lại.',
        refund: { amount: 0 },
      }, at);
      return fresh;
    }

    await repos.updateCase(caseId, { adminDecision: { by, action, note, at } });
    return applyDecision({ caseId, actor: 'admin:' + by, reason: 'admin_' + action, override });
  }

  // ── 5. CRON: hết hạn phản hồi, quá SLA, khôi phục tạm ngưng ──
  async function tick() {
    const at = now();
    const out = { expired: [], overdue: [], restored: [], retried: [] };

    // Case kẹt ở 'applying' (tiến trình chết giữa lúc thi hành tiền): nhận lại
    // và thi hành tiếp — các bước tiền đã xong được bỏ qua nên không trùng.
    if (typeof repos.findStaleApplyingCases === 'function') {
      const stale = await repos.findStaleApplyingCases(new Date(at.getTime() - 5 * 60e3));
      for (const row of stale || []) {
        try {
          await applyDecision({ caseId: row.caseId, actor: 'system', reason: 'retry_applying' });
          out.retried.push(row.caseId);
        } catch (e) { logger.error('[SupportAgent] nhận lại case applying lỗi', row.caseId, e.message); }
      }
    }

    const due = await repos.findDuePartnerCases(at);
    for (const row of due) {
      try {
        await repos.addEvent({
          caseId: row.caseId, type: 'partner_timeout', actor: 'system',
          message: `Đối tác không phản hồi trong ${config.partnerResponseHours}h, quyết định có hiệu lực (DT-6.4)`, at,
        });
        await applyDecision({ caseId: row.caseId, actor: 'agent', reason: 'partner_timeout' });
        out.expired.push(row.caseId);
      } catch (e) { logger.error('[SupportAgent] apply sau timeout lỗi', row.caseId, e.message); }
    }

    const overdue = await repos.findOverdueCases(at);
    for (const row of overdue) {
      await repos.updateCase(row.caseId, { slaOverdue: true });
      await repos.addEvent({
        caseId: row.caseId, type: 'sla_overdue', actor: 'system',
        message: `Quá hạn xử lý ${config.slaWorkingDays} ngày làm việc (DT-6.3), cần admin xử lý`, at,
      });
      out.overdue.push(row.caseId);
    }

    const restores = await repos.findPenaltyRestores(at);
    for (const row of restores) {
      try {
        await repos.restorePenalty({ partyType: row.partnerType || 'partner', ownerId: row.partnerId });
        await repos.updateCase(row.caseId, { 'penalty.applied': false, 'penalty.restoreAt': null });
        await repos.addEvent({ caseId: row.caseId, type: 'penalty_restored', actor: 'system', message: 'Hết thời hạn tạm ngưng, mở lại nhận đơn', at });
        out.restored.push(row.caseId);
      } catch (e) { logger.error('[SupportAgent] restore penalty lỗi', row.caseId, e.message); }
    }

    return out;
  }

  // ── Thông báo ─────────────────────────────────────────────
  async function notifyPartner(row, decision, at) {
    const targets = [];
    if (row.partnerId) {
      targets.push({ ownerType: row.partnerType === 'shipper' ? 'shipper' : 'partner', ownerId: row.partnerId });
    }
    // Lỗi thuộc shipper — hoặc hồ sơ đang trong cửa sổ giải trình 24h —
    // shipper của đơn cũng phải nhận thông báo để chuẩn bị giải trình
    // kèm ảnh lấy hàng/giao hàng (Điều 6.4), không chờ tới khi bị kết luận.
    if ((decision.liableParty === 'shipper' || decision.needPartnerResponse) && row.shipperId
      && String(row.shipperId) !== String(row.partnerId)) {
      targets.push({ ownerType: 'shipper', ownerId: row.shipperId });
    }
    if (!targets.length) return;
    const title = decision.severity === 'critical'
      ? 'Khiếu nại nghiêm trọng từ khách'
      : `Khiếu nại đơn ${row.orderId || ''} — cần giải trình trong 24 giờ`;
    const issueLabel = ISSUE_LABELS[row.issueType] || row.issueType;
    const citeRefs = ((decision.citations || row.decision && row.decision.citations || [])
      .map((c) => (typeof c === 'string' ? c : (c.ref || c.id))).filter(Boolean));
    const deadlineText = row.partnerDeadline
      ? new Date(row.partnerDeadline).toLocaleString('vi-VN')
      : `${decision.partnerWindowHours || 24} giờ`;
    for (const t of targets) {
      // Nội dung riêng cho từng bên: shipper chỉ thấy phần việc/phần tiền của
      // shipper, quán chỉ thấy phần của quán — tránh lẫn thông báo hai chiều.
      const isShipper = t.ownerType === 'shipper';
      const mineDeduction = decision.deduction && decision.deduction.amount > 0
        && decision.deduction.from === t.ownerType;
      const body = [
        `Lý do khiếu nại: ${issueLabel}.`,
        isShipper
          ? `Bạn là shipper của đơn này.${decision.needPartnerResponse ? ' Bạn có quyền giải trình kèm ảnh xác nhận lấy hàng và ảnh giao hàng trước khi kết luận có hiệu lực (Điều 6.4).' : ''}`
          : decision.partnerMessage,
        citeRefs.length ? `Căn cứ: ${citeRefs.join(', ')} (Thỏa thuận hợp tác Đối tác và Chính sách nền tảng).` : '',
        mineDeduction ? `Khấu trừ dự kiến từ ví của bạn: ${fmt(decision.deduction.amount)} (Điều 7.2, 7.3).` : '',
        decision.needPartnerResponse
          ? `Vui lòng giải trình trước ${deadlineText}: nộp giải trình kèm ảnh xác nhận lấy hàng và ảnh giao hàng thành công ngay trong ứng dụng.`
          : '',
      ].filter(Boolean).join(' ').slice(0, 500);
      try {
        await repos.notify({
          ownerType: t.ownerType, ownerId: t.ownerId, type: 'support_case',
          title, body, ref: row.caseId, refModule: row.module,
        });
        await repos.addEvent({ caseId: row.caseId, type: 'notified', actor: 'agent', message: `Đã push tới app ${t.ownerType}`, meta: { title }, at });
      } catch (e) {
        await repos.addEvent({ caseId: row.caseId, type: 'error', actor: 'system', message: 'Push đối tác lỗi: ' + e.message, at });
      }
    }
  }

  async function notifyCustomer(row, decision, at) {
    if (!row.customerId) return;
    const title = decision.refund && decision.refund.amount > 0
      ? 'CRABOR đã xử lý khiếu nại của bạn'
      : 'CRABOR đã ghi nhận khiếu nại';
    try {
      await repos.notify({
        ownerType: 'user', ownerId: row.customerId, type: 'support_case',
        title, body: String(decision.customerMessage || '').slice(0, 500),
        ref: row.caseId, refModule: row.module,
      });
    } catch (e) { /* push khách lỗi không chặn luồng */ }
  }

  async function notifyResolved(row, result, at) {
    const amount = result.refund && result.refund.amount || 0;

    // Câu cho KHÁCH: chỉ nói quyền lợi của khách
    const customerLines = [];
    if (amount > 0) {
      customerLines.push(result.refund.status === 'credited'
        ? `CRABOR đã hoàn ${fmt(amount)} vào ví CRABOR của bạn.`
        : `CRABOR đã lập lệnh hoàn ${fmt(amount)} về đúng phương thức thanh toán ban đầu, thời gian 5 đến 10 ngày làm việc theo Phần VIII Chính sách nền tảng.`);
    } else {
      customerLines.push('CRABOR đã xử lý xong khiếu nại của bạn.');
    }
    const customerSummary = customerLines.join(' ');

    // Câu cho từng bên chịu trách nhiệm: chỉ bên nào gánh khấu trừ/phạt mới
    // nhận dòng tiền đó — tránh lẫn thông báo của shipper sang quán và ngược lại.
    const label = ISSUE_LABELS[row.issueType] || row.issueType;
    const liable = row.decision && row.decision.liableParty;
    const buildPartySummary = (party) => {
      const lines = [`Đơn ${row.orderId || row.caseId}: khiếu nại "${label}" đã có kết luận.`];
      if (amount > 0) lines.push(`CRABOR đã hoàn ${fmt(amount)} cho khách.`);
      if (result.deduction && result.deduction.amount > 0 && row.deduction && row.deduction.from === party) {
        lines.push(result.deduction.status === 'debited'
          ? `Khoản ${fmt(result.deduction.amount)} đã khấu trừ vào ví của bạn (Điều 6.2, 7.2).`
          : `Khoản ${fmt(result.deduction.amount)} sẽ được cấn vào bảng kê đối soát kế tiếp (Điều 7.3).`);
      }
      if (result.penalty && result.penalty.applied && liable === party) {
        lines.push(`Mức xử lý: ${PENALTY_LABEL_VI[result.penalty.level] || result.penalty.level}.`);
      }
      if (result.penalty && result.penalty.fineAmount > 0 && liable === party) {
        lines.push(`Khoản phạt gian dối khi giải quyết khiếu nại ${fmt(result.penalty.fineAmount)}: tài khoản tạm dừng nhận đơn mới cho đến khi nộp đủ phạt qua ví hoặc bảng kê đối soát.`);
      }
      return lines.join(' ');
    };
    const partnerBears = (result.deduction && result.deduction.amount > 0 && row.deduction && row.deduction.from === 'partner')
      || (result.penalty && result.penalty.applied && liable === 'partner');
    const shipperBears = (result.deduction && result.deduction.amount > 0 && row.deduction && row.deduction.from === 'shipper')
      || (result.penalty && result.penalty.applied && liable === 'shipper');

    if (row.customerId) {
      try {
        await repos.notify({
          ownerType: 'user', ownerId: row.customerId, type: 'support_case',
          title: 'Kết quả xử lý khiếu nại', body: customerSummary.slice(0, 500),
          ref: row.caseId, refModule: row.module,
        });
      } catch (e) { /* ignore */ }
    }
    if (partnerBears && row.partnerId && row.partnerType !== 'shipper') {
      try {
        await repos.notify({
          ownerType: 'partner', ownerId: row.partnerId, type: 'support_case',
          title: 'Bảng kê điều chỉnh từ khiếu nại', body: buildPartySummary('partner').slice(0, 500),
          ref: row.caseId, refModule: row.module,
        });
      } catch (e) { /* ignore */ }
    }
    if (shipperBears) {
      const shipperOwnerId = row.shipperId || (row.partnerType === 'shipper' ? row.partnerId : null);
      if (shipperOwnerId) {
        try {
          await repos.notify({
            ownerType: 'shipper', ownerId: shipperOwnerId, type: 'support_case',
            title: 'Bảng kê điều chỉnh từ khiếu nại', body: buildPartySummary('shipper').slice(0, 500),
            ref: row.caseId, refModule: row.module,
          });
        } catch (e) { /* ignore */ }
      }
    }
    await repos.addEvent({ caseId: row.caseId, type: 'notified', actor: 'agent', message: 'Đã gửi kết quả cho khách và đối tác', at });
  }

  return { resolveDecision, createCase, applyDecision, partnerRespond, adminDecide, tick };
}

const PENALTY_LABEL_VI = {
  none: 'không xử lý', reminder: 'nhắc nhở', warning: 'cảnh cáo bằng văn bản',
  suspend_24h: 'tạm ngưng nhận đơn 24 giờ', suspend_review: 'tạm ngưng để xác minh',
  fine_fraud: 'phạt vi phạm do gian dối bằng chứng, tạm dừng nhận đơn đến khi nộp đủ',
};

function fmt(n) { return Number(n || 0).toLocaleString('vi-VN') + 'đ'; }

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

module.exports = { createService, HttpError };
