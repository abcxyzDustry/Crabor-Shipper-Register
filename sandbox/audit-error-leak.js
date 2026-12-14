// Tim route CONG KHAI (khong can dang nhap) ma tra err.message cho client.
// Route can middleware: adminAuth, requireApp, requireSession, executorAuth,
// getSession*, loadSessionFromHeader...
const fs = require("fs");
const path = require("path");
const SRC = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
const L = SRC.split(/\r?\n/);

const AUTH = /adminAuth|requireApp|requireSession|requireAuth|executorAuth|getSession[A-Za-z]*\(|loadSessionFromHeader|requireCustomer|requireShipper|requirePartner|requireUser/;

const hits = [];
for (let i = 0; i < L.length; i++) {
  const m = L[i].match(/app\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]\s*(?:,\s*([^,)]*))?/);
  if (!m) continue;
  const method = m[1].toUpperCase();
  const route = m[2];
  const middleware = (m[3] || "").trim();

  if (AUTH.test(middleware)) continue;               // co bao ve
  if (/\.env|internal|debug/i.test(route)) continue; // route noi bo

  // Quet phan than route (den dong dong ) lay xem co tra err.message khong
  let end = i;
  for (let k = i + 1; k < Math.min(i + 30, L.length); k++) {
    if (/^app\.(get|post|put|patch|delete)\(/.test(L[k])) break;
    end = k;
  }
  const body = L.slice(i, end + 1).join("\n");

  // Lo trường hợp đã bọc bằng [ERR cleaning] -> message chung
  const wrapped = /\[ERR cleaning\]/.test(body) && !/message:\s*err\.message/.test(body);
  if (!/message:\s*["'`]?\s*\+?\s*err(or)?\.message/.test(body)) continue;
  if (wrapped) continue;

  hits.push({ line: i + 1, method, route, sample: (body.match(/message:[^\n]*/) || [""])[0].trim().slice(0, 70) });
}

console.log("  Route cong khai tra err.message cho client: " + hits.length + "\n");
hits.forEach(h => {
  console.log(`  d${h.line}  ${h.method} ${h.route}`);
  console.log(`        ${h.sample}`);
});