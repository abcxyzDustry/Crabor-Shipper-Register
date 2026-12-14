// Tim cac MAU XANH LA trong file HTML/CSS/JS da build.
//
// Ly do phai tinh toan mau chu khong phai khoa chuoi: "xanh la" trong
// giao dien co the la hex (#22c55e), rgb(), hsl(), hay ten mau CSS ("green").
// Va mau xanh lam/cyan (#00d4ff) thi KHONG phai xanh la — phai tach ra.
//
// Cach dung: doi G->B (xanh la -> xanh bien) va chia het de do la mau xanh
// la thuc su. Sau do moi hieu la muc do "xanh la" bang khoang cach den xanh
// bien va xanh lam trong RGB.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..", "public");
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(html|css|js)$/.test(e.name)) files.push(full);
  }
})(ROOT);

function hexToRgb(h) {
  const s = h.replace('#', '');
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}
function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
}

// Mau xanh la: G la kenh chinh da nhat, va R/B phai GAN NHAU va thap hon G.
//
// BAI SAI LAN DAU: chi so G voi trung binh (R+B)/2. Voi #f0b429 (240,180,41) —
// G=180 > (240+41)/2=140 nen pass, nhung mau do la VANG KIM, khong phai xanh.
// Sua: them dieu kien R va B phai gan nhau. Vang co R >> B, xanh la co
// R ≈ B.
function isLeafGreen(r, g, b) {
  if (g < 45) return false;                        // qua toi
  if (!(g > r && g > b)) return false;            // G phai la kenh lon nhat
  if (g <= (Math.max(r, b)) * 1.15) return false; // G phai DOMINH, khong chat
  const spread = Math.abs(r - b);
  if (spread > g * 0.45) return false;             // R/B qua xa nhau -> vang/xam
  return true;
}

const found = new Map();  // hex -> { total, byFile: Map }

for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const name = path.relative(ROOT, f);
  for (const m of src.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
    const hex = m[0].toLowerCase();
    const [r, g, b] = hexToRgb(hex);
    if (!isLeafGreen(r, g, b)) continue;
    if (!found.has(hex)) found.set(hex, { total: 0, byFile: new Map() });
    const rec = found.get(hex);
    rec.total++;
    rec.byFile.set(name, (rec.byFile.get(name) || 0) + 1);
  }
  // Ten mau CSS
  for (const m of src.matchAll(/(?:^|[\s:,(])(green|lime|forestgreen|olivedrab|seagreen|limegreen|darkgreen|mediumseagreen)(?=[\s;,!)}])/gi)) {
    const key = 'ten:' + m[1].toLowerCase();
    if (!found.has(key)) found.set(key, { total: 0, byFile: new Map() });
    found.get(key).total++;
    found.get(key).byFile.set(name, (found.get(key).byFile.get(name) || 0) + 1);
  }
  // rgb()/rgba() co kenh xanh la
  for (const m of src.matchAll(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/g)) {
    const r = +m[1], g = +m[2], b = +m[3];
    if (!isLeafGreen(r, g, b)) continue;
    const key = rgbToHex(r, g, b);
    if (!found.has(key)) found.set(key, { total: 0, byFile: new Map() });
    found.get(key).total++;
    found.get(key).byFile.set(name, (found.get(key).byFile.get(name) || 0) + 1);
  }
}

const rows = [...found.entries()].sort((a, b) => b[1].total - a[1].total);
if (!rows.length) { console.log("  Khong tim thay mau xanh la."); process.exit(0); }

console.log("  === MAU XANH LA TIM DUOC (theo so lan xuat hien) ===\n");
let grand = 0;
for (const [key, rec] of rows) {
  grand += rec.total;
  const isName = key.startsWith('ten:');
  let swatch = '';
  if (!isName) {
    const [r, g, b] = hexToRgb(key);
    swatch = `rgb(${r},${g},${b})`;
  }
  console.log(`  ${isName ? key : key + '  ' + swatch}   x${rec.total}`);
  const fl = [...rec.byFile.entries()].sort((a, b) => b[1] - a[1]);
  fl.slice(0, 5).forEach(([n, c]) => console.log(`        ${c}x  ${n}`));
  if (fl.length > 5) console.log(`        ... va ${fl.length - 5} file khac`);
}
console.log(`\n  Tong: ${rows.length} mau khac nhau, ${grand} lan xuat hien.`);