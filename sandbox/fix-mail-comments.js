// Sua comment "xanh rung" con sot trong mau email — chuyen thanh "do CRABOR".
// Doi bang node vi PowerShell -replace lam hong dau tieng Viet.
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");

const files = [
  ...fs.readdirSync(path.join(ROOT, "templates", "email")).map(f => path.join("templates", "email", f)),
  "lib/mail-templates.js",
  "sandbox/mail-preview.html",
];

const RULES = [
  ["chữ đen, xanh rừng và san hô chỉ làm màu nhấn", "chữ đen, đỏ CRABOR và san hô chỉ làm màu nhấn"],
  ["xanh rừng và san hô", "đỏ CRABOR và san hô"],
  ["xanh rừng", "đỏ CRABOR"],
  // Comment mo ta token trong mail-templates.js
  ["forest #B33630  dải nhấn", "forest #B33630  đỏ CRABOR — dải nhấn"],
];

let total = 0;
for (const rel of files) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) continue;
  const before = fs.readFileSync(full, "utf8");
  let src = before;
  let n = 0;
  for (const [from, to] of RULES) {
    const parts = src.split(from);
    if (parts.length > 1) { n += parts.length - 1; src = parts.join(to); }
  }
  if (src !== before) {
    fs.writeFileSync(full, src, "utf8");
    console.log(`  ${path.basename(rel).padEnd(30)} ${n} comment`);
    total += n;
  }
}
console.log(`\n  Tong: ${total} comment.`);

// Kiem tra con khong
let left = 0;
for (const rel of files) {
  const full = path.join(ROOT, rel);
  if (!fs.existsSync(full)) continue;
  const s = fs.readFileSync(full, "utf8");
  if (/xanh r(ừ|ư)/i.test(s)) { console.log("  CON: " + rel); left++; }
}
console.log(left === 0 ? "  OK: khong con comment 'xanh rung'." : `  -> ${left} file con`);