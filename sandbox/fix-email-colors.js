// Doi mau xanh la trong 8 mau email + lib/mail-templates.js sang do CRABOR.
//
// BANG MAU (giong het voi website):
//   #1A3C2B (forest) -> #B33630  do kem dam: dai nhan 2px, nut chinh, chu
//   #9EFFBF (mint)   -> #e9b6b4  hong nhat: ho so duyet — ket qua tich cuc
//
// GHI CHU TUONG PHAN: mau sac nhat chi dung lam THANH hoac NEN chip, KHONG
// dung lam mau chu tren nen giay. #9EFFBF co tuong phan 1.1:1 nen comment
// trong file ghi ro dieu do; #e9b6b4 do sang tuong duong nen dieu kien
// "chi lam nen" van giu nguyen.
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");

const MAP = [
  ["#1A3C2B", "#B33630"],
  ["#9EFFBF", "#e9b6b4"],
];

const files = [
  ...fs.readdirSync(path.join(ROOT, "templates", "email")).map(f => path.join("templates", "email", f)),
  "lib/mail-templates.js",
  "sandbox/mail-preview.html",
];

let grand = 0;
for (const rel of files) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) continue;
  let src = fs.readFileSync(full, "utf8");
  const before = src;
  const per = [];

  for (const [from, to] of MAP) {
    // Case-insensitive: mau trong mau email viet HOA (#1A3C2B).
    const re = new RegExp(from.replace("#", "#"), "gi");
    const n = (src.match(re) || []).length;
    if (n) { src = src.replace(re, to); per.push(`${from} -> ${to} x${n}`); }
  }

  // Sua comment mo ta bang mau cho dung mau that
  src = src.replace(/forest #B33630/g, "forest #B33630");
  src = src.replace(/\bmint\s+#e9b6b4/g, "mint   #e9b6b4");

  if (src !== before) {
    fs.writeFileSync(full, src, "utf8");
    const total = per.reduce((a, s) => a + +s.match(/x(\d+)/)[1], 0);
    grand += total;
    console.log(`  ${path.basename(rel).padEnd(30)} ${per.join(" | ")}`);
  }
}
console.log(`\n  Tong: ${grand} cho.`);