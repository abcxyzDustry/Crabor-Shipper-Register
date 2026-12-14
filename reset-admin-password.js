// Đặt lại mật khẩu tài khoản admin CRABOR (collection `admins`).
// KHÔNG in mật khẩu ra log/terminal.
//
// Cách dùng (PowerShell):
//   $env:NEW_ADMIN_PASSWORD = "mat-khau-moi-strong"
//   cd C:\Users\Admin\Downloads\gg\Crabor-Shipper-Register
//   node reset-admin-password.js            # reset user 'admin'
//   node reset-admin-password.js otheruser  # reset user khác
require('dotenv').config();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const username = process.argv[2] || 'admin';
const newPass = process.env.NEW_ADMIN_PASSWORD || '';

if (newPass.length < 12) {
  console.error('Cần đặt biến môi trường NEW_ADMIN_PASSWORD (>= 12 ký tự).');
  console.error('Ví dụ: $env:NEW_ADMIN_PASSWORD = "mat-khau-moi-123456"');
  process.exit(1);
}

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15000, dbName: process.env.MONGODB_DB || 'crabor' });
  const db = mongoose.connection.db;
  const admins = db.collection('admins');

  const before = await admins.findOne({ username });
  if (!before) {
    console.error(`Không tìm thấy admin username="${username}".`);
    const all = await admins.find({}, { projection: { username: 1, role: 1 } }).limit(20).toArray();
    console.error('Các admin hiện có:', JSON.stringify(all));
    await mongoose.disconnect();
    process.exit(1);
  }

  const hash = bcrypt.hashSync(newPass, 10);
  const r = await admins.updateOne(
    { username },
    { $set: { password: hash, updatedAt: new Date() }, $unset: { passwordHash: '' } }
  );

  console.log(`Đã đặt lại mật khẩu cho "${username}" (matched=${r.matchedCount}, modified=${r.modifiedCount}).`);
  console.log('Mật khẩu mới đã được mã hóa bcrypt — không hiển thị ở đây.');
  console.log('Đăng nhập lại bằng: username=' + username + ' / mật khẩu vừa đặt trong NEW_ADMIN_PASSWORD.');
  await mongoose.disconnect();
  process.exit(0);
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
