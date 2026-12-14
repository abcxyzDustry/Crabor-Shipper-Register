require('dotenv').config();
const mongoose = require('mongoose');
const crypto = require('crypto');
const sig = require('cookie-signature');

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

const SECRET = process.env.SESSION_SECRET;
const cookieFor = sid => 'connect.sid=' + encodeURIComponent('s:' + sig.sign(sid, SECRET));
const cookieObj = () => ({
  originalMaxAge: 604800000, expires: new Date(Date.now() + 604800e3).toISOString(),
  secure: true, httpOnly: true, path: '/', sameSite: 'lax',
});

const B = 'https://crabor.asia';

(async () => {
  const uri = normalizeUri(process.env.MONGODB_URI);
  await mongoose.connect(uri);
  const db = mongoose.connection.db;
  console.log('DB dang test: ' + mongoose.connection.name);
  if (mongoose.connection.name !== 'crabor') { console.error('SAI DB — dung lai'); process.exit(1); }

  const stamp = String(Date.now()).slice(-7);
  const u = await db.collection('users').insertOne({
    fullName: 'ZZ PAGINATION TEST', phone: '0977' + stamp, username: 'zz_pag_' + stamp,
    createdAt: new Date(),
  });
  const p = await db.collection('food_partners').insertOne({
    bizName: 'ZZ QUAN TEST', phone: '0988' + stamp, username: 'zz_quan_' + stamp,
    status: 'approved', rating: 5, ratingCount: 35, totalOrders: 35, createdAt: new Date(),
  });

  // 35 don an co rating
  const orderDocs = [];
  for (let i = 0; i < 35; i++) {
    orderDocs.push({
      orderId: 'ZZ-ORD-' + stamp + '-' + i, customerId: u.insertedId, partnerId: p.insertedId,
      module: 'food', total: 20000, shipFee: 15000, serviceFee: 2000, finalTotal: 37000,
      status: 'delivered', deliveredAt: new Date(),
      ratingPartner: (i % 5) + 1, ratingComment: 'test', ratedAt: new Date(Date.now() - i * 1000),
      customerName: 'KH', items: [{ name: 'Mon', qty: 1, price: 20000 }], createdAt: new Date(),
    });
  }
  await db.collection('orders').insertMany(orderDocs);

  // 40 don don nha
  const cleanDocs = [];
  for (let i = 0; i < 40; i++) {
    cleanDocs.push({
      orderId: 'ZZ-CLN-' + stamp + '-' + i, customerId: u.insertedId,
      shipperId: new mongoose.Types.ObjectId(),
      module: 'cleaning', price: 90000, serviceType: 'basic', status: 'completed',
      createdAt: new Date(Date.now() - i * 3600e3),
    });
  }
  await db.collection('cleaningorders').insertMany(cleanDocs);

  const sid = crypto.randomBytes(24).toString('hex');
  await db.collection('sessions').insertOne({
    _id: sid, session: JSON.stringify(Object.assign({ cookie: cookieObj() }, { userId: String(u.insertedId) })),
    expires: new Date(Date.now() + 3600e3),
  });

  console.log('du lieu: 35 don an co rating, 40 don don nha, user ' + u.insertedId + '\n');

  const H = { 'Content-Type': 'application/json', Cookie: cookieFor(sid) };
  const get = async (label, url) => {
    const r = await fetch(url, { headers: H });
    const j = await r.json().catch(() => ({}));
    const list = j.orders || j.reviews || [];
    return { label, http: r.status, n: list.length, page: j.pagination, dist: j.distribution, msg: j.message };
  };

  const rows = [
    await get('orders/my            ', B + '/api/orders/my'),
    await get('laundry/orders/my    ', B + '/api/laundry/orders/my'),
    await get('cleaning/orders/my   ', B + '/api/cleaning/orders/my'),
    await get('cleaning p1 limit10  ', B + '/api/cleaning/orders/my?page=1&limit=10'),
    await get('cleaning p2 limit10  ', B + '/api/cleaning/orders/my?page=2&limit=10'),
    await get('cleaning p3 limit10  ', B + '/api/cleaning/orders/my?page=3&limit=10'),
    await get('cleaning p99 limit10 ', B + '/api/cleaning/orders/my?page=99&limit=10'),
    await get('food-partners reviews', B + '/api/food-partners/' + p.insertedId + '/reviews'),
    await get('reviews page2 l=10   ', B + '/api/food-partners/' + p.insertedId + '/reviews?page=2&limit=10'),
  ];

  console.log('endpoint                 HTTP  so duoc  pagination');
  console.log('---------------------------------------------------------------');
  for (const r of rows) {
    const pg = r.page ? `${r.page.page}/${r.page.limit} total=${r.page.total} more=${r.page.hasMore}` : '(khong co)';
    console.log('  ' + r.label.padEnd(24) + String(r.http).padStart(4) + String(r.n).padStart(8) + '  ' + pg);
    if (r.msg) console.log('       msg: ' + r.msg);
  }

  const rev = rows[7];
  const distSum = rev.dist ? Object.values(rev.dist).reduce((a, b) => a + b, 0) : 0;
  console.log('\nreviews: nhan ' + rev.n + ' review, tong phan bo sao = ' + distSum + ' (phai = 35)');
  console.log('  ' + (distSum === 35 ? 'DUNG' : 'SAI'));

  const ids1 = rows[3], ids2 = rows[4];
  console.log('\nphan trang don nha: p1=' + ids1.n + ' p2=' + ids2.n + ' p3=' + rows[5].n + ' p99=' + rows[6].n);

  await db.collection('orders').deleteMany({ orderId: new RegExp('^ZZ-ORD-' + stamp) });
  await db.collection('cleaningorders').deleteMany({ orderId: new RegExp('^ZZ-CLN-' + stamp) });
  await db.collection('food_partners').deleteOne({ _id: p.insertedId });
  await db.collection('users').deleteOne({ _id: u.insertedId });
  await db.collection('sessions').deleteOne({ _id: sid });
  const left = await db.collection('orders').countDocuments({ orderId: new RegExp('^ZZ-') });
  console.log('\n[cleanup] don ZZ con lai trong DB: ' + left);

  await mongoose.disconnect();
})().catch(e => { console.error('LOI: ' + e.message); process.exit(1); });