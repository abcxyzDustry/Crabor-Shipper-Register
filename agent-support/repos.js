'use strict';
/**
 * REPOSITORY LAYER - cầu nối giữa service.js và MongoDB/server.js.
 *
 * service.js chỉ biết interface dưới đây, nên test chạy được với fake repo
 * (tests/fakes.js) mà không cần MongoDB.
 */

function createMongoRepos({ mongoose, models, notifyUser, walletCredit, walletDebit, walletTx, Mail }) {
  const {
    Order, LaundryOrder, CleaningOrder, User, Shipper,
    FoodPartner, GiatLa, GiupViec, ChinaShop, SupportTicket,
    SupportCase, SupportCaseEvent, SupportRefund, PartnerDeduction,
    BNPLTx, BNPLInvoice,
  } = models;

  const partnerModels = [FoodPartner, GiatLa, GiupViec, ChinaShop].filter(Boolean);

  const safe = async (fn, fallback = null) => {
    try { return await fn(); } catch (e) { console.error('[SupportAgent][repo]', e.message); return fallback; }
  };

  return {
    // ── Đơn hàng ──────────────────────────────────────────
    async findOrder({ orderId, module }) {
      if (!orderId) return null;
      const isOid = mongoose.isValidObjectId(orderId);
      const or = [{ orderId: String(orderId) }];
      if (isOid) or.push({ _id: orderId });
      const tryModel = async (M, mod) => {
        if (!M) return null;
        const doc = await M.findOne({ $or: or }).lean();
        return doc ? { order: doc, module: mod } : null;
      };
      if (module === 'laundry') return tryModel(LaundryOrder, 'laundry');
      if (module === 'cleaning') return tryModel(CleaningOrder, 'cleaning');
      // chưa biết module: thử lần lượt
      return (await tryModel(Order, 'food'))
        || (await tryModel(LaundryOrder, 'laundry'))
        || (await tryModel(CleaningOrder, 'cleaning'));
    },

    async findCustomer(customerId) {
      if (!customerId) return null;
      return safe(() => User.findById(customerId).select('fullName phone email pushToken walletBalance codBlockedUntil complaintBlockedUntil').lean());
    },

    // ── Đối tác / người làm ───────────────────────────────
    async findParty({ module, partnerId, shipperId }) {
      // Dọn nhà: người làm chính là shipper (workType = cleaning)
      const targetShipper = module === 'cleaning' ? (shipperId || partnerId) : shipperId;
      if (module !== 'cleaning' && partnerId) {
        for (const M of partnerModels) {
          const d = await safe(() => M.findById(partnerId).select('bizName fullName phone pushToken walletBalance commission blockedUntil').lean());
          if (d) return { doc: d, type: 'partner' };
        }
      }
      if (targetShipper) {
        const s = await safe(() => Shipper.findById(targetShipper)
          .select('fullName phone pushToken walletBalance workType').lean());
        if (s) return { doc: s, type: 'shipper' };
      }
      return null;
    },

    // ── Case ──────────────────────────────────────────────
    async saveCase(data) { return SupportCase.create(data); },
    async getCase(caseId) { return SupportCase.findOne({ caseId }).lean(); },
    async updateCase(caseId, patch) {
      return SupportCase.findOneAndUpdate({ caseId }, { $set: patch }, { new: true });
    },
    // Claim nguyên tử trước khi áp dụng tiền: chỉ đúng một luồng chuyển được
    // case sang 'applying'. Case 'applying' quá hạn stale (mặc định 5 phút,
    // tiến trình chết giữa chừng) được nhận lại — service tự bỏ qua các bước
    // tiền đã ghi nhận xong (refund credited / deduction đã ghi) nên không
    // hoàn/khấu trừ trùng.
    async claimCase(caseId, { at = new Date(), actor = 'agent', staleMs = 5 * 60 * 1000 } = {}) {
      const staleCutoff = new Date(at.getTime() - staleMs);
      return SupportCase.findOneAndUpdate(
        {
          caseId,
          $or: [
            { status: { $in: ['awaiting_partner', 'auto_applied', 'pending_approval', 'escalated'] } },
            { status: 'applying', 'decision.applyingAt': { $lt: staleCutoff } },
          ],
        },
        { $set: { status: 'applying', 'decision.applyingAt': at, 'decision.applyingBy': actor } },
        { new: true },
      ).lean();
    },
    async findStaleApplyingCases(staleBefore) {
      return SupportCase.find({
        status: 'applying',
        'decision.applyingAt': { $lt: staleBefore },
      }).limit(200).lean();
    },
    async listCases(filter = {}, { limit = 50, skip = 0 } = {}) {
      return SupportCase.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean();
    },
    async countCases(filter) { return SupportCase.countDocuments(filter); },
    async countRecentCases({ ownerId, since }) {
      return SupportCase.countDocuments({
        partnerId: ownerId,
        createdAt: { $gte: since },
        status: { $in: ['auto_applied', 'applying', 'awaiting_partner', 'pending_approval', 'resolved', 'escalated'] },
      });
    },
    async addEvent(evt) { return safe(() => SupportCaseEvent.create(evt)); },
    async listEvents(caseId) {
      return SupportCaseEvent.find({ caseId }).sort({ createdAt: 1 }).lean();
    },

    // ── Tiền ──────────────────────────────────────────────
    async getWalletBalance({ ownerId, ownerType }) {
      const M = ownerType === 'shipper' ? Shipper : null;
      if (M) {
        const d = await safe(() => M.findById(ownerId).select('walletBalance').lean());
        return d ? Number(d.walletBalance || 0) : 0;
      }
      for (const P of partnerModels) {
        const d = await safe(() => P.findById(ownerId).select('walletBalance').lean());
        if (d) return Number(d.walletBalance || 0);
      }
      return 0;
    },
    async creditWallet({ ownerId, ownerType, amount, ref, note }) {
      return walletCredit(ownerId, ownerType, amount, ref, note);
    },
    async debitWallet({ ownerId, ownerType, amount, ref, note }) {
      // walletDebit ném lỗi "Số dư không đủ" khi ví không đủ -> service ghi nợ chờ bảng kê
      return walletDebit(ownerId, ownerType, amount, 'debit', ref, note);
    },
    async createRefund(data) { return SupportRefund.create(data); },
    // Gỡ khoản Ví Trả Sau khỏi hóa đơn khi khiếu nại được hoàn theo route bnpl:
    // pending_bill giảm/xóa giao dịch; billed chưa trả trừ khỏi hóa đơn.
    // Hóa đơn đã trả rồi thì bỏ qua (trả skippedPaidInvoice để service lập
    // lệnh hoàn tay cho phần chưa gỡ được).
    async reverseBnplRefund({ orderId, amount }) {
      let remaining = Math.max(0, Math.round(Number(amount) || 0));
      let reversed = 0;
      let skippedPaidInvoice = false;
      if (!BNPLTx || !orderId || remaining <= 0) return { reversed, skippedPaidInvoice };
      const txs = await BNPLTx.find({ orderId, status: { $in: ['pending_bill', 'billed'] } }).sort({ createdAt: 1 });
      for (const tx of txs) {
        if (remaining <= 0) break;
        const baseAmt = Number(tx.baseAmount) || 0;
        const feeAmt = Number(tx.fee) || 0;
        const txAmt = Number(tx.amount) || (baseAmt + feeAmt);
        if (txAmt <= 0) continue;
        let inv = null;
        if (tx.status === 'billed' && tx.invoiceId && BNPLInvoice) {
          inv = await BNPLInvoice.findById(tx.invoiceId);
          if (inv && inv.status === 'paid') { skippedPaidInvoice = true; continue; }
        }
        const take = Math.min(remaining, txAmt);
        const baseTake = baseAmt > 0 ? Math.round(baseAmt * take / txAmt) : take;
        const feeTake = Math.max(0, take - baseTake);
        if (inv) {
          await BNPLInvoice.updateOne({ _id: inv._id }, { $set: {
            totalAmount: Math.max(0, (inv.totalAmount || 0) - baseTake),
            bnplFee: Math.max(0, (inv.bnplFee || 0) - feeTake),
            finalAmount: Math.max(0, (inv.finalAmount || 0) - take),
          } });
        }
        if (take >= txAmt) {
          await BNPLTx.deleteOne({ _id: tx._id });
        } else {
          await BNPLTx.updateOne({ _id: tx._id }, { $set: {
            baseAmount: Math.max(0, baseAmt - baseTake),
            fee: Math.max(0, feeAmt - feeTake),
            amount: Math.max(0, txAmt - take),
          } });
        }
        reversed += take;
        remaining -= take;
      }
      return { reversed, skippedPaidInvoice };
    },
    async createDeduction(data) { return PartnerDeduction.create(data); },
    async listPendingDeductions({ ownerId }) {
      return PartnerDeduction.find({ ownerId, status: 'pending' }).lean();
    },

    // ── Xử lý vi phạm ─────────────────────────────────────
    async applyPenalty({ module, partyType, ownerId, level, reason, hours, restoreAt, fineAmount = 0, caseId = '' }) {
      if (!ownerId || level === 'none' || level === 'reminder' || level === 'warning') return false;
      const isFine = level === 'fine_fraud' && Number(fineAmount) > 0;
      if (isFine) {
        // Ghi sổ phạt chờ thu: nộp đủ (tự khấu trừ khi ví đủ tiền, xem
        // settleOwnerFines ở server.js) mới mở lại nhận đơn — Điều 6.5/7.4.
        await safe(() => PartnerDeduction.create({
          caseId: caseId || undefined, ownerId, ownerType: partyType,
          amount: Number(fineAmount), status: 'pending',
          reason: `Phạt gian dối khiếu nại ${reason} (Điều 6.5/7.4)`.slice(0, 300),
          statementRef: 'FINE-' + String(caseId || Date.now()),
        }));
      }
      if (partyType === 'shipper') {
        const upd = isFine
          ? {
            $set: {
              isAccepting: false, fineSuspended: true,
              adminNotes: `[SupportAgent] ${level}: ${reason} — nộp phạt ${Number(fineAmount).toLocaleString('vi-VN')}đ để nhận đơn lại (gian dối khiếu nại)`.slice(0, 500),
            },
            $inc: { finePending: Number(fineAmount) },
          }
          : { $set: { isAccepting: false, adminNotes: `[SupportAgent] ${level}: ${reason}`.slice(0, 500) } };
        return !!(await safe(() => Shipper.updateOne({ _id: ownerId }, upd)));
      }
      for (const M of partnerModels) {
        const found = await safe(() => M.findById(ownerId).select('_id').lean());
        if (!found) continue;
        const patch = { isAccepting: false };
        // FoodPartner có sẵn cơ chế chặn theo giờ
        if (hours) { patch.blockedUntil = restoreAt; patch.blockReason = reason.slice(0, 300); }
        const upd = isFine
          ? {
            $set: {
              ...patch, fineSuspended: true,
              blockReason: `FINE:${Number(fineAmount)}:${reason}`.slice(0, 300),
            },
            $unset: { blockedUntil: 1 },
            $inc: { finePending: Number(fineAmount) },
          }
          : { $set: patch };
        await M.updateOne({ _id: ownerId }, upd);
        return true;
      }
      return false;
    },
    // Khách khiếu nại gian dối đã xác minh (PL-IX-4): chỉ khóa COD theo thời
    // hạn tương xứng — khiếu nại vẫn được tiếp nhận và xử lý bình thường.
    async applyCustomerPenalty({ customerId, days = 30 }) {
      if (!customerId || !User) return false;
      const until = new Date(Date.now() + Math.max(1, Number(days) || 30) * 86400e3);
      const cur = await safe(() => User.findById(customerId).select('codBlockedUntil').lean());
      const later = (a) => new Date(Math.max(until.getTime(), a ? new Date(a).getTime() : 0));
      await safe(() => User.findByIdAndUpdate(customerId, {
        $set: { codBlockedUntil: later(cur && cur.codBlockedUntil) },
      }));
      return true;
    },
    async restorePenalty({ partyType, ownerId }) {
      if (partyType === 'shipper') {
        return !!(await safe(() => Shipper.updateOne({ _id: ownerId }, { $set: { isAccepting: true } })));
      }
      for (const M of partnerModels) {
        const found = await safe(() => M.findById(ownerId).select('_id').lean());
        if (!found) continue;
        await M.updateOne({ _id: ownerId }, { $set: { isAccepting: true }, $unset: { blockedUntil: 1 } });
        return true;
      }
      return false;
    },

    // ── Thông báo ─────────────────────────────────────────
    async notify({ ownerType, ownerId, type, title, body, ref, refModule }) {
      return notifyUser(ownerType, ownerId, { type, title, body, ref, refModule });
    },

    // ── Ticket gương cho màn hình admin cũ ────────────────
    async createSupportTicket(data) {
      if (!SupportTicket) return null;
      return safe(() => SupportTicket.create(data));
    },

    // ── Cron ──────────────────────────────────────────────
    async findDuePartnerCases(now) {
      return SupportCase.find({
        status: 'awaiting_partner',
        partnerDeadline: { $lte: now },
      }).limit(200).lean();
    },
    async findOverdueCases(now) {
      return SupportCase.find({
        slaOverdue: false,
        status: { $in: ['awaiting_partner', 'pending_approval', 'escalated'] },
        resolveBy: { $lte: now },
      }).limit(200).lean();
    },
    async findPenaltyRestores(now) {
      return SupportCase.find({
        'penalty.level': 'suspend_24h',
        'penalty.applied': true,
        'penalty.restoreAt': { $lte: now },
      }).limit(200).lean();
    },
  };
}

module.exports = { createMongoRepos };
