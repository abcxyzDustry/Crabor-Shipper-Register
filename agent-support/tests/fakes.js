'use strict';
/**
 * FAKE REPO cho test: giữ toàn bộ dữ liệu trong bộ nhớ.
 * Cùng interface với repos.js nên service.js chạy y như thật.
 */

function setPath(obj, path, value) {
  const parts = String(path).split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (cur[parts[i]] == null || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function matches(row, filter) {
  for (const [k, v] of Object.entries(filter || {})) {
    const actual = row[k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if ('$in' in v && !v.$in.some((x) => String(x) === String(actual))) return false;
      if ('$gte' in v && !(new Date(actual) >= new Date(v.$gte))) return false;
      if ('$lte' in v && !(new Date(actual) <= new Date(v.$lte))) return false;
      if ('$ne' in v && String(actual) === String(v.$ne)) return false;
    } else if (String(actual) !== String(v)) return false;
  }
  return true;
}

function createFakeRepos(seed = {}) {
  const db = {
    orders: seed.orders || [],
    partners: seed.partners || [],
    shippers: seed.shippers || [],
    customers: seed.customers || [],
    cases: [],
    events: [],
    refunds: [],
    deductions: [],
    notifications: [],
    tickets: [],
    wallets: seed.wallets || {},   // key: `${ownerType}:${id}` -> balance
    penalties: [],                 // { ownerId, partyType, level, restoreAt, fineAmount }
    customerPenalties: [],         // { customerId, days }
    bnplTxs: seed.bnplTxs || [],   // { orderId, amount, baseAmount, fee, status, invoiceId }
    bnplInvoices: seed.bnplInvoices || [], // { _id, totalAmount, bnplFee, finalAmount, status }
    seq: 0,
  };

  const id = (prefix) => `${prefix}${(db.seq += 1).toString().padStart(6, '0')}`;

  return {
    db,
    async findOrder({ orderId }) {
      const o = db.orders.find((x) => String(x.orderId) === String(orderId));
      return o ? { order: o, module: o.module } : null;
    },
    async findCustomer(customerId) {
      return db.customers.find((c) => String(c._id) === String(customerId)) || null;
    },
    async findParty({ module, partnerId, shipperId }) {
      const targetShipper = module === 'cleaning' ? (shipperId || partnerId) : shipperId;
      if (module !== 'cleaning' && partnerId) {
        const p = db.partners.find((x) => String(x._id) === String(partnerId));
        if (p) return { doc: p, type: 'partner' };
      }
      if (targetShipper) {
        const s = db.shippers.find((x) => String(x._id) === String(targetShipper));
        if (s) return { doc: s, type: 'shipper' };
      }
      return null;
    },
    async saveCase(data) {
      const row = { ...data, _id: id('case'), createdAt: new Date(), toObject() { return this; } };
      db.cases.push(row);
      return row;
    },
    async getCase(caseId) {
      return db.cases.find((c) => String(c.caseId) === String(caseId)) || null;
    },
    async updateCase(caseId, patch) {
      const row = db.cases.find((c) => String(c.caseId) === String(caseId));
      if (!row) return null;
      for (const [k, v] of Object.entries(patch)) setPath(row, k, v);
      return row;
    },
    // Bản giả lập của claim nguyên tử: thân hàm không await giữa lúc kiểm tra
    // và lúc ghi nên hai lời gọi song song không thể cùng claim một case.
    async claimCase(caseId, { at = new Date(), actor = 'agent', staleMs = 5 * 60 * 1000 } = {}) {
      const row = db.cases.find((c) => String(c.caseId) === String(caseId));
      if (!row) return null;
      const open = ['awaiting_partner', 'auto_applied', 'pending_approval', 'escalated'];
      const staleCutoff = at.getTime() - staleMs;
      const applyingAt = row.decision && row.decision.applyingAt ? new Date(row.decision.applyingAt).getTime() : 0;
      const reclaimable = row.status === 'applying' && applyingAt > 0 && applyingAt < staleCutoff;
      if (!open.includes(row.status) && !reclaimable) return null;
      row.status = 'applying';
      if (!row.decision || typeof row.decision !== 'object') row.decision = {};
      row.decision.applyingAt = at;
      row.decision.applyingBy = actor;
      return row;
    },
    async findStaleApplyingCases(staleBefore) {
      return db.cases.filter((c) => c.status === 'applying'
        && c.decision && c.decision.applyingAt
        && new Date(c.decision.applyingAt) < new Date(staleBefore));
    },
    async listCases(filter = {}, { limit = 50, skip = 0 } = {}) {
      return db.cases.filter((c) => matches(c, filter)).slice(skip, skip + limit);
    },
    async countCases(filter = {}) {
      return db.cases.filter((c) => matches(c, filter)).length;
    },
    async countRecentCases({ ownerId, since }) {
      return db.cases.filter((c) => String(c.partnerId) === String(ownerId)
        && new Date(c.createdAt) >= new Date(since)).length;
    },
    async addEvent(evt) { db.events.push({ ...evt }); return evt; },
    async listEvents(caseId) { return db.events.filter((e) => String(e.caseId) === String(caseId)); },

    async getWalletBalance({ ownerId, ownerType }) {
      return Number(db.wallets[`${ownerType}:${ownerId}`] || 0);
    },
    async creditWallet({ ownerId, ownerType, amount }) {
      const k = `${ownerType}:${ownerId}`;
      db.wallets[k] = Number(db.wallets[k] || 0) + Number(amount);
      return db.wallets[k];
    },
    async debitWallet({ ownerId, ownerType, amount }) {
      const k = `${ownerType}:${ownerId}`;
      const cur = Number(db.wallets[k] || 0);
      if (cur < Number(amount)) { const e = new Error('Số dư không đủ'); e.code = 'INSUFFICIENT'; throw e; }
      db.wallets[k] = cur - Number(amount);
      return db.wallets[k];
    },
    async createRefund(data) { const r = { ...data, _id: id('refund') }; db.refunds.push(r); return r; },
    async reverseBnplRefund({ orderId, amount }) {
      let remaining = Math.max(0, Math.round(Number(amount) || 0));
      let reversed = 0;
      let skippedPaidInvoice = false;
      const txs = db.bnplTxs.filter((t) => String(t.orderId) === String(orderId) && ['pending_bill', 'billed'].includes(t.status));
      for (const tx of txs) {
        if (remaining <= 0) break;
        const inv = tx.invoiceId ? db.bnplInvoices.find((i) => String(i._id) === String(tx.invoiceId)) : null;
        if (tx.status === 'billed' && inv && inv.status === 'paid') { skippedPaidInvoice = true; continue; }
        const baseAmt = Number(tx.baseAmount) || 0;
        const feeAmt = Number(tx.fee) || 0;
        const txAmt = Number(tx.amount) || (baseAmt + feeAmt);
        if (txAmt <= 0) continue;
        const take = Math.min(remaining, txAmt);
        const baseTake = baseAmt > 0 ? Math.round(baseAmt * take / txAmt) : take;
        const feeTake = Math.max(0, take - baseTake);
        if (inv) {
          inv.totalAmount = Math.max(0, (inv.totalAmount || 0) - baseTake);
          inv.bnplFee = Math.max(0, (inv.bnplFee || 0) - feeTake);
          inv.finalAmount = Math.max(0, (inv.finalAmount || 0) - take);
        }
        if (take >= txAmt) {
          db.bnplTxs = db.bnplTxs.filter((t) => t !== tx);
        } else {
          tx.baseAmount = Math.max(0, baseAmt - baseTake);
          tx.fee = Math.max(0, feeAmt - feeTake);
          tx.amount = Math.max(0, txAmt - take);
        }
        reversed += take;
        remaining -= take;
      }
      return { reversed, skippedPaidInvoice };
    },
    async createDeduction(data) { const d = { ...data, _id: id('ded') }; db.deductions.push(d); return d; },
    async listPendingDeductions({ ownerId }) { return db.deductions.filter((d) => String(d.ownerId) === String(ownerId) && d.status === 'pending'); },

    async applyPenalty({ partyType, ownerId, level, restoreAt, fineAmount = 0, caseId = '', reason = '' }) {
      db.penalties.push({ ownerId, partyType, level, restoreAt, fineAmount, caseId });
      if (level === 'fine_fraud' && Number(fineAmount) > 0) {
        const d = { caseId, ownerId, ownerType: partyType, amount: Number(fineAmount), status: 'pending', reason, _id: id('ded') };
        db.deductions.push(d);
        const doc = (partyType === 'shipper' ? db.shippers : db.partners).find((x) => String(x._id) === String(ownerId));
        if (doc) { doc.finePending = (Number(doc.finePending) || 0) + Number(fineAmount); doc.fineSuspended = true; }
      }
      return true;
    },
    async applyCustomerPenalty({ customerId, days = 30 }) {
      db.customerPenalties.push({ customerId, days });
      const u = db.customers.find((x) => String(x._id) === String(customerId));
      if (u) {
        u.codBlockedUntil = new Date(Date.now() + Math.max(1, Number(days) || 30) * 86400e3);
      }
      return true;
    },
    async restorePenalty({ ownerId }) {
      db.penalties.push({ ownerId, level: 'restored' });
      return true;
    },
    async notify(payload) { db.notifications.push(payload); return payload; },
    async createSupportTicket(data) { const t = { ...data, _id: id('ticket') }; db.tickets.push(t); return t; },

    async findDuePartnerCases(now) {
      return db.cases.filter((c) => c.status === 'awaiting_partner' && c.partnerDeadline && new Date(c.partnerDeadline) <= new Date(now));
    },
    async findOverdueCases(now) {
      return db.cases.filter((c) => !c.slaOverdue && ['awaiting_partner', 'pending_approval', 'escalated'].includes(c.status)
        && c.resolveBy && new Date(c.resolveBy) <= new Date(now));
    },
    async findPenaltyRestores(now) {
      return db.cases.filter((c) => c.penalty && c.penalty.level === 'suspend_24h' && c.penalty.applied
        && c.penalty.restoreAt && new Date(c.penalty.restoreAt) <= new Date(now));
    },
  };
}

module.exports = { createFakeRepos, setPath, matches };
