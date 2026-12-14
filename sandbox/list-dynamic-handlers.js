// Liet ke TAT CA handler duoc sinh trong mot file JS, gom theo mau de biet
// can chuyen doi nhung gi. Khong sua gi — chi bao cao.
const fs = require("fs");
const path = require("path");

const file = process.argv[2] || "register.js";
const src = fs.readFileSync(path.join(__dirname, "..", "public", file), "utf8");

// handler = ten thuoc tinh = "code"  (code co the chua dau nhay don)
const re = /\s(on[a-z]+)\s*=\s*"([^"]*)"/g;
const byPattern = new Map();
let m;
while ((m = re.exec(src)) !== null) {
  const evt = m[1], code = m[2].trim();
  // Giu lai mau co tham so dong, thay bang <G>
  let shape = code
    .replace(/'[^']*'/g, "'<G>'")
    .replace(/\b\d+\b/g, "<N>");
  // Giu lai mang thuoc tinh con
  shape = shape.replace(/\[\s*(?:'|")/, "[<A>");
  const key = evt + "  " + shape;
  if (!byPattern.has(key)) byPattern.set(key, { n: 0, code, evt });
  byPattern.get(key).n++;
}

console.log(`  ${file}`);
console.log(`  so handler inline (tinh cao rieng): ` +
            [...byPattern.values()].reduce((a, b) => a + b.n, 0));
console.log(`  so MAU khac nhau: ${byPattern.size}\n`);

const sorted = [...byPattern.entries()].sort((a, b) => b[1].n - a[1].n);
for (const [key, v] of sorted) {
  console.log(`  x${String(v.n).padStart(3)}  ${key}`);
  console.log(`         vi du: ${v.code.slice(0, 100)}`);
}