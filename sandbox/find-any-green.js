// Quet lai mau XANH con lai, LAN NAY bat ca xanh TOI.
//
// BAI SAI LAN TRUOC: bo do co nguong `g < 45` de bo qua mau qua toi.
// --forest-deep = #12291D co G = 41 nen bi bo qua va VAN CON XANH tren
// trang. Bay gio dung nguong thap hon va bao cao kem muc do toi.
const fs = require("fs");
const path = require("path");

const PUB = path.join(__dirname, "..", "public");
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (/\.(html|css|js)$/.test(e.name)) files.push(f);
  }
})(PUB);

// Moi mau deu xanh la neu G la kenh chinh va R/B thap hon G.
// KHONG dat nguong toi — chi can G > max(R,B) va G du chu dom.
function greenish(r, g, b) {
  if (!(g > r && g > b)) return false;         // G phai lon nhat
  const m = Math.max(r, b);
  return g > m * 1.08;                          // G chiem uu the
}

const found = new Map();
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const rel = path.relative(PUB, f);
  for (const m of src.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
    const hex = m[0].toLowerCase();
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    if (!greenish(r, g, b)) continue;
    // Bo qua mau den xam trung binh (viet hoa trung) — r=g=b se khong pass
    // vi yeu cau g > r.
    if (!found.has(hex)) found.set(hex, { n: 0, where: [], rgb: [r, g, b] });
    const rec = found.get(hex);
    rec.n++;
    if (rec.where.length < 4 && !rec.where.includes(rel)) rec.where.push(rel);
  }
}

console.log("  === MAU CON XANH (ke ca xanh toi) ===\n");
if (!found.size) { console.log("  Sach."); process.exit(0); }
let tot = 0;
for (const [hex, rec] of [...found.entries()].sort((a, b) => b[1].n - a[1].n)) {
  tot += rec.n;
  const [r, g, b] = rec.rgb;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  console.log(`  ${hex}  rgb(${r},${g},${b})  x${rec.n}  ${lum < 0.25 ? "TOI - doc nhu nau" : ""}`);
  console.log(`      ${rec.where.join(", ")}`);
}
console.log(`\n  Tong: ${found.size} mau, ${tot} cho.`);