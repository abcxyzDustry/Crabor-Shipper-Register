require('dotenv').config();
const mongoose = require('mongoose');

function normalizeUri(raw) {
  const qIdx = raw.indexOf('?');
  const uriNoQ = qIdx >= 0 ? raw.substring(0, qIdx) : raw;
  const uriQ = qIdx >= 0 ? raw.substring(qIdx + 1) : '';
  const uriClean = uriNoQ.replace(/\/+$/, '');
  const pathPart = uriClean.replace(/^mongodb(?:\+srv)?:\/\/[^/]+/, '');
  const hasDb = pathPart.length > 1 && !pathPart.startsWith('/?');
  return (hasDb ? uriClean : uriClean + '/crabor')
    + '?' + (uriQ || 'retryWrites=true&w=majority&appName=Cluster0');
}

function baseJs(o) {
  if (o.module === 'ride') return o.total || 0;
  if (o.module === 'cleaning' || o.serviceType) return o.price || 0;
  return o.deliveryFee || o.shipFee || 15000;
}
function netJs(o) {
  const raw = Math.round(baseJs(o) * 0.7);
  const bear = typeof o.voucherShipperBear === 'number' ? o.voucherShipperBear : 0;
  return Math.max(0, raw - bear);
}

// BAN DA SUA:
// 1) '$r' -> '$__r'
// 2) { $ne: ['$serviceType', null] } tra TRUE khi field thieu trong aggregation
//    -> phai so sanh voi gia tri dac biet
const netAgg = [
  { $addFields: { __b: {
      $switch: {
        branches: [
          { case: { $eq: ['$module', 'ride'] }, then: { $ifNull: ['$total', 0] } },
          { case: { $or: [
              { $eq: ['$module', 'cleaning'] },
              { $ne: [{ $ifNull: ['$serviceType', '__MISSING__'] }, '__MISSING__'] },
          ] }, then: { $ifNull: ['$price', 0] } },
        ],
        // JS dung || nen 0 cung bi coi la falsy (deliveryFee=0 -> rot sang shipFee,
        // shipFee=0 -> rot sang 15000). $ifNull chi NULL/MISSING moi rong nen phai
        // dung $cond so sanh > 0 de mo phong dung nghia ||.
        default: { $cond: [
          { $gt: [{ $ifNull: ['$deliveryFee', 0] }, 0] }, '$deliveryFee',
          { $cond: [
            { $gt: [{ $ifNull: ['$shipFee', 0] }, 0] }, '$shipFee',
            15000,
          ] },
        ] },
      },
  } } },
  { $addFields: { __r: { $round: [{ $multiply: ['$__b', 0.7] }] } } },
  { $addFields: { __n: { $max: [ 0, { $subtract: [
      '$__r', { $ifNull: ['$voucherShipperBear', 0] },
  ] } ] } } },
];

(async () => {
  await mongoose.connect(normalizeUri(process.env.MONGODB_URI));
  const db = mongoose.connection.db;

  const MARK = 'ZZ-FIX-' + Date.now();
  const sid = new mongoose.Types.ObjectId();

  const samples = [
    { module: 'ride', total: 50000, status: 'delivered' },
    { module: 'ride', total: 0, status: 'delivered' },
    { module: 'cleaning', price: 120000, status: 'delivered' },
    { module: 'cleaning', status: 'delivered' },
    { module: 'food', serviceType: 'basic', price: 80000, status: 'delivered' },
    { module: 'food', serviceType: null, price: 99000, status: 'delivered' },   // serviceType ton tai nhung null
    { module: 'food', deliveryFee: 30000, status: 'delivered' },
    { module: 'food', shipFee: 20000, status: 'delivered' },
    { module: 'food', status: 'delivered' },
    { module: 'food', deliveryFee: 30000, voucherShipperBear: 5000, status: 'delivered' },
    { module: 'food', deliveryFee: 1000, voucherShipperBear: 999999, status: 'delivered' },
    { module: 'food', deliveryFee: 0, shipFee: 0, status: 'delivered' },
    { module: 'laundry', estimatedTotal: 99000, shipFee: 12000, status: 'delivered' },
    { module: 'ride', total: 33333, status: 'delivered' },
    { module: 'food', deliveryFee: 21000, status: 'cancelled' },
    { module: 'food', deliveryFee: 21000, status: 'pending' },
  ];

  const docs = samples.map((s, i) => Object.assign({
    _id: new mongoose.Types.ObjectId(), orderId: MARK + '-' + String(i).padStart(2, '0'),
    shipperId: sid, createdAt: new Date(),
  }, s));
  await db.collection('orders').insertMany(docs);

  const agg = await db.collection('orders').aggregate([
    { $match: { shipperId: sid } },
    ...netAgg,
    { $project: { orderId: 1, module: 1, status: 1, __b: 1, __r: 1, __n: 1 } },
    { $sort: { orderId: 1 } },
  ]).toArray();

  const loaded = await db.collection('orders').find({ shipperId: sid }).sort({ orderId: 1 }).toArray();

  console.log('idx  module    status     baseJS  netJS | baseAGG  netAGG | kq');
  console.log('---------------------------------------------------------------');
  let bad = 0;
  for (let i = 0; i < loaded.length; i++) {
    const o = loaded[i], a = agg[i] || {};
    const bj = baseJs(o), nj = netJs(o);
    const ok = (bj === a.__b) && (nj === a.__n);
    if (!ok) bad++;
    console.log(String(i).padStart(3) + '  ' + String(o.module).padEnd(8) +
      String(o.status).padEnd(10) + String(bj).padStart(7) + String(nj).padStart(7) + ' |' +
      String(a.__b).padStart(8) + String(a.__n).padStart(8) + ' | ' + (ok ? 'ok' : 'LECH'));
  }

  // Tong
  const aggTot = await db.collection('orders').aggregate([
    { $match: { shipperId: sid } },
    ...netAgg,
    { $group: { _id: null,
      doneSum: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, '$__n', 0] } },
      count: { $sum: 1 },
      done: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
      cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } } } },
  ]).toArray();
  const t = aggTot[0] || {};

  const jsSum = loaded.filter(o => o.status === 'delivered').reduce((s, o) => s + netJs(o), 0);
  const jsCount = loaded.length;
  const jsDone = loaded.filter(o => o.status === 'delivered').length;
  const jsCxl = loaded.filter(o => o.status === 'cancelled').length;

  console.log('\n=== TONG ===');
  const rows = [
    ['tong thu nhap', jsSum, t.doneSum],
    ['so don', jsCount, t.count],
    ['hoan thanh', jsDone, t.done],
    ['da huy', jsCxl, t.cancelled],
  ];
  let allOk = bad === 0;
  rows.forEach(([n, a, b]) => {
    const ok = a === b; if (!ok) allOk = false;
    console.log('  ' + n.padEnd(14) + 'JS=' + String(a).padStart(8) + '  AGG=' + String(b).padStart(8) + '  ' + (ok ? 'KHOP' : 'LECH'));
  });
  console.log('  don lech tung dong: ' + bad);

  await db.collection('orders').deleteMany({ shipperId: sid });
  const left = await db.collection('orders').countDocuments({ orderId: /^ZZ-FIX-/ });
  console.log('\n[cleanup] con lai don tam: ' + left);

  await mongoose.disconnect();
  console.log('\nKET QUA: ' + (allOk ? 'AGGREGATION KHOP VOI JS — duoc dung' : 'VAN LECH — KHONG dung'));
  if (!allOk) process.exit(1);
})().catch(e => { console.error('LOI: ' + e.message); process.exit(1); });