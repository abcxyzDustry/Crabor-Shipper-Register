// Tăng version cache-bust cho các file đã sửa.
// Không làm thì trình duyệt vẫn dùng bản cũ (Cloudflare cache 4 giờ, ?v= giữ nguyên
// nên URL không đổi) và người dùng "không thấy thay đổi gì".
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
// Chỉ phần số, chuẩn hoá mọi tham chiếu về dạng ?v=<so>
const V = "20261009d";

const PAGES = ["index.html", "user.html", "shipper.html", "partner.html",
               "vi-tra-sau.html", "register.html"];

// file -> version cu (regex so khop moi dau ?v hoac ?v=)
const ASSETS = [
  ["landing.js",    "20261002b"],
  ["landing.css",   "20261009c"],
  ["register.js",   "20261008a"],
  ["register.css",  "20261009c"],
  ["coco-widget.js","20261002b"],
];

let changed = 0;
for (const page of PAGES) {
  const file = path.join(ROOT, "public", page);
  let s = fs.readFileSync(file, "utf8");
  const before = s;

  for (const [asset, oldV] of ASSETS) {
    // Khoá cả dạng ?v<so>, ?v=<so> lẫn dạng hỏng ?vv<so> do lần chạy trước sinh ra
    const re = new RegExp("(/" + asset.replace(".", "\\.") + ")\\?v+v?=?[0-9a-z]*", "g");
    s = s.replace(re, (m, p1) => p1 + "?v=" + V);
  }

  if (s !== before) { fs.writeFileSync(file, s, "utf8"); changed++; }

  const refs = (s.match(/\/(landing|register)\.(js|css)\?v=?[0-9a-z]+/g) || [])
    .map((r) => r.replace(/^\//, ""));
  console.log("  " + page.padEnd(16) + refs.join("  "));
}

console.log("\n  version moi: " + V);
console.log("  " + changed + "/" + PAGES.length + " trang da doi.");

// Khong du lai version cu
console.log("\n=== KIEM TRA CON VERSION CU ===");
let stale = 0;
for (const page of PAGES) {
  const s = fs.readFileSync(path.join(ROOT, "public", page), "utf8");
  for (const [asset, oldV] of ASSETS) {
    if (new RegExp("/" + asset.replace(".", "\\.") + "\\?v=?" + oldV).test(s)) {
      console.log("  CON CU: " + page + " -> " + asset);
      stale++;
    }
  }
}
console.log(stale === 0 ? "  sach - khong con tham chieu version cu" : "  -> " + stale + " tham chieu cu");