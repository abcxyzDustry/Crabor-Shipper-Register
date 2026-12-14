// Tach cac khoi <script> inline ra file .js de bo duoc 'unsafe-inline' khoi CSP.
//
// CACH LAM:
//   <script> ...code... </script>   ->   <script src="ten.js"></script>
// va ghi code do ra file.
//
// LUU Y QUAN TRONG:
//   1. Chi tach khoi KHONG co thuoc tinh `src` (nen inline that).
//   2. Khong tach khoi ld+json — do la du lieu, khong phai ma chay.
//   3. Code co the chua `</script>` trong chuoi -> phai dung parser theo dau
//      HTML, khong dung regex thong thuong. Regex se cat nham o chuoi text.
const fs = require("fs");
const path = require("path");

const PUBLIC = path.join(__dirname, "..", "public");
const file = process.argv[2];
const outName = process.argv[3];
const verbose = process.argv.includes("--dry");

if (!file || !outName) {
  console.log("  Dung: node sandbox/extract-inline-scripts.js <file.html> <ten.js> [--dry]");
  process.exit(0);
}

const full = path.join(PUBLIC, file);
const html = fs.readFileSync(full, "utf8");

// ── Tim cac khoi script inline bang quet ky tu ────────────────────────
const blocks = [];
let i = 0;
while (i < html.length) {
  const lt = html.indexOf("<script", i);
  if (lt < 0) break;
  const gt = html.indexOf(">", lt);
  if (gt < 0) break;

  const attrs = html.slice(lt + 7, gt);
  const hasSrc = /\bsrc\s*=/.test(attrs);
  const isJson = /ld\+json/.test(attrs);

  const closeAt = html.indexOf("</script>", gt);
  if (closeAt < 0) break;
  const code = html.slice(gt + 1, closeAt);

  if (!hasSrc && !isJson && code.trim()) {
    blocks.push({ lt, gt, closeAt, code, attrs });
  }
  i = closeAt + 9;
}

console.log(`  ${file}`);
console.log(`  so khoi script inline: ${blocks.length}`);
blocks.forEach((b, n) =>
  console.log(`    [${n + 1}] ${b.code.length} ky tu | attrs: ${b.attrs.trim() || "(khong co)"}`)
);

if (verbose) {
  console.log("\n  --dry: khong sua file nao.");
  process.exit(0);
}

if (!blocks.length) {
  console.log("  khong co gi de tach.");
  process.exit(0);
}

// ── Ghi file .js ──────────────────────────────────────────────────────
const jsName = outName.replace(/\.js$/, "");
const jsPath = path.join(PUBLIC, jsName + ".js");
const banner =
  `// Sinh tu <${file}> bang sandbox/extract-inline-scripts.js.\n` +
  `// File nay vo hinh keo ra ngoai HTML de CSP khong can 'unsafe-inline' cho script.\n` +
  `// Cac handler onclick/oninput trong HTML da doi thanh data-act; xem csp-handlers.js\n\n`;

fs.writeFileSync(jsPath, banner + blocks.map(b => b.code).join("\n\n"), "utf8");

// ── Thay the trong HTML ────────────────────────────────────────────────
// Ghi tu sau ra neu de bi ghi de len khi doc dang chay.
let out = "";
let last = 0;
blocks.forEach(b => {
  out += html.slice(last, b.lt);
  const version = "v20261008a";
  out += `<script src="/${jsName}.js?${version}"></script>`;
  last = b.closeAt + 9;
});
out += html.slice(last);

fs.writeFileSync(full, out, "utf8");

console.log(`\n  da tao : public/${jsName}.js (${blocks.reduce((a, b) => a + b.code.length, 0)} ky tu code)`);
console.log(`  da sua : public/${file} (${blocks.length} the <script> inline -> src=)`);

const left = (out.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || []).filter(s => !/ld\+json/.test(s)).length;
console.log(`  con lai script inline: ${left}`);
const leftH = (out.match(/\son[a-z]+\s*=\s*"/g) || []).length;
console.log(`  con lai handler inline: ${leftH}`);