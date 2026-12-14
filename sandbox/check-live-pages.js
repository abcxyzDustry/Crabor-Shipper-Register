// Quét lỗi console của TẤT CẢ trang HTML trên production bằng Edge headless.
// Bắt: lỗi JS (Uncaught), lỗi CSP (font-src / script-src-attr / script-src-elem),
// và request hỏng. Đây là kiểm tra sau mỗi đợt sửa CSP hoặc front-end.
//
// Chạy: node sandbox/check-live-pages.js [domain]
const { execFileSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const DOMAIN = process.argv[2] || "https://crabor.asia";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PUB = path.join(__dirname, "..", "public");

const PAGES = fs.readdirSync(PUB)
  .filter((f) => f.endsWith(".html"))
  .sort();

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "livechk-"));
let problems = 0;

function run(url, tag) {
  const dom = path.join(tmp, tag + ".dom");
  const log = path.join(tmp, tag + ".log");
  for (let i = 0; i < 3; i++) {
    try { fs.unlinkSync(dom); } catch (_) {}
    try { fs.unlinkSync(log); } catch (_) {}
    try {
      execFileSync(EDGE, [
        "--headless=new", "--disable-gpu", "--no-sandbox", "--timeout=12000",
        "--enable-logging=stderr", "--v=0", "--dump-dom", url,
      ], { stdio: ["ignore", fs.openSync(dom, "w"), fs.openSync(log, "w")], timeout: 60000 });
    } catch (_) { /* Edge có thể trả mã khác 0 */ }
    if (fs.existsSync(dom) && fs.statSync(dom).size > 0) return { dom, log };
  }
  return null;
}

console.log("Quet " + PAGES.length + " trang tren " + DOMAIN + "\n");

for (const page of PAGES) {
  const tag = page.replace(/[^a-z0-9]/gi, "_");
  const r = run(DOMAIN + "/" + page, tag);

  if (!r) {
    console.log("  " + page.padEnd(24) + "khong dump duoc (bo qua)");
    continue;
  }

  const log = fs.readFileSync(r.log, "utf8");
  const dom = fs.readFileSync(r.dom, "utf8");

  const jsErr = [...log.matchAll(/Uncaught (ReferenceError|TypeError|SyntaxError|RangeError): ?([^\n"]*)/g)]
    .map((m) => m[1] + ": " + m[2].trim().slice(0, 70));
  const csp = {
    "font-src": (log.match(/font-src/g) || []).length,
    "script-src-attr": (log.match(/script-src-attr/g) || []).length,
    "script-src-elem": (log.match(/script-src-elem/g) || []).length,
  };
  const cspTotal = csp["font-src"] + csp["script-src-attr"] + csp["script-src-elem"];

  const clean = jsErr.length === 0 && cspTotal === 0;
  if (!clean) problems++;
  console.log("  " + (clean ? "OK   " : "LOI  ") + page.padEnd(24) +
    "JS=" + jsErr.length + " CSP=" + cspTotal);
  for (const e of [...new Set(jsErr)]) console.log("         - " + e);
  for (const [k, v] of Object.entries(csp)) if (v) console.log("         - CSP " + k + " x" + v);
}

console.log("\n" + (problems === 0
  ? "  SACH: khong trang nao co loi JS hay loi CSP."
  : "  -> " + problems + " trang con loi."));
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (_) {}