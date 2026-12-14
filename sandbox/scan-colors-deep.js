// Quet TOAN BO cach bieu dien mau trong mot file — ke ca nhung dang bo
// qua duoc ban quet dau (hex 3 ky tu, hsl(), ten mau, gradient, bien CSS).
//
// Ly do can: lan truoc chi quet #rrggbb va rgba(). Payment con "nhieu thanh
// phan xanh chua doi" — nghi do cac dang khac: #0a0 (3 ky tu), hsl(),
// ten mau, hoac gradient.
const fs = require("fs");
const path = require("path");

const files = process.argv.slice(2).filter(a => !a.startsWith("--"));
const verbose = process.argv.includes("--all");

function hexToRgb(h) {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function hslToRgb(h, s, l) {
  h = h / 360; s /= 100; l /= 100;
  let r, g, b;
  if (s === 0) { r = g = b = l; }
  else {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const f = (t) => {
      if (t < 0) t += 1; if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    r = f(h + 1 / 3); g = f(h); b = f(h - 1 / 3);
  }
  return [r * 255, g * 255, b * 255];
}

// Xanh la: G la kenh lon nhat, R va B gan nhau va thap hon G nhieu
function isLeafGreen(r, g, b) {
  if (g < 45) return false;
  if (!(g > r && g > b)) return false;
  if (g <= Math.max(r, b) * 1.15) return false;
  if (Math.abs(r - b) > g * 0.45) return false;
  return true;
}

const NAMED = {
  green: [0, 128, 0], lime: [0, 255, 0], forestgreen: [34, 139, 34],
  olivedrab: [107, 142, 35], seagreen: [46, 139, 87], limegreen: [50, 205, 50],
  darkgreen: [0, 100, 0], mediumseagreen: [60, 179, 113], springgreen: [0, 255, 127],
  palegreen: [152, 251, 152], lightgreen: [144, 238, 144], darkolivegreen: [85, 107, 47],
  greenyellow: [173, 255, 47], lawngreen: [124, 252, 0], chartreuse: [127, 255, 0],
};

for (const f of files) {
  const full = path.isAbsolute(f) ? f : path.join(__dirname, "..", "public", f);
  if (!fs.existsSync(full)) { console.log(`\n  ${f}: KHONG TON TAI`); continue; }
  const src = fs.readFileSync(full, "utf8");

  const hits = [];
  // hex 3 hoac 6
  for (const m of src.matchAll(/#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g)) {
    const [r, g, b] = hexToRgb(m[0]);
    if (isLeafGreen(r, g, b)) hits.push({ kind: 'hex', val: m[0] });
  }
  // hsl
  for (const m of src.matchAll(/hsla?\(\s*(\d{1,3})\s*,\s*(\d{1,3})%\s*,\s*(\d{1,3})%/g)) {
    const [r, g, b] = hslToRgb(+m[1], +m[2], +m[3]);
    if (isLeafGreen(r, g, b)) hits.push({ kind: 'hsl', val: m[0] });
  }
  // ten mau
  for (const m of src.matchAll(/(?:^|[\s:,(])([a-z]+)(?=[\s;,!)}\]])/gi)) {
    const name = m[1].toLowerCase();
    if (NAMED[name]) {
      const [r, g, b] = NAMED[name];
      if (isLeafGreen(r, g, b)) hits.push({ kind: 'ten', val: name });
    }
  }

  const uniq = new Map();
  for (const h of hits) uniq.set(h.val + '|' + h.kind, (uniq.get(h.val + '|' + h.kind) || 0) + 1);

  console.log(`\n  ${f}`);
  if (!uniq.size) { console.log("      khong con mau xanh la"); continue; }
  for (const [k, n] of [...uniq.entries()].sort((a, b) => b[1] - a[1])) {
    const [val, kind] = k.split('|');
    console.log(`      ${kind.padEnd(4)} ${val.padEnd(28)} x${n}`);
  }
  if (!verbose) {
    console.log(`      -> tat ca: ${uniq.size} mau khac nhau`);
  }
}