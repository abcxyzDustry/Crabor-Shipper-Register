// Mo phong DUNG logic OrdersScreen vua sua: GOP 3 nguon (orders / laundryorders /
// cleaningorders), moi nguon phan trang RIENG, merge + sap xep lai theo createdAt.
//
// Bai cua ban "test-app-pagination" chi goi /api/orders/my nen khong kiem tra
// duoc giac/don nha — dung 2/4 module.
//
// LUU Y QUAN TRONG: cleanup nam trong `finally`. Bai cu bi crash giua chung
// (loi logic) nen du lieu tam con lai trong DB production; bay gi du lieu tam
// duoc danh sach ID tuong minh + verify lai sau khi xoa.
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
  const stamp = String(Date.now()).slice(-7);
  const created = { orders: [], laundryorders: [], cleaningorders: [] };
  let uid = null, sid = null;

  try {
    await mongoose.connect(normalizeUri(process.env.MONGODB_URI));
    const db = mongoose.connection.db;
    if (mongoose.connection.name !== 'crabor') { console.error('SAI DB'); process.exit(1); }

    const u = await db.collection('users').insertOne({
      fullName: 'ZZ APP TEST', phone: '0970' + stamp, username: 'zz_app_' + stamp, createdAt: new Date(),
    });
    uid = u.insertedId;

    // Xen ke 4 module theo thoi gian de kiem tra thu tu sap xep
    const T0 = Date.now();
    const at = i => new Date(T0 - i * 3600e3);

    const N = { orders: 25, laundry: 22, cleaning: 12 };
    const TOTAL = N.orders + N.laundry + N.cleaning;   // 59

    const docs = [];
    for (let i = 0; i < N.orders; i++) {
      const isRide = i % 2 === 1;
      docs.push({
        orderId: (isRide ? 'ZZRIDE-' : 'ZZFOOD-') + stamp + '-' + String(i).padStart(2, '0'),
        customerId: uid, module: isRide ? 'ride' : 'food',
        items: [{ name: isRide ? 'Xe may' : 'Mon ' + i, qty: 1, price: 30000 }],
        total: isRide ? 35000 : 45000, shipFee: 15000, serviceFee: 0, finalTotal: isRide ? 35000 : 60000,
        discount: 0, status: 'delivered', deliveredAt: at(i),
        partnerName: isRide ? 'Tai xe' : 'Quan ' + i,
        customerName: 'KH', createdAt: at(i),
      });
    }
    created.orders = docs.map(d => d.orderId);
    await db.collection('orders').insertMany(docs);

    const lau = [];
    for (let i = 0; i < N.laundry; i++) {
      lau.push({
        orderId: 'ZZLAU-' + stamp + '-' + String(i).padStart(2, '0'),
        customerId: uid, partnerName: 'Tiem ' + i, packageName: 'Goi 5kg',
        estimatedTotal: 90000, finalTotal: 105000, shipFee: 15000, discount: 0,
        status: i % 3 === 0 ? 'washing' : 'delivered',
        createdAt: at(i * 1.5),
      });
    }
    created.laundryorders = lau.map(d => d.orderId);
    await db.collection('laundryorders').insertMany(lau);

    const cln = [];
    for (let i = 0; i < N.cleaning; i++) {
      cln.push({
        orderId: 'ZZCLN-' + stamp + '-' + String(i).padStart(2, '0'),
        customerId: uid, module: 'cleaning', serviceName: 'Don nha co ban',
        serviceType: 'basic', price: 90000, discount: 0, finalTotal: 90000,
        status: i % 2 === 0 ? 'in_progress' : 'completed',
        createdAt: at(i * 2),
      });
    }
    created.cleaningorders = cln.map(d => d.orderId);
    await db.collection('cleaningorders').insertMany(cln);

    sid = crypto.randomBytes(24).toString('hex');
    await db.collection('sessions').insertOne({
      _id: sid, session: JSON.stringify(Object.assign({ cookie: cookieObj() }, { userId: String(uid) })),
      expires: new Date(Date.now() + 3600e3),
    });

    const H = { 'Content-Type': 'application/json', Cookie: cookieFor(sid) };
    const get = (path, page, limit) =>
      fetch(B + path + '?page=' + page + '&limit=' + limit, { headers: H }).then(r => r.json());

    // --- logic giong het OrdersScreen ---
    const SOURCES = [
      { key: 'orders' },
      { key: 'laundry', fixedModule: 'laundry', path: '/api/laundry/orders/my' },
      { key: 'cleaning', fixedModule: 'cleaning', path: '/api/cleaning/orders/my' },
    ];
    for (const s of SOURCES) if (!s.path) s.path = '/api/orders/my';

    const normalize = (o, src) => {
      const module = src.fixedModule || o.module || src.key;
      const name = o.serviceName || o.packageName || o.serviceType;
      const items = (o.items && o.items.length) ? o.items
        : (name ? [{ name, qty: 1, price: Number(o.price || o.estimatedTotal || o.finalTotal || 0) }] : []);
      return Object.assign({}, o, {
        module, items,
        shipFee: Number(o.shipFee) || 0,
        serviceFee: Number(o.serviceFee) || 0,
        discount: Number(o.discount) || 0,
        finalTotal: o.finalTotal != null ? Number(o.finalTotal)
          : Number((o.estimatedTotal ?? o.total ?? o.price ?? 0)),
        _key: o.orderId || (src.key + '-' + o._id),
      });
    };
    const sortDesc = l => [...l].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    const mergeUnique = (...groups) => {
      const seen = new Set(); const out = [];
      for (const g of groups) for (const o of g) { if (!seen.has(o._key)) { seen.add(o._key); out.push(o); } }
      return sortDesc(out);
    };

    let pages = {};
    let orders = [];
    const PAGE_SIZE = 20;
    const count = () => ({
      food: orders.filter(o => o.module === 'food').length,
      ride: orders.filter(o => o.module === 'ride').length,
      laundry: orders.filter(o => o.module === 'laundry').length,
      cleaning: orders.filter(o => o.module === 'cleaning').length,
    });

    // trang 1: moi nguon trang 1
    const r1 = await Promise.all(SOURCES.map(async s => ({ s, res: await get(s.path, 1, PAGE_SIZE) })));
    const lists = [];
    for (const { s, res } of r1) {
      const pg = res.pagination || {}; const list = res.orders || [];
      pages[s.key] = { page: pg.page || 1, hasMore: !!pg.hasMore, total: pg.total ?? list.length };
      lists.push(list.map(o => normalize(o, s)));
    }
    orders = mergeUnique(...lists);
    console.log('trang 1 : nhan ' + orders.length + ' don  ' + JSON.stringify(count()));
    console.log('          pages ' + JSON.stringify(pages));

    // bam "Xem them": chi tai trang ke cua nguon CON trang
    let tap = 0;
    while (Object.values(pages).some(p => p.hasMore) && tap < 10) {
      tap++;
      const targets = SOURCES.filter(s => pages[s.key].hasMore);
      const res2 = await Promise.all(
        targets.map(async s => ({ key: s.key, res: await get(s.path, pages[s.key].page + 1, PAGE_SIZE) }))
      );
      const npx = { ...pages }; const fresh = {};
      for (const { key, res } of res2) {
        const pg = res.pagination || {}; const list = res.orders || [];
        npx[key] = { page: pg.page || npx[key].page + 1, hasMore: !!pg.hasMore, total: pg.total ?? npx[key].total };
        fresh[key] = list.map(o => normalize(o, SOURCES.find(s => s.key === key)));
      }
      pages = npx;
      orders = mergeUnique(orders, ...Object.values(fresh));   // khong .flat()
      console.log('bam ' + tap + ' (' + targets.map(s => s.key).join('+') + ')'
        + ' -> tong=' + orders.length + '  ' + JSON.stringify(count()));
    }

    console.log('\n=== KIEM TRA ===');
    const c = count();
    console.log('  food     : ' + c.food + ' / 13');
    console.log('  ride     : ' + c.ride + ' / 12');
    console.log('  laundry  : ' + c.laundry + ' / 22');
    console.log('  cleaning : ' + c.cleaning + ' / 12');
    console.log('  TONG     : ' + orders.length + ' / ' + TOTAL);
    const keys = new Set(orders.map(o => o._key));
    console.log('  key duy nhat : ' + (keys.size === orders.length ? 'DUNG' : 'TRUNG << LOH'));
    console.log('  sap xep giam dan: ' + (orders.every((o, i) => i === 0 ||
      new Date(orders[i - 1].createdAt) >= new Date(o.createdAt)) ? 'DUNG' : 'SAI << LOH'));
    console.log('  du 4 module    : ' + (c.food && c.ride && c.laundry && c.cleaning ? 'DU' : 'THIEU << LOH'));
    const lp = orders.find(o => o.module === 'laundry' && o.items.length);
    const cp = orders.find(o => o.module === 'cleaning' && o.items.length);
    console.log('  items gia ta   : laundry="' + (lp && lp.items[0].name) + '" cleaning="' + (cp && cp.items[0].name) + '"');
    const pass = orders.length === TOTAL && keys.size === TOTAL && c.food && c.ride && c.laundry && c.cleaning;
    console.log('  KET QUA        : ' + (pass ? 'PASS' : 'FAIL'));
    if (!pass) process.exitCode = 1;

  } finally {
    // Cleanup luon chay, ke ca khi test loi giua chung
    if (mongoose.connection.readyState === 1) {
      const db = mongoose.connection.db;
      for (const col of Object.keys(created)) {
        const ids = created[col];
        if (!ids.length) continue;
        const r = await db.collection(col).deleteMany({ orderId: { $in: ids } });
        console.log('\n[cleanup] ' + col + ': xoa ' + r.deletedCount + '/' + ids.length);
      }
      if (uid) await db.collection('users').deleteOne({ _id: uid });
      if (sid) await db.collection('sessions').deleteOne({ _id: sid });

      let left = 0;
      for (const col of ['orders', 'laundryorders', 'cleaningorders']) {
        left += await db.collection(col).countDocuments({ orderId: /^ZZ/ });
      }
      console.log('[cleanup] con ' + left + ' don ZZ  '
        + (left === 0 ? '(sach)' : '<<< VAN CON, CAN XOA TAY'));
      if (left !== 0) process.exitCode = 1;
    }
    await mongoose.disconnect();
  }
})().catch(e => { console.error('LOI: ' + e.message); process.exit(1); });