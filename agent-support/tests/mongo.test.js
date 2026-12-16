'use strict';
/**
 * TEST TÍCH HỢP THẬT: MongoDB trong bộ nhớ + mongoose + repos.js + service.js.
 * Kiểm tra đúng những gì chạy trên production (query, $set dotted path, ví, khấu trừ).
 *
 * Cần: npm i -D mongodb-memory-server
 * Chạy: node --test agent-support/tests/mongo.test.js
 */

process.env.SUPPORT_TICK_MINUTES = '0';

const test = require('node:test');
const assert = require('node:assert');

let MongoMemoryServer = null;
try { ({ MongoMemoryServer } = require('mongodb-memory-server')); } catch (_) { /* chưa cài */ }

const mongoose = require('mongoose');
const baseConfig = require('../config');
const { build } = require('../models');
const { createMongoRepos } = require('../repos');
const { createService } = require('../service');

const T0 = new Date('2026-12-16T10:00:00+07:00');
const skip = MongoMemoryServer ? false : 'chưa cài mongodb-memory-server';

let server = null;

test.before(async () => {
  if (skip) return;
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri(), { dbName: 'crabor_test' });
});

test.after(async () => {
  if (skip) return;
  await mongoose.disconnect();
  if (server) await server.stop();
});

function models() {
  const S = (name, schema, coll) => mongoose.models[name] || mongoose.model(name, schema, coll);
  const orderSchema = new mongoose.Schema({
    orderId: { type: String, unique: true }, module: String,
    customerId: mongoose.Schema.Types.ObjectId, partnerId: mongoose.Schema.Types.ObjectId,
    shipperId: mongoose.Schema.Types.ObjectId,
    items: [{ name: String, qty: Number, price: Number }],
    total: Number, shipFee: Number, serviceFee: Number, discount: Number, finalTotal: Number,
    paymentMethod: String, paymentStatus: String,
    createdAt: Date, deliveredAt: Date, confirmedAt: Date, pickedUpAt: Date,
  }, { timestamps: true, strict: false });

  const partnerSchema = new mongoose.Schema({
    bizName: String, phone: String, commission: { type: Number, default: 20 },
    walletBalance: { type: Number, default: 0 }, walletEarned: { type: Number, default: 0 },
    isAccepting: { type: Boolean, default: true }, blockedUntil: Date, blockReason: String,
  }, { timestamps: true, strict: false });

  const shipperSchema = new mongoose.Schema({
    fullName: String, phone: String, walletBalance: { type: Number, default: 0 },
    walletEarned: { type: Number, default: 0 }, isAccepting: { type: Boolean, default: true },
    workType: String, status: String,
  }, { timestamps: true, strict: false });

  const userSchema = new mongoose.Schema({
    fullName: String, phone: String, walletBalance: { type: Number, default: 0 },
    walletEarned: { type: Number, default: 0 },
  }, { timestamps: true, strict: false });

  const walletTxSchema = new mongoose.Schema({
    ownerId: mongoose.Schema.Types.ObjectId, ownerType: String, type: String,
    amount: Number, balance: Number, ref: String, note: String,
  }, { timestamps: true });

  const ticketSchema = new mongoose.Schema({
    userId: mongoose.Schema.Types.ObjectId, role: String, orderId: String, type: String,
    category: String, message: String, priority: String, status: String, aiReply: String,
    warnings: Array, adminNote: String, resolvedAt: Date,
  }, { timestamps: true });

  return {
    Order: S('Order', orderSchema, 'orders'),
    LaundryOrder: S('LaundryOrder', orderSchema, 'laundry_orders'),
    CleaningOrder: S('CleaningOrder', orderSchema, 'cleaning_orders'),
    User: S('User', userSchema, 'users'),
    Shipper: S('Shipper', shipperSchema, 'shippers'),
    FoodPartner: S('FoodPartner', partnerSchema, 'food_partners'),
    GiatLa: S('GiatLaPartner', partnerSchema, 'giatla_partners'),
    GiupViec: S('GiupViecPartner', partnerSchema, 'giupviec_partners'),
    ChinaShop: S('ChinaShopPartner', partnerSchema, 'chinashop_partners'),
    SupportTicket: S('SupportTicket', ticketSchema, 'support_tickets'),
    WalletTx: S('WalletTx', walletTxSchema, 'wallet_tx'),
    ...build(mongoose),
  };
}

