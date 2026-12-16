'use strict';
/**
 * DEMO chạy được ngay, không cần MongoDB:
 *   node agent-support/demo.js
 *
 * In ra đúng những gì agent quyết định cho 4 tình huống thật:
 * thiếu món, đồ ăn thiu, giao muộn do shipper, giặt là mất đồ.
 */

const config = require('./config');
const { createService } = require('./service');
const { createFakeRepos } = require('./tests/fakes');

const T0 = new Date('2026-12-16T10:00:00+07:00');
const fmt = (n) => Number(n || 0).toLocaleString('vi-VN') + 'đ';

async function run() {
  const repos = createFakeRepos({
    orders: [
      {
        orderId: 'ORD-8842', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
        items: [{ name: 'Cơm gà xối mỡ', qty: 2, price: 45000 }, { name: 'Trà đào cam sả', qty: 1, price: 25000 }],
        total: 115000, shipFee: 15000, finalTotal: 130000,
        paymentMethod: 'wallet', paymentStatus: 'paid',
        createdAt: T0, deliveredAt: T0,
      },
      {
        orderId: 'ORD-8843', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
        items: [{ name: 'Bún bò Huế', qty: 1, price: 55000 }],
        total: 55000, shipFee: 15000, finalTotal: 70000,
        paymentMethod: 'momo', paymentStatus: 'paid',
        createdAt: T0, deliveredAt: T0,
      },
      {
        orderId: 'ORD-8844', module: 'food', customerId: 'u1', partnerId: 'p1', shipperId: 's1',
        items: [{ name: 'Cơm tấm sườn', qty: 1, price: 50000 }],
        total: 50000, shipFee: 15000, finalTotal: 65000,
        paymentMethod: 'wallet', paymentStatus: 'paid',
        createdAt: new Date(T0.getTime() - 2 * 3600e3),
        confirmedAt: new Date(T0.getTime() - 90 * 60000),
        pickedUpAt: new Date(T0.getTime() - 80 * 60000),
        deliveredAt: T0,
      },
      {
        orderId: 'LAU-2210', module: 'laundry', customerId: 'u1', partnerId: 'g1',
        finalTotal: 150000, shipFee: 30000, paymentMethod: 'momo', paymentStatus: 'paid',
        createdAt: T0, deliveredAt: T0,
      },
    ],
    partners: [
      { _id: 'p1', bizName: 'Quán Cơm Cô Ba' },
      { _id: 'g1', bizName: 'Tiệm Giặt Sạch Thơm' },
    ],
    shippers: [{ _id: 's1', fullName: 'Trần Văn Ship' }],
    customers: [{ _id: 'u1', fullName: 'Khách A' }],
    wallets: { 'partner:p1': 500000, 'partner:g1': 300000, 'shipper:s1': 200000, 'user:u1': 0 },
  });

  const service = createService({ repos, config, clock: () => T0, logger: { error() {} } });

  const cases = [
    { label: '1. Thiếu món (có ảnh)', body: { orderId: 'ORD-8842', customerId: 'u1', text: 'Đơn thiếu 1 phần cơm gà, mình có ảnh hộp đồ', evidenceUrls: ['https://x/a.jpg'] } },
    { label: '2. Đồ ăn thiu (MoMo)', body: { orderId: 'ORD-8843', customerId: 'u1', text: 'Bún bò bị thiu, có mùi chua, không ăn được' } },
    { label: '3. Giao muộn 80 phút', body: { orderId: 'ORD-8844', customerId: 'u1', text: 'Giao muộn quá, mình đợi 80 phút' } },
    { label: '4. Giặt là mất 1 áo', body: { orderId: 'LAU-2210', customerId: 'u1', text: 'Tiệm làm mất 1 áo sơ mi của mình', claimedItemValue: 400000, evidenceUrls: ['https://x/b.jpg'] } },
  ];

  for (const c of cases) {
    const out = await service.createCase(c.body);
    console.log('\n=== ' + c.label);
    console.log('  Phân loại      : ' + out.issueType + ' (' + out.severity + ', tin cậy ' + out.confidence + ')');
    console.log('  Bên chịu       : ' + out.decision.liableParty);
    console.log('  Hoàn khách     : ' + fmt(out.refund.amount) + ' qua ' + out.refund.route + ' -> ' + out.refund.status);
    console.log('  Khấu trừ       : ' + fmt(out.deduction.amount) + ' từ ' + (out.deduction.from || 'không ai') + ' -> ' + out.deduction.status);
    console.log('  Xử lý vi phạm  : ' + out.penalty.level);
    console.log('  Trạng thái     : ' + out.status);
    console.log('  Căn cứ         : ' + out.decision.citations.map((x) => x.ref + ' (' + x.doc + ')').join('; '));
    console.log('  Trả lời khách  : ' + String(out.aiDraftReply || '').slice(0, 160) + '...');
  }

  console.log('\n=== Sổ ví sau khi xử lý');
  for (const [k, v] of Object.entries(repos.db.wallets)) console.log('  ' + k + ': ' + fmt(v));

  console.log('\n=== Push đã gửi tới app đối tác/shipper');
  for (const n of repos.db.notifications.filter((x) => x.ownerType !== 'user')) {
    console.log('  -> ' + n.ownerType + ':' + n.ownerId + ' | ' + n.title + ' | ' + String(n.body).slice(0, 90) + '...');
  }
}

run().catch((e) => { console.error(e); process.exit(1); });
