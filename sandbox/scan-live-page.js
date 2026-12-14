// Quet trang dang chay tren production tim mau xanh con lai.
// Doc HTML + CSS + JS ma trang tai ve, dung bo phat hien mau xanh la.
const https = require("https");

const HOST = "crabor.asia";

function get(path) {
  return new Promise((resolve) => {
    https.get({ host: HOST, path, headers: { 'user-agent': 'audit' } }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ status: res.statusCode, body: b }));
    }).on('error', e => resolve({ status: 0, body: '' }));
  });
}

function hexToRgb(h) {
  h = h.replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}
function isLeafGreen(r, g, b) {
  if (g < 45) return false;
  if (!(g > r && g > b)) return false;
  if (g <= Math.max(r, b) * 1.15) return false;
  if (Math.abs(r - b) > g * 0.45) return false;
  return true;
}

async function scanPage(path, seen = new Set(), depth = 0) {
  if (depth > 3) return [];
  const r = await get(path);
  if (r.status !== 200) { console.log(`  ${path} -> HTTP ${r.status}`); return []; }

  const found = [];
  for (const m of r.body.matchAll(/#[0-9a-fA-F]{3,6}\b/g)) {
    const [rr, gg, bb] = hexToRgb(m[0]);
    if (isLeafGreen(rr, gg, bb)) found.push({ from: 'hex', val: m[0].toLowerCase(), page: path });
  }
  for (const m of r.body.matchAll(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/g)) {
    if (isLeafGreen(+m[1], +m[2], +m[3])) found.push({ from: 'rgb', val: m[0].replace(/\s+/g, ''), page: path });
  }

  // Tai cac file CSS/JS cung cap
  const assets = [...r.body.matchAll(/(?:href|src)="(\/[^"]+\.(?:css|js))"/g)].map(m => m[1]);
  for (const a of assets) {
    if (seen.has(a)) continue;
    seen.add(a);
    const sub = await scanPage(a, seen, depth + 1);
    found.push(...sub);
  }
  return found;
}

(async () => {
  console.log(`\n  QUET TRANG DANG CHAY tren ${HOST}\n`);
  for (const p of process.argv.slice(2)) {
    const greens = await scanPage(p);
    const uniq = new Map();
    for (const g of greens) uniq.set(g.val, (uniq.get(g.val) || 0) + 1);
    console.log(`  ${p}`);
    if (!uniq.size) { console.log("      SACH — khong con mau xanh la"); continue; }
    for (const [v, n] of [...uniq.entries()].sort((a, b) => b[1] - a[1])) {
      console.log(`      ${v.padEnd(24)} x${n}`);
    }
  }
})();