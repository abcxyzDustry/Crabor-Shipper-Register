// Dọn bản ghi test do tôi tạo nhầm trong DB production lúc kiểm thử.
// CHỈ xoá đúng số điện thoại 0912345678 — không đụng dữ liệu thật.
// Chạy:  node sandbox/cleanup-test-user.js          (chỉ xem, KHÔNG xoá)
//        node sandbox/cleanup-test-user.js --delete (mới thực sự xoá)
require("dotenv").config();
const { MongoClient } = require("mongodb");

const TEST_PHONE = "0912345678";
const doDelete = process.argv.includes("--delete");

(async () => {
  const c = await MongoClient.connect(process.env.MONGODB_URI);
  const db = c.db(process.env.MONGODB_DB || "crabor");
  const users = db.collection("users");

  const docs = await users
    .find({ phone: TEST_PHONE })
    .project({ phone: 1, fullName: 1, createdAt: 1, walletBalance: 1 })
    .toArray();

  console.log("  Số điện thoại tìm: " + TEST_PHONE);
  console.log("  Số bản ghi tìm thấy: " + docs.length);

  for (const d of docs) {
    console.log("    _id=" + d._id +
      " | fullName=" + JSON.stringify(d.fullName) +
      " | wallet=" + (d.walletBalance ?? 0) +
      " | createdAt=" + (d.createdAt ?? "-"));
  }

  if (!docs.length) {
    console.log("  Không có gì cần xoá.");
  } else if (!doDelete) {
    console.log("  Chưa xoá. Thêm --delete nếu thực sự muốn xoá.");
  } else {
    const r = await users.deleteMany({ phone: TEST_PHONE });
    console.log("  ĐÃ XOÁ " + r.deletedCount + " bản ghi.");
  }

  await c.close();
})().catch((e) => { console.error("  LỖI:", e.message); process.exit(1); });