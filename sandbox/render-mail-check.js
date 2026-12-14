// Render mau mail de KIEM TRA MAU THAT — khong gui that ra ngoai.
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const m = require(path.join(ROOT, "lib", "mail-templates.js"));

const OLD = /#(1A3C2B|9EFFBF|1a3c2b|9effbf)/gi;
const NEW = /#(B33630|e9b6b4)/gi;

function report(name, html) {
  const old = (html.match(OLD) || []).length;
  const nw = (html.match(NEW) || []).length;
  console.log(`  ${name.padEnd(20)} do moi x${String(nw).padStart(2)} | xanh cu x${old} | ${html.length} ky tu`);
  return html;
}

console.log("\n=== RENDER TUNG MAU ===");
const out = {};
try {
  out.otp = report("otp", m.otpEmail({ to: "kh@example.com", name: "Nguyễn Văn A", code: "123456", purpose: "login" }).html);
} catch (e) { console.log("  otp: loi " + e.message); }

try {
  out.reset = report("resetPassword", m.resetPasswordEmail({ to: "kh@example.com", name: "Nguyễn Văn A", resetUrl: "https://crabor.asia/reset?t=abc" }).html);
} catch (e) { console.log("  reset: loi " + e.message); }

try {
  out.reg = report("registration", m.registrationEmail({ to: "kh@example.com", name: "Nguyễn Văn A", type: "shipper" }).html);
} catch (e) { console.log("  registration: loi " + e.message); }

try {
  out.due = report("walletDue", m.walletDueEmail({ to: "kh@example.com", name: "Nguyễn Văn A", amount: 50000, dueDate: "20/10/2026", orderCode: "ORD-123" }).html);
} catch (e) { console.log("  walletDue: loi " + e.message); }

// Luu ra file de mo xem
const outDir = process.env.TEMP;
fs.writeFileSync(path.join(outDir, "mail-check.html"),
  Object.values(out).join("\n<hr style='margin:20px'>\n"));
console.log(`\n  Da luu mau tong hop: ${path.join(outDir, "mail-check.html")}`);

const totalOld = Object.values(out).reduce((a, h) => a + (h.match(OLD) || []).length, 0);
console.log(totalOld === 0
  ? "  OK: mau render ra khong con xanh la nao."
  : `  CAN XEM: ${totalOld} mau xanh con trong HTML render.`);