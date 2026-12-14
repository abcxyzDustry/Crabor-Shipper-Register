// Gỡ 10 mục điều khoản viết tay trong popup của register.html.
// Nội dung sẽ do register.js dựng từ legal-policy.js (nguồn DOCX v21).
const fs = require("fs");
const path = require("path");
const FILE = path.join(__dirname, "..", "public", "register.html");

// Marker co y KHONG co dau tieng Viet.
const START = '<h3 style="color:#E8504A;margin-bottom:12px;font-size:1rem">';
const END = '<!-- Scroll indicator -->';

let s = fs.readFileSync(FILE, "utf8");
const a = s.indexOf(START);
const b = s.indexOf(END);
if (a < 0 || b < 0 || b <= a) {
  console.error("  Khong tim thay khoi 10 muc.  START=" + a + "  END=" + b);
  process.exit(1);
}

const note =
  '<!-- Nội dung điều khoản do register.js dựng từ public/legal-policy.js,\n' +
  '          sinh tự động từ DOCX CRABOR_Bo_Chinh_Sach_Phap_Ly_v21.docx.\n' +
  '          Không viết tay ở đây, sửa docx rồi chạy lại sandbox/build-legal-policy.js. -->\n' +
  '          <div class="legal-doc" id="legalDoc"></div>\n          ';

s = s.slice(0, a) + note + s.slice(b);
fs.writeFileSync(FILE, s, "utf8");

const after = fs.readFileSync(FILE, "utf8");
const checks = [
  ["da go 10 muc viet tay", !after.includes("ĐIỀU KHOẢN HỢP TÁC") && !after.includes("SHIPPER EARLY BIRD")],
  ["con container #legalDoc", after.includes('id="legalDoc"')],
  ["con giu hint keo xuong", after.includes('id="legalScrollHint"')],
  ["con giu #legalContent", after.includes('id="legalContent"')],
  ["con nut #btnAgree", after.includes('id="btnAgree"')],
  ["nap legal-policy.js", after.includes("legal-policy.js")],
];
for (const [n, ok] of checks) console.log("  " + (ok ? "OK  " : "SAI ") + n);
console.log("\n  register.html: " + after.split(/\r?\n/).length + " dong");