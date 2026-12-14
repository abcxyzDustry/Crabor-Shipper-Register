// Kiem tra: mat khau trong .env (ADMIN_DEFAULT_PASS) con la mat khau admin
// dang chay hay khong.
//
// CHI DOC. Khong in ra bat ky gia tri mat khau nao — ca ben trong .env va ca
// hash trong DB. Chi ket luon khop / khong khop.
require("dotenv").config();
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

(async () => {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });

  const col = mongoose.connection.collection("admins");
  const admins = await col.find({}, { projection: { username: 1, password: 1, role: 1, lastLogin: 1 } }).toArray();

  console.log("  So tai khoan admin trong DB : " + admins.length);

  const envPass = process.env.ADMIN_DEFAULT_PASS || "";
  console.log("  ADMIN_DEFAULT_PASS trong .env: " + (envPass ? "co gia tri (" + envPass.length + " ky tu)" : "TRONG"));

  for (const a of admins) {
    const isHash = /^\$2[aby]\$/.test(a.password || "");
    let match = null;
    if (envPass && isHash) {
      match = await bcrypt.compare(envPass, a.password);
    }
    console.log("  -----------------------------------------------");
    console.log("  username   : " + a.username);
    console.log("  role       : " + a.role);
    console.log("  password   : " + (isHash ? "bcrypt hash" : "!!! KHONG PHAI HASH !!!"));
    console.log("  lastLogin  : " + (a.lastLogin ? a.lastLogin.toISOString() : "chua dang nhap lan nao"));
    if (isHash && envPass) {
      console.log("  khop voi ADMIN_DEFAULT_PASS? : " + (match ? "CO — mat khau .env van dung" : "KHONG — da doi mat khau"));
    }
  }

  await mongoose.disconnect();
})().catch((e) => {
  console.error("  LOI: " + e.message);
  process.exit(1);
});