// Ví điện tử giống server.js (rút gọn): cộng/trừ ví + ghi WalletTx
function makeWallet(M) {
  const findDoc = async (ownerId) => {
    for (const P of [M.FoodPartner, M.GiatLa, M.GiupViec, M.ChinaShop]) {
      const d = await P.findById(ownerId);
      if (d) return { doc: d, Model: P };
    }
    return { doc: null, Model: null };
  };
  const walletCredit = async (ownerId, ownerType, amount, ref, note) => {
    if (ownerType === 'partner') {
      const { Model } = await findDoc(ownerId);
      if (!Model) throw new Error('Không tìm thấy đối tác');
      const d = await Model.findByIdAndUpdate(ownerId, { $inc: { walletBalance: amount, walletEarned: amount } }, { new: true });
      await M.WalletTx.create({ ownerId, ownerType, type: 'credit', amount, balance: d.walletBalance, ref, note });
      return d.walletBalance;
    }
    const Model = ownerType === 'user' ? M.User : M.Shipper;
    const d = await Model.findByIdAndUpdate(ownerId, { $inc: { walletBalance: amount, walletEarned: amount } }, { new: true });
    if (!d) throw new Error('Không tìm thấy tài khoản');
    await M.WalletTx.create({ ownerId, ownerType, type: 'credit', amount, balance: d.walletBalance, ref, note });
    return d.walletBalance;
  };
  const walletDebit = async (ownerId, ownerType, amount, type = 'debit', ref, note) => {
    if (ownerType === 'partner') {
      const { Model } = await findDoc(ownerId);
      if (!Model) throw new Error('Không tìm thấy đối tác');
      const d = await Model.findOneAndUpdate({ _id: ownerId, walletBalance: { $gte: amount } }, { $inc: { walletBalance: -amount } }, { new: true });
      if (!d) throw new Error('Số dư không đủ');
      await M.WalletTx.create({ ownerId, ownerType, type, amount, balance: d.walletBalance, ref, note });
      return d.walletBalance;
    }
    const Model = ownerType === 'user' ? M.User : M.Shipper;
    const d = await Model.findOneAndUpdate({ _id: ownerId, walletBalance: { $gte: amount } }, { $inc: { walletBalance: -amount } }, { new: true });
    if (!d) throw new Error('Số dư không đủ');
    await M.WalletTx.create({ ownerId, ownerType, type, amount, balance: d.walletBalance, ref, note });
    return d.walletBalance;
  };
  return { walletCredit, walletDebit };
}

async function seed(M) {
  await Promise.all(Object.values(M).filter((x) => x && x.deleteMany).map((x) => x.deleteMany({})));
  const user = await M.User.create({ fullName: 'Khách A', phone: '0900000001' });
  const partner = await M.FoodPartner.create({ bizName: 'Quán Cơm Cô Ba', phone: '0900000002', walletBalance: 400000 });
  const shipper = await M.Shipper.create({ fullName: 'Trần Văn Ship', phone: '0900000003', walletBalance: 100000, workType: 'shipper' });
  const order = await M.Order.create({
    orderId: 'ORD-1', module: 'food', customerId: user._id, partnerId: partner._id, shipperId: shipper._id,
    items: [{ name: 'Cơm gà xối mỡ', qty: 2, price: 45000 }, { name: 'Trà đào cam sả', qty: 1, price: 25000 }],
    total: 115000, shipFee: 15000, finalTotal: 130000,
    paymentMethod: 'wallet', paymentStatus: 'paid',
    createdAt: T0, deliveredAt: T0,
  });
  return { user, partner, shipper, order };
}

function makeService(M, notified) {
  const { walletCredit, walletDebit } = makeWallet(M);
  const repos = createMongoRepos({
    mongoose, models: M, walletCredit, walletDebit,
    notifyUser: async (ownerType, ownerId, payload) => { notified.push({ ownerType, ownerId, ...payload }); },
  });
  const service = createService({ repos, config: baseConfig, clock: () => T0, logger: { error() {}, warn() {} } });
  return { service, repos };
}

test('MongoDB: khiếu nại thiếu món tự hoàn ví và khấu trừ đối tác', { skip }, async () => {
  const M = models();
  const { user, partner } = await seed(M);
  const notified = [];
  const { service } = makeService(M, notified);

  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, mình có ảnh', orderId: 'ORD-1', customerId: String(user._id),
    evidenceUrls: ['https://x/a.jpg'],
  });

  assert.equal(out.status, 'resolved');
  assert.equal(out.refund.status, 'credited');

  const u = await M.User.findById(user._id).lean();
  assert.equal(u.walletBalance, 45000);
  const p = await M.FoodPartner.findById(partner._id).lean();
  assert.equal(p.walletBalance, 400000 - 45000);

  // Ghi sổ ví có đủ 2 dòng
  const txs = await M.WalletTx.find({}).lean();
  assert.equal(txs.length, 2);

  // Case + event + ticket gương lưu thật
  const cases = await M.SupportCase.find({}).lean();
  assert.equal(cases.length, 1);
  assert.equal(cases[0].issueType, 'food_missing_item');
  assert.ok(cases[0].decision.citations.length >= 3);
  const events = await M.SupportCaseEvent.find({ caseId: cases[0].caseId }).lean();
  assert.ok(events.length >= 4);
  assert.equal(await M.SupportTicket.countDocuments({}), 1);

  // Push tới app đối tác
  assert.ok(notified.some((n) => n.ownerType === 'partner' && n.type === 'support_case'));
});

