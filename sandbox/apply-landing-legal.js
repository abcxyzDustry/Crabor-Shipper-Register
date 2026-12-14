// Cat khoi dieu khoan cu (TOS + PRIVACY + 2 ham build) trong landing.js
// va thay bang noi dung doc tu public/legal-policy.js.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FILE = path.join(ROOT, "public", "landing.js");

const START = "/* ── ĐIỀU KHOẢN PHÁP LÝ";
const END = "  function buildFaq() {";

let src = fs.readFileSync(FILE, "utf8");

const a = src.indexOf(START);
const b = src.indexOf(END);
if (a < 0 || b < 0 || b <= a) {
  console.error("  Khong tim thay moc can thay.");
  console.error("  START=" + a + "  END=" + b);
  process.exit(1);
}

const block = fs.readFileSync(
  path.join(process.env.TEMP || "C:\\Users\\Admin\\AppData\\Local\\Temp",
            "opencode", "landing-legal-block.js"), "utf8");

// Block đã chứa sẵn buildTos và buildPrivacy nên không ghép thêm.
src = src.slice(0, a) + block.replace(/\n+$/, "\n\n") + src.slice(b);
fs.writeFileSync(FILE, src, "utf8");

// ── Kiem tra ─────────────────────────────────────────────────────────────────
const after = fs.readFileSync(FILE, "utf8");
const checks = [
  ["mang TOS/Privacy cu da go", !after.includes("var TOS = [") && !after.includes("var PRIVACY = [")],
  ["buildTos dung renderer chung (R.build)", after.includes("R.build(legalRole)")],
  ["buildPrivacy dung PHAN VI", after.includes("R.privacy()")],
  ["buildFaq giu nguyen", after.includes("function buildFaq()")],
  ["khong con ham cu da go", !/legalRoleCfg|legalHeadHtml|legalPartHtml|escHtml/.test(after)],
  ["khong con '#9EFFBF'", !after.includes("9EFFBF")],
];
for (const [name, ok] of checks) console.log("  " + (ok ? "OK  " : "SAI ") + name);

const lines = after.split(/\r?\n/).length;
console.log("\n  landing.js: " + lines + " dong");
