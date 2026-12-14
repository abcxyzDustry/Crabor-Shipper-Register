// XOA TAI KHOAN TEST — giu lai 0796438068 (cua founder).
// Chay:  node -r dotenv/config scripts/delete-test-accounts.js [--dry]
const mongoose = require('mongoose');
const path = require('path');

const KEEP_PHONE = '0796438068';
const DRY = process.argv.includes('--dry');

const URI = require('dotenv').config().parsed.MONGODB_URI;

(async () => {
  await mongoose.connect(URI, { dbName: 'crabor' });
  const db = mongoose.connection.db;

  const models = {
    users:      'users',
    shippers:   'shippers',
    giatlas:    'giatlas',
    giupviecs:  'giupviecs',
    chinashops: 'chinashops',
    foodpartners:'foodpartners',
    ridedrivers:'ridedrivers',
  };

  console.log('\n=== TRUOC KHI XOA ===\n');
  const toDelete = {};

  for (const [label, col] of Object.entries(models)) {
    let all = [];
    try { all = await db.collection(col).find({}, { projection: { phone: 1, email: 1, fullName: 1, name: 1 } }).toArray(); }
    catch (e) { console.log(`  ${label}: loi ${e.message}`); continue; }

    if (!all.length) { console.log(`  ${label}: (rong)`); continue; }
    console.log(`  ${label} (${all.length}):`);
    for (const d of all) {
      const keep = d.phone === KEEP_PHONE;
      console.log(`    ${keep ? 'GUU ' : 'XOA '} ${d.phone}  ${d.email || '(khong email)'}  ${d.fullName || d.name || ''}`);
      if (!keep) (toDelete[col] ||= []).push(d.phone);
    }
  }

  const total = Object.values(toDelete).reduce((n, a) => n + a.length, 0);
  console.log(`\n  => Se xoa ${total} tai khoan, giu ${KEEP_PHONE}\n`);

  if (DRY) { console.log('--dry: KHONG thay doi gi.'); await mongoose.disconnect(); return; }
  if (!total) { console.log('Khong co gi can xoa.'); await mongoose.disconnect(); return; }

  for (const [col, phones] of Object.entries(toDelete)) {
    const r = await db.collection(col).deleteMany({ phone: { $in: phones } });
    console.log(`  ${col}: da xoa ${r.deletedCount}`);
  }

  // Session dang keo theo tai khoan da xoa
  const sess = await db.collection('sessions').deleteMany({
    $or: [
      { 'userPhone': { $ne: KEEP_PHONE } },
      { 'shipperId': { $exists: true } },
      { 'partnerId': { $exists: true } },
    ],
  });
  console.log(`  sessions: da don ${sess.deletedCount}`);

  console.log('\n=== SAU KHI XOA ===\n');
  for (const [label, col] of Object.entries(models)) {
    try {
      const left = await db.collection(col).find({}, { projection: { phone: 1, email: 1 } }).toArray();
      if (left.length) {
        console.log(`  ${label}:`);
        left.forEach(d => console.log(`    ${d.phone}  ${d.email || ''}`));
      }
    } catch {}
  }

  await mongoose.disconnect();
})().catch(e => { console.error('LOI:', e.message); process.exit(1); });