test('MongoDB: chờ đối tác rồi cron hết hạn tự áp dụng', { skip }, async () => {
  const M = models();
  const { user } = await seed(M);
  const notified = [];
  const { service, repos } = makeService(M, notified);

  const row = await service.createCase({ text: 'Đơn thiếu 1 phần cơm gà', orderId: 'ORD-1', customerId: String(user._id) });
  assert.equal(row.status, 'awaiting_partner');

  // chưa tới hạn
  let tick = await service.tick();
  assert.equal(tick.expired.length, 0);

  // đẩy hạn về quá khứ rồi tick
  await M.SupportCase.updateOne({ caseId: row.caseId }, { $set: { partnerDeadline: new Date(T0.getTime() - 1000) } });
  tick = await service.tick();
  assert.deepEqual(tick.expired, [row.caseId]);

  const fresh = await repos.getCase(row.caseId);
  assert.equal(fresh.status, 'resolved');
  const u = await M.User.findById(user._id).lean();
  assert.equal(u.walletBalance, 45000);
});

test('MongoDB: ví đối tác không đủ thì ghi PartnerDeduction chờ bảng kê', { skip }, async () => {
  const M = models();
  const { user, partner } = await seed(M);
  await M.FoodPartner.updateOne({ _id: partner._id }, { $set: { walletBalance: 1000 } });
  const { service } = makeService(M, []);

  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: String(user._id),
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.deduction.status, 'pending_statement');
  const ded = await M.PartnerDeduction.find({}).lean();
  assert.equal(ded.length, 1);
  assert.equal(ded[0].amount, 45000);
  assert.equal(ded[0].status, 'pending');
});

test('MongoDB: đơn MoMo tạo lệnh hoàn về phương thức ban đầu', { skip }, async () => {
  const M = models();
  const { user, order } = await seed(M);
  await M.Order.updateOne({ _id: order._id }, { $set: { paymentMethod: 'momo' } });
  const { service } = makeService(M, []);

  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: String(user._id),
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.refund.status, 'manual_required');
  const refunds = await M.SupportRefund.find({}).lean();
  assert.equal(refunds.length, 1);
  assert.equal(refunds[0].amount, 45000);
  assert.equal(refunds[0].status, 'pending_transfer');
});

test('MongoDB: tạm ngưng 24h đặt blockedUntil và cron mở lại', { skip }, async () => {
  const M = models();
  const { user, partner } = await seed(M);
  const { service } = makeService(M, []);

  // 5 case cũ của cùng đối tác trong 30 ngày
  for (let i = 0; i < 5; i += 1) {
    await M.SupportCase.create({
      caseId: 'OLD-' + i, issueType: 'food_missing_item', module: 'food',
      partnerId: partner._id, status: 'resolved',
      createdAt: new Date(T0.getTime() - (i + 1) * 86400e3), penalty: {}, decision: {},
    });
  }

  const out = await service.createCase({
    text: 'Đơn thiếu 1 phần cơm gà, có ảnh', orderId: 'ORD-1', customerId: String(user._id),
    evidenceUrls: ['https://x/a.jpg'],
  });
  assert.equal(out.penalty.level, 'suspend_24h');

  let p = await M.FoodPartner.findById(partner._id).lean();
  assert.equal(p.isAccepting, false);
  assert.ok(p.blockedUntil, 'phải đặt blockedUntil');

  // đẩy hạn mở lại về quá khứ
  await M.SupportCase.updateOne({ caseId: out.caseId }, { $set: { 'penalty.restoreAt': new Date(T0.getTime() - 1000) } });
  const tick = await service.tick();
  assert.equal(tick.restored.length, 1);

  p = await M.FoodPartner.findById(partner._id).lean();
  assert.equal(p.isAccepting, true);
});

test('MongoDB: tra đơn giặt là và dọn nhà đúng model', { skip }, async () => {
  const M = models();
  const { user } = await seed(M);
  const laundry = await M.LaundryOrder.create({
    orderId: 'LAU-1', module: 'laundry', customerId: user._id,
    finalTotal: 150000, shipFee: 30000, paymentMethod: 'wallet', paymentStatus: 'paid',
    createdAt: T0, deliveredAt: T0,
  });
  const cleaning = await M.CleaningOrder.create({
    orderId: 'CLN-1', module: 'cleaning', customerId: user._id, shipperId: null,
    price: 200000, finalTotal: 200000, paymentMethod: 'wallet', paymentStatus: 'paid',
    createdAt: T0, completedAt: T0,
  });
  const { service, repos } = makeService(M, []);

  const foundLaundry = await repos.findOrder({ orderId: 'LAU-1' });
  assert.equal(foundLaundry.module, 'laundry');
  const foundCleaning = await repos.findOrder({ orderId: 'CLN-1' });
  assert.equal(foundCleaning.module, 'cleaning');

  const out = await service.createCase({ text: 'Người làm không đến dọn', orderId: 'CLN-1', customerId: String(user._id) });
  assert.equal(out.module, 'cleaning');
  assert.equal(out.issueType, 'cleaning_noshow');
});
