// Dung bang mau: doi 22 sac xanh la sang tong do cua logo CRABOR.
//
// NGUYEN TAC GIU NGUYEN DO SANG (L), CHI DOI SANG/HUE:
//   - #9effbf la xanh rat nhat, dang lam nen -> doi thang than #E0524E se
//     bien than o den dac, mat hoan toan cam giac nen nhat.
//   - #1a2f1a la xanh rat toi, dang lam nen toi -> giu do toi.
// Nen cong thuc HSL: giu L cua mau xanh, dat H/S theo mau do CRABOR.
//
// Mau do CRABOR: #E0524E -> H ~2 do, S ~70%, L ~59%
const fs = require("fs");
const path = require("path");

const CRABOR_RED = { h: 2, s: 0.70 };

// ---- chuyen doi mau ----
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0));
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s, l };
}
function hslToHex(h, s, l) {
  h = ((h % 360) + 360) % 360; s = Math.max(0, Math.min(1, s)); l = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r, g, b;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return '#' + [r, g, b].map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('');
}
const hexToRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// Ham xanh la — da dung trong find-green-colors.js
function isLeafGreen(r, g, b) {
  if (g < 45) return false;
  if (!(g > r && g > b)) return false;
  if (g <= Math.max(r, b) * 1.15) return false;
  if (Math.abs(r - b) > g * 0.45) return false;
  return true;
}

// Quet public/
const PUB = path.join(__dirname, "..", "public");
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (/\.(html|css|js)$/.test(e.name)) files.push(f);
  }
})(PUB);

// Tim mau xanh trong code (khong phai trong anh)
const map = new Map();
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/#[0-9a-fA-F]{6}\b/g)) {
    const hex = m[0].toLowerCase();
    const [r, g, b] = hexToRgb(hex);
    if (!isLeafGreen(r, g, b)) continue;
    if (map.has(hex)) map.get(hex).n++;
    else map.set(hex, { n: 1, where: [] , ...rgbToHsl(r,g,b)});
    const rec = map.get(hex);
    const rel = path.relative(PUB, f);
    if (rec.where.length < 4 && !rec.where.includes(rel)) rec.where.push(rel);
  }
}

// Tao bang mau moi
function convert(hex) {
  const [r, g, b] = hexToRgb(hex);
  const { l } = rgbToHsl(r, g, b);
  let s = CRABOR_RED.s;
  // Dien chinh: nen quat sat se gay mat
  if (l > 0.82) s = 0.42;        // nen rat nhat -> hong nhat
  else if (l > 0.70) s = 0.55;
  else if (l < 0.22) s = 0.38;   // nen rat toi -> do sau, it mau
  else if (l < 0.32) s = 0.52;
  return hslToHex(CRABOR_RED.h, s, l);
}

const rows = [...map.entries()].sort((a, b) => b[1].n - a[1].n);
console.log("  === BANG MAU: XANH LA  ->  DO CRABOR ===\n");
console.log("  " + "MAU CU".padEnd(10) + "DO SANG".padEnd(10) + "-> MAU MOI".padEnd(12) + "SO LAN   FILE");
console.log("  " + "-".repeat(78));
let tot = 0;
const mapping = {};
for (const [hex, rec] of rows) {
  const to = convert(hex);
  mapping[hex] = to;
  tot += rec.n;
  const role = rec.l > 0.8 ? "nen nhat" : rec.l > 0.55 ? "chu/nut" : rec.l > 0.3 ? "chinh" : "nen toi";
  console.log(`  ${hex}      ${(rec.l * 100).toFixed(0).padStart(3)}% (${role.padEnd(8)}) -> ${to}   x${String(rec.n).padStart(3)}`);
  console.log(`      ${rec.where.join(", ")}`);
}
console.log(`\n  Tong: ${rows.length} mau, ${tot} cho.`);

// Ghi bang mau ra file de dung cho buoc thay the
fs.writeFileSync(
  path.join(__dirname, "green-to-red-map.json"),
  JSON.stringify(mapping, null, 2)
);
console.log("  Da ghi bang mau: sandbox/green-to-red-map.json");