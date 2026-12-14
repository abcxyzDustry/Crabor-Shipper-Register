// Gỡ hoạ tiết "ô gạch" (mosaic) ra khỏi nền các trang.
//
// Hoạ tiết này là một ô SVG 240×240 chứa các hình chữ nhật xếp lệch nhau
// (--mosaic). Nó được áp cho `background-image` của body ở landing.css,
// register.css, payment.css và thêm .welcome-head/.welcome-body ở register.css.
// Yêu cầu: bỏ hoạ tiết, GIỮ NỀN GIẤY (--paper / #F7F7F5 / #FFFFFF).
//
// Cách làm: xoá đúng khối thuộc tính nền gắn với mosaic, để lại background-color.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FILES = ["public/landing.css", "public/register.css", "public/payment.css"];

// Thuộc tính chỉ có tác dụng kèm mosaic
const FOLLOWERS = [
  /^background-repeat:\s*repeat\s*;?\s*$/,
  /^background-size:\s*240px\s+240px\s*;?\s*$/,
  /^background-attachment:\s*fixed\s*;?\s*$/,
];
const isMosaicImage = (l) =>
  /background-image:\s*[^;]*(--mosaic|data:image\/svg)/.test(l) &&
  !/cta|orbit|grid-line/i.test(l); // không đụng các hoạ tiết khác

let total = 0;
for (const rel of FILES) {
  const file = path.join(ROOT, rel);
  const src = fs.readFileSync(file, "utf8");
  const lines = src.split(/\r?\n/);
  const out = [];
  let removed = 0;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];

    // 1. Dòng khai báo biến --mosaic (bỏ luôn, không dùng nữa)
    if (/--mosaic\s*:/.test(l)) { removed++; continue; }

    // 2. background-image của mosaic + các thuộc tính đi kèm ngay sau
    if (isMosaicImage(l)) {
      removed++;
      let j = i + 1;
      while (j < lines.length && FOLLOWERS.some((re) => re.test(lines[j].trim()))) {
        removed++; j++;
      }
      i = j - 1;
      continue;
    }

    out.push(l);
  }

  // 3. Dọn khối rỗng còn sót: ":root {\n}" hoặc "sel {\n}"
  let cleaned = out.join("\n");
  const before = cleaned.length;
  cleaned = cleaned
    .replace(/^[ \t]*:root[ \t]*\{\s*\n\s*\}/gm, "")
    .replace(/\.welcome-head \{\s*\n\s*\}/g, ".welcome-head {}")
    .replace(/\.welcome-body \{\s*\n\s*\}/g, ".welcome-body {}");
  // dọn dòng trống dư thừa từ khối đã xoá
  cleaned = cleaned.replace(/\n{3,}/g, "\n\n");

  fs.writeFileSync(file, cleaned, "utf8");
  total += removed;
  console.log("  " + rel.padEnd(22) + "gỡ " + removed + " dòng" +
    (before !== cleaned.length ? "  (rút gọn thêm " + (before - cleaned.length) + " ký tự)" : ""));
}

// Kiểm tra còn sót không
console.log("\n=== KIỂM TRA ===");
let left = 0;
for (const rel of FILES) {
  const s = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const n = (s.match(/--mosaic|data:image\/svg/g) || []).length;
  const tile = (s.match(/background-size:\s*240px\s+240px/g) || []).length;
  if (n || tile) { console.log("  SOT " + rel + ": mosaic/svg=" + n + " tile=" + tile); left++; }
  else console.log("  OK   " + rel + " sach hoa tiet o gach");
}
console.log(left === 0 ? "\n  Da go sach o ca 3 file CSS." : "\n  -> con " + left + " file");
console.log("  Tong da go: " + total + " dong.");