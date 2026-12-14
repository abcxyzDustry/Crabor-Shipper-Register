// Do ReDoS that bang cach chay regex tren input dai va dem thoi gian.
// Khong do theo regex hay khong — do bang TIM THUC.
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "coco-engine.js"), "utf8");
const L = src.split(/\r?\n/);

// Lay regex tai dong 112. Regex chứa ký tự tiếng Việt nên trích bằng cách
// tìm hai dau "/" bao quanh, khong dung regex phuc tap bi lo.
const line = L[111] || "";
const firstSlash = line.indexOf("text.match(/");
if (firstSlash < 0) {
  console.log("  khong tim thay text.match( tren dong 112");
  process.exit(0);
}
const start = line.indexOf("/", firstSlash);
const end = line.indexOf("/", start + 1);
if (start < 0 || end < 0) {
  console.log("  khong tach duoc regex tren dong 112");
  process.exit(0);
}
const body = line.slice(start + 1, end);
const flags = (line.slice(end + 1).match(/[a-z]*/) || [""])[0];
console.log("  regex len " + body.length + " ky tu, flags='" + flags + "'");
console.log("");

let re;
try { re = new RegExp(body, flags.replace("g", "")); }
catch (e) { console.log("  regex khong bien dich: " + e.message); process.exit(0); }

// Input khong khớp: "tên " + nhieu chu thuong (ky tu dau khong phai hoa)
// Day la truong hop khac nhat voi so khong khop phai so sanh moi vi tri.
function timeIt(label, input) {
  const t0 = process.hrtime.bigint();
  re.test(input);
  const t1 = process.hrtime.bigint();
  const ms = Number(t1 - t0) / 1e6;
  console.log(`  ${label.padEnd(34)} len=${String(input.length).padStart(7)}  ${ms.toFixed(2)} ms`);
  return ms;
}

console.log("  Thoi gian test() theo do dai input:\n");
const times = [];
[100, 500, 1000, 2000, 5000, 10000, 20000, 40000, 80000].forEach(n => {
  // "tên" + nhieu 'a' (thuong) — se khong bao gio khop, buoc engine thu het
  const input = "tên " + "a".repeat(n);
  times.push({ n, ms: timeIt("khong khop (" + n + " ky tu)", input) });
});

console.log("\n  Ket luan:");
const last = times[times.length - 1];
const first = times.find(t => t.n === 100);
const ratio = last.ms / Math.max(first.ms, 0.01);
const linear = last.n / first.n;
console.log(`  input x${linear.toFixed(0)} lan, thoi gian x${ratio.toFixed(1)} lan`);
if (ratio > linear * 20 && last.ms > 200) {
  console.log("  ==> RE DoS THAT: thoi gian vuot nhanh so voi do dai input.");
} else {
  console.log("  ==> KHONG phai ReDoS (thoi gian gan tuyen tinh theo do dai).");
  console.log("      Regex chi co mot phep [\u0041...]{1} lau roi — khong co nhom lap lai long nhau.");
}