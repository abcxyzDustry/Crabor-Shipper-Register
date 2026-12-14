// Đổi đỏ cũ của trang đăng ký sang bộ màu thương hiệu mới (#B33630).
// Phạm vi CHỈ trang đăng ký — admin / points / agent / payment / coco-widget
// nằm ngoài phạm vi đã thống nhất nên không đụng tới.
const fs = require("fs");
const path = require("path");

const FILES = ["public/register.html", "public/register.js"];

// Đỏ cũ -> đỏ mới. "rgba(232,80,74,·)" là dạng alpha của #E8504A nên phải đổi cùng.
const RULES = [
  [/E8504A/gi, "#B33630"],
  [/C93D37/gi, "#8E2A24"],           // điểm dừng thứ hai của gradient -> đỏ đậm
  [/rgba\(\s*232\s*,\s*80\s*,\s*74\s*/gi, "rgba(179, 54, 48, "],
  [/rgba\(\s*232\s*,\s*80\s*,\s*74\s*\)/gi, "rgba(179, 54, 48)"],
  [/FFF5F5/gi, "#FBEFEE"],          // nền hồng rất nhạt khi hover
];

for (const rel of FILES) {
  const file = path.join(__dirname, "..", rel);
  const before = fs.readFileSync(file, "utf8");
  let s = before;
  let n = 0;
  for (const [re, to] of RULES) {
    s = s.replace(re, (m) => { n++; return to; });
  }
  if (s !== before) fs.writeFileSync(file, s, "utf8");
  console.log("  " + rel.padEnd(24) + n + " the");

  const after = fs.readFileSync(file, "utf8");
  const left = ["E8504A", "c93d37", "fff5f5"].filter((k) =>
    new RegExp(k, "i").test(after));
  console.log("  " + (left.length ? "SAI con " + left.join(",") : "OK  khong con mau cu"));
}