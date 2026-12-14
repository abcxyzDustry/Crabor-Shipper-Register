// Quét nhanh các mẫu nguy hiểm. Chỉ là ĐỂ CÓ GỢI Ý ĐỂ ĐỌC — mọi kết quả
// phải được xác minh tay trước khi sửa, vì quét tự động báo rất nhiều
// false positive (ví dụ eval trong chuỗi test, innerHTML của nội dung tĩnh).
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SKIP = /node_modules|\.git\\|public_backup|\\sandbox\\.*\.js$|\.min\.js$/;

const RULES = [
  // ── Thực thi mã ────────────────────────────────────────────────────────
  ["RCE", /[^.\w]eval\s*\(/g],
  ["RCE", /new\s+Function\s*\(/g],
  ["RCE", /child_process|execSync\s*\(|spawnSync\s*\(/g],
  ["RCE", /\.exec\s*\(\s*`/g],

  // ── XSS ───────────────────────────────────────────────────────────────
  ["XSS", /\.innerHTML\s*=\s*[^;]*\$\{/g],
  ["XSS", /\.innerHTML\s*=\s*[^;]*\+[^;]*(req\.|body\.|params\.|query\.)/g],
  ["XSS", /\.innerHTML\s*=\s*(?!['"`])/g],
  ["XSS", /document\.write\s*\(/g],
  ["XSS", /insertAdjacentHTML\s*\(/g],

  // ── Prototype pollution / merge ───────────────────────────────────────
  ["PP", /Object\.assign\s*\(\s*(req\.body|req\.query|req\.params)/g],
  ["PP", /lodash.*merge|deepMerge|_\.merge\s*\(/g],

  // ── NoSQL injection ───────────────────────────────────────────────────
  ["NOSQL", /\$where\s*:/g],
  ["NOSQL", /findOne\s*\(\s*\{[^}]*\$regex/g],
  ["NOSQL", /\beval\s*\(\s*['"]\$/g],

  // ── Crypto yếu ────────────────────────────────────────────────────────
  ["CRYPTO", /createHash\s*\(\s*['"]md5['"]/gi],
  ["CRYPTO", /createHash\s*\(\s*['"]sha1['"]/gi],
  ["CRYPTO", /crypto\.(randomBytes|pseudoRandomBytes)/g],
  ["CRYPTO", /Math\.random\s*\(\s*\)/g],

  // ── Secret hardcode ───────────────────────────────────────────────────
  ["SECRET", /['"][A-Za-z0-9_\-]{24,}['"]\s*[,)]/g],
  ["SECRET", /(api[_-]?key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"]/gi],

  // ── Xác thực / phân quyền ─────────────────────────────────────────────
  ["AUTHZ", /app\.(get|post|put|patch|delete)\s*\(\s*['"][^'"]*['"]\s*,\s*(?!adminAuth|requireAuth)/g],
  ["AUTHZ", /req\.(session|cookies)\.[A-Za-z]+/g],

  // ── ReDoS ─────────────────────────────────────────────────────────────
  ["REDOS", /\/\^?.*\+.*\$\/[gimsuy]*, *['"]([^'"]*)['"],/g],
];

const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (f.name === "node_modules" || f.name === ".git" || f.name.startsWith("public_backup")) continue;
    const p = path.join(dir, f.name);
    if (SKIP.test(p)) continue;
    if (f.isDirectory()) walk(p);
    else if (/\.(js|ts)$/.test(f.name)) files.push(p);
  }
})(ROOT);

const counts = {};
for (const file of files) {
  let src;
  try { src = fs.readFileSync(file, "utf8"); } catch (_) { continue; }
  const lines = src.split(/\r?\n/);
  for (const [tag, re] of RULES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(src)) !== null) {
      const line = src.slice(0, m.index).split("\n").length;
      const key = tag + "\t" + path.relative(ROOT, file) + "\t" + m[0].trim().slice(0, 60);
      if (counts[key]) { counts[key].n++; continue; }
      counts[key] = { tag, file: path.relative(ROOT, file), line, n: 1, sample: m[0].trim().slice(0, 70) };
    }
  }
}

const order = ["RCE", "XSS", "PP", "NOSQL", "CRYPTO", "SECRET", "AUTHZ", "REDOS"];
for (const tag of order) {
  const rows = Object.values(counts).filter((c) => c.tag === tag).sort((a, b) => b.n - a.n);
  if (!rows.length) continue;
  console.log("\n══ " + tag + " (" + rows.length + " vị trí, " +
    rows.reduce((s, r) => s + r.n, 0) + " lần) ══");
  for (const r of rows.slice(0, 14)) {
    console.log("  " + String(r.n).padStart(3) + "x  " + r.file + ":" + r.line +
      "   " + r.sample.replace(/\s+/g, " "));
  }
  if (rows.length > 14) console.log("  ... và " + (rows.length - 14) + " vị trí khác");
}
console.log("\nTổng: " + Object.keys(counts).length + " vị trí cần đọc tay.");