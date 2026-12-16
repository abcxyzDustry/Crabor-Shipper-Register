'use strict';
/**
 * TEST CÀI ĐẶT: gọi đúng như server.js gọi (require('./agent-support')(app, io, deps))
 * để chắc chắn module nạp được, đăng ký model và route mà không cần MongoDB.
 */

process.env.SUPPORT_TICK_MINUTES = '0';   // không đăng ký cron khi test

const test = require('node:test');
const assert = require('node:assert');

let mongoose;
try { mongoose = require('mongoose'); } catch (_) { mongoose = null; }

test('cài đặt: nạp module, đăng ký model và route', { skip: mongoose ? false : 'chưa cài mongoose' }, () => {
  const express = require('express');
  const install = require('../index');

  const app = express();
  const notified = [];
  const deps = {
    mongoose,
    models: {
      Order: mongoose.model('Order', new mongoose.Schema({ orderId: String, module: String })),
      LaundryOrder: mongoose.model('LaundryOrder', new mongoose.Schema({ orderId: String })),
      CleaningOrder: mongoose.model('CleaningOrder', new mongoose.Schema({ orderId: String })),
      User: mongoose.model('User', new mongoose.Schema({ fullName: String })),
      Shipper: mongoose.model('Shipper', new mongoose.Schema({ fullName: String })),
      FoodPartner: mongoose.model('FoodPartner', new mongoose.Schema({ bizName: String })),
      GiatLa: mongoose.model('GiatLaPartner', new mongoose.Schema({ bizName: String })),
      GiupViec: mongoose.model('GiupViecPartner', new mongoose.Schema({ bizName: String })),
      ChinaShop: mongoose.model('ChinaShopPartner', new mongoose.Schema({ bizName: String })),
      SupportTicket: mongoose.model('SupportTicket', new mongoose.Schema({ message: String })),
    },
    notifyUser: async (...args) => { notified.push(args); },
    walletCredit: async () => 0,
    walletDebit: async () => 0,
  };

  const out = install(app, null, deps);
  assert.ok(out && out.service && out.repos);
  assert.equal(typeof out.handleOrderComplaint, 'function');
  assert.equal(typeof app.locals.supportAgent.handleOrderComplaint, 'function');

  // Model của agent đã đăng ký
  for (const name of ['SupportCase', 'SupportCaseEvent', 'SupportRefund', 'PartnerDeduction']) {
    assert.ok(mongoose.models[name], 'thiếu model ' + name);
  }

  // Route đã được mount
  const paths = [];
  const walk = (stack) => {
    for (const layer of stack) {
      if (layer.route) paths.push(Object.keys(layer.route.methods).join(',') + ' ' + layer.route.path);
      else if (layer.handle && layer.handle.stack) walk(layer.handle.stack);
    }
  };
  walk(app._router.stack);

  for (const p of [
    'post /api/support/cases',
    'get /api/support/cases/my',
    'get /api/partner/support/cases',
    'post /api/partner/support/cases/:id/respond',
    'post /api/agent/support/cases',
    'get /api/agent/support/cases',
    'post /api/agent/support/cases/:id/decide',
    'post /api/agent/support/tick',
    'get /api/agent/support/stats',
  ]) {
    assert.ok(paths.includes(p), 'thiếu route ' + p + ' (có: ' + paths.join(' | ') + ')');
  }
});

test('cài đặt: thiếu hàm tiền/ví thì báo lỗi rõ ràng', { skip: mongoose ? false : 'chưa cài mongoose' }, () => {
  const install = require('../index');
  assert.throws(() => install(require('express')(), null, { mongoose }), /notifyUser/);
});
