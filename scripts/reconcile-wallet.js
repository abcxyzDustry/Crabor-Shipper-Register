// ============================================================================
//  ĐỐI SOÁT VÍ — so số dư trong tài khoản với tổng giao dịch ledger
//
//  Đây là "bước xác thực mỗi giao dịch" bạn yêu cầu, chạy được bất cứ lúc nào.
//
//  Nguyên tắc kiểm toán: số dư ví PHẢI BẰNG tổng mọi giao dịch credit trừ
//  debit. Lệch là dấu hiệu tiền bị mất/thêm/hoàn sai.
//
//  Chạy: node _reconcile-wallet.js
// ============================================================================
require('dotenv').config();
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { dbName: 'crabor' });
  const db = mongoose.connection.db;

  // Đúng theo enum của walletTxSchema:
  //   vào  : credit, refund, loan_receive
  //   ra  : debit, withdraw, loan_repay, bnpl_pay
  const INFLOW = ['credit', 'refund', 'loan_receive'];
  const OUTFLOW = ['debit', 'withdraw', 'loan_repay', 'bnpl_pay'];

  console.log('=== ĐỐI SOÁT VÍ CRABOR ===');
  console.log(new Date().toLocaleString('vi-VN') + '\n');

  // ── Gom tất cả giao dịch theo chủ sở hữu ──
  const rows = await db.collection('wallettxes').aggregate([
    { $group: {
        _id: { owner: '$ownerId', type: '$ownerType' },
        credit: { $sum: { $cond: [{ $in: ['$type', INFLOW] }, '$amount', 0] } },
        debit:  { $sum: { $cond: [{ $in: ['$type', OUTFLOW] }, '$amount', 0] } },
        n:      { $sum: 1 },
        first:  { $min: '$createdAt' },
        last:   { $max: '$createdAt' },
    }},
    { $sort: { n: -1 }},
  ]).toArray();

  if (!rows.length) {
    console.log('  Chưa có giao dịch nào trong wallettxes.');
    await mongoose.disconnect();
    return;
  }

  // ── Số dư khai báo trong tài khoản ──
  const models = [
    { type: 'user',    label: 'Khách hàng',   col: 'users' },
    { type: 'shipper', label: 'Shipper',      col: 'shippers' },
  ];
  const partnerCols = [
    { col: 'food_partners', label: 'Đối tác Ăn' },
    { col: 'giatla_partners', label: 'Đối tác Giặt Là' },
    { col: 'giupviec_partners', label: 'Đối tác Giúp Việc' },
    { col: 'china_shop_partners', label: 'Đối tác China Shop' },
  ];

  const balances = new Map();
  for (const m of models) {
    for (const d of await db.collection(m.col).find({}, { projection: { walletBalance: 1 } }).toArray()) {
      balances.set(`user:${d._id}` ?? '', d.walletBalance || 0);
    }
  }
  for (const m of models) {
    for (const d of await db.collection(m.col).find({}, { projection: { walletBalance: 1 } }).toArray()) {
      balances.set(`${m.type}:${d._id}`, d.walletBalance || 0);
    }
  }
  for (const p of partnerCols) {
    for (const d of await db.collection(p.col).find({}, { projection: { walletBalance: 1 } }).toArray()) {
      balances.set(`partner:${d._id}`, d.walletBalance || 0);
    }
  }

  console.log('  Chủ sở hữu'.padEnd(30) + 'giao dịch'.padStart(10) + 'ledger'.padStart(16)
    + 'số dư'.padStart(16) + '  lệch');
  console.log('  ' + '-'.repeat(88));

  let mismatch = 0, totalCredit = 0, totalDebit = 0, negatives = 0;

  for (const r of rows) {
    const key = `${r._id.type}:${r._id.owner}`;
    const ledger = (r.credit || 0) - (r.debit || 0);
    const actual = balances.has(key) ? balances.get(key) : null;
    totalCredit += r.credit || 0;
    totalDebit += r.debit || 0;

    let flag = '';
    if (actual === null) {
      flag = 'KHÔNG TÌM THẤY TK';
      mismatch++;
    } else {
      const diff = actual - ledger;
      if (actual < 0) { negatives++; flag += 'SỐ DƯ ÂM '; }
      if (diff !== 0) { mismatch++; flag += `${diff > 0 ? '+' : ''}${diff.toLocaleString('vi-VN')}`; }
    }
    const showActual = actual === null ? '(null)' : actual.toLocaleString('vi-VN');
    console.log('  ' + key.padEnd(30) + String(r.n).padStart(10)
      + ledger.toLocaleString('vi-VN').padStart(16)
      + showActual.padStart(16) + '  ' + (flag || 'OK'));
  }

  console.log('  ' + '-'.repeat(88));
  console.log('  ' + 'TỔNG'.padEnd(30) + ''.padStart(10)
    + (totalCredit - totalDebit).toLocaleString('vi-VN').padStart(16) + ''.padStart(16));
  console.log('');
  console.log(`  Tổng tiền nạp    : ${totalCredit.toLocaleString('vi-VN')}đ`);
  console.log(`  Tổng tiền chi    : ${totalDebit.toLocaleString('vi-VN')}đ`);
  console.log(`  Chủ sở hữu lệch   : ${mismatch}`);
  console.log(`  Số dư âm          : ${negatives}`);

  // ── Kiểm tra lỗi khác ──
  console.log('\n=== LỖI KHÁC ===');

  const negUsers = [];
  const allCols = [...models.map(m => ({ col: m.col, label: m.label })), ...partnerCols];
  for (const { col, label } of allCols) {
    const neg = await db.collection(col).find({ walletBalance: { $lt: 0 } }, { projection: { walletBalance: 1, fullName: 1, phone: 1, bizName: 1 } }).toArray();
    neg.forEach(d => negUsers.push({ label, phone: d.phone, bal: d.walletBalance }));
  }
  console.log(`  Số dư âm         : ${negUsers.length}`);
  negUsers.forEach(u => console.log(`     ${u.label} ${u.phone || ''}: ${u.bal.toLocaleString('vi-VN')}đ`));

  // BNPLTx trùng orderId (mỗi đơn chỉ được trả sau 1 lần)
  const dupOrders = await db.collection('bnpltxes').aggregate([
    { $group: { _id: { u: '$userId', o: '$orderId' }, n: { $sum: 1 }, amt: { $sum: '$amount' } } },
    { $match: { n: { $gt: 1 } } },
  ]).toArray();
  console.log(`  BNPL trùng đơn    : ${dupOrders.length}`);
  dupOrders.forEach(d => console.log(`     orderId=${d._id.o} x${d.n} = ${d.amt.toLocaleString('vi-VN')}đ`));

  // Rút tiền đang chờ (tiền đã trừ ví nhưng chưa chuyển khoản)
  const pend = await db.collection('withdrawrequests').countDocuments({ status: 'pending' });
  console.log(`  Rút tiền chờ duyệt: ${pend} (tiền đã trừ khỏi ví)`);

  // Giao dịch credit trùng số tiền trong 90s — trùng khớp mẫu chống nhân đôi
  const nearDup = await db.collection('wallettxes').aggregate([
    { $match: { type: 'credit', amount: { $gte: 10000 } } },
    { $sort: { ownerId: 1, createdAt: 1 } },
    { $group: {
        _id: { o: '$ownerId', a: '$amount' },
        txs: { $push: { id: '$_id', at: '$createdAt', note: '$note' } },
      } },
    { $match: { 'txs.1': { $exists: true } } },
  ]).toArray();

  let suspicious = 0;
  for (const g of nearDup) {
    for (let i = 1; i < g.txs.length; i++) {
      const gap = (new Date(g.txs[i].at) - new Date(g.txs[i - 1].at)) / 1000;
      if (gap >= 0 && gap <= 90) {
        suspicious++;
        console.log(`     ${g._id.o} ${g._id.a.toLocaleString('vi-VN')}đ cách nhau ${gap.toFixed(0)}s`
          + `  <-- nằm TRONG cửa sổ 90s chống nhân đôi`);
      }
    }
  }
  console.log(`  Giao dịch bị nghi ngờ bỏ sót: ${suspicious}`);

  await mongoose.disconnect();
})().catch(e => { console.log('ERR', e.message); process.exit(1); });