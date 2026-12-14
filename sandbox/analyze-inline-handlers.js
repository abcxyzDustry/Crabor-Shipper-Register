// Phan tich 559 handler inline de chon cach bo 'unsafe-inline' khoi CSP.
//
// Ly do phai do truoc: bo unsafe-inline nghia la MOI thuoc tinh on*=
// trong HTML deu phai bien mat. Khong co duong vong nao de giu chung ma
// CSP khong cho phep. Neu chi doi ten (onclick -> data-onclick) thi trinh
// duyet van chay ma trong attribute -> khong an toan.
//
// Cau hoi can tra loi:
//   1. Handler co bao gio la JS "inline" (this.classList..., event.preventDefault)
//      hay chi la goi ham da dinh nghia o <script>?
//   2. So ham distinct la bao nhieu? Neu nho, ta co the viet tung ham vao
//      file .js roi noi bang event delegation.
//   3. Bao nhieu <script> inline khai bao ham?
const fs = require("fs");
const path = require("path");

const PUB = path.join(__dirname, "..", "public");

const files = fs.readdirSync(PUB).filter((f) => f.endsWith(".html"));

let grandTotal = 0;
const distinctCalls = new Map(); // ten ham -> so lan
const inlineLogic = [];          // handler co logic tai cho, khong phai goi ham

for (const f of files) {
  const html = fs.readFileSync(path.join(PUB, f), "utf8");

  // Bat moi thuoc tinh on[a-z]+="..."
  const re = /\s(on[a-z]+)\s*=\s*"([^"]*)"/g;
  let m, total = 0, scriptInline = 0;
  const localCalls = new Map();

  while ((m = re.exec(html)) !== null) {
    total++;
    const evt = m[1];
    const code = m[2].trim();

    // Handler "goi ham": vi du doLogin('a'), showTab(2), preauthSend()
    const callOnly = code.match(/^[A-Za-z_$][\w$]*(?:\.[\w$]+)*\s*\([^()]*\)\s*;?$/);
    if (callOnly) {
      const name = code.replace(/\s*\([^()]*\)\s*;?$/, "");
      localCalls.set(name, (localCalls.get(name) || 0) + 1);
      distinctCalls.set(name, (distinctCalls.get(name) || 0) + 1);
    } else {
      // Co logic tai cho hoac nhieu lenh -> phai tach rieng
      if (inlineLogic.length < 25) {
        inlineLogic.push({ file: f, evt, code: code.slice(0, 90) });
      }
    }
  }

  // <script> khong co src=
  scriptInline = (html.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || []).length;

  if (total || scriptInline) {
    console.log(`\n--- ${f}`);
    console.log(`    handler inline : ${total}`);
    console.log(`    <script> inline: ${scriptInline}`);
    console.log(`    so ham distinct: ${localCalls.size}`);
    const top = [...localCalls.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    if (top.length) {
      console.log(`    ham goi nhieu nhat: ${top.map(([n, c]) => `${n}(${c})`).join(", ")}`);
    }
  }
  grandTotal += total;
}

console.log(`\n${"=".repeat(66)}`);
console.log(`TONG handler inline: ${grandTotal}`);
console.log(`SO HAM DISTINCT   : ${distinctCalls.size}`);
console.log(`\n15 ham goi nhieu nhat toan trang:`);
[...distinctCalls.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15)
  .forEach(([n, c]) => console.log(`   ${String(c).padStart(4)}x  ${n}`));

console.log(`\nHandler co logic tai cho (KHONG phai goi ham) — mau ${inlineLogic.length}:`);
inlineLogic.forEach((x) => console.log(`   ${x.file}: ${x.code}`));