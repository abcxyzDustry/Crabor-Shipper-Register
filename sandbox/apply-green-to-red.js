// Ap dung bang mau: xanh la -> do CRABOR trong public/.
//
// Xu ly ca 3 dang:
//   #rrggbb          -> hex moi
//   #rrggbbaa        -> 8 chu so (co alpha) -> giu alpha
//   rgba(r,g,b,a)    -> doi 3 kenh, giu alpha
//   ten CSS "green"  -> hex moi
//
// KHONG dung regex de thay mau ngau nhien: chi thay DUNG cac gia tri trong
// bang mau da tinh san. Nho vay mau vang/kim khac nhau bi dong nguyen.
const fs = require("fs");
const path = require("path");

const PUB = path.join(__dirname, "..", "public");
const map = JSON.parse(fs.readFileSync(path.join(__dirname, "green-to-red-map.json"), "utf8"));

// Tao bien doi cho 8 chu so: them alpha goc cua mau cu
const map8 = {};
for (const [from, to] of Object.entries(map)) {
  map8[from] = to;
}

// r,g,b cua tung mau de doi dang rgb()
const hexRgb = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgbMap = new Map();
for (const [from, to] of Object.entries(map)) {
  const f = hexRgb(from), t = hexRgb(to);
  rgbMap.set(f.join(","), t.join(","));
}

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) walk(f);
    else if (/\.(html|css|js)$/.test(e.name)) files.push(f);
  }
})(PUB);

let totalHex = 0, totalRgb = 0, totalName = 0;
const changed = [];

for (const f of files) {
  const before = fs.readFileSync(f, "utf8");
  let src = before;
  let hexN = 0, rgbN = 0, nameN = 0;

  // 1. Hex 8 chu so (co alpha) va 6 chu so — thay theo bang mau
  src = src.replace(/#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?\b/g, (w, six, alpha) => {
    const from = "#" + six.toLowerCase();
    if (!map[from]) return w;
    hexN++;
    return map[from] + (alpha ? alpha.toLowerCase() : "");
  });

  // 2. rgb()/rgba() — doi 3 kenh dau
  src = src.replace(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,\s*[\d.]+\s*)?\)/gi,
    (w, r, g, b, rest) => {
      const key = [r, g, b].join(",");
      if (!rgbMap.has(key)) return w;
      rgbN++;
      return `rgba(${rgbMap.get(key)}${rest || ""})`;
    });

  // 3. Ten CSS green -> mau chinh
  src = src.replace(/(^|[\s:,(])green(?=[\s;,!)}\]])/gi, (w, pre) => {
    nameN++;
    return pre + map["#27ae60"];
  });

  if (src !== before) {
    fs.writeFileSync(f, src, "utf8");
    changed.push({ file: path.relative(PUB, f), hexN, rgbN, nameN });
    totalHex += hexN; totalRgb += rgbN; totalName += nameN;
  }
}

console.log("  === DA DOI ===\n");
for (const c of changed) {
  console.log(`  ${c.file}`);
  console.log(`      hex x${c.hexN} | rgb() x${c.rgbN} | ten CSS x${c.nameN}`);
}
console.log(`\n  Tong: ${changed.length} file | hex ${totalHex} | rgb() ${totalRgb} | ten CSS ${totalName}`);
console.log(`  -> ${totalHex + totalRgb + totalName} cho da doi mau`);