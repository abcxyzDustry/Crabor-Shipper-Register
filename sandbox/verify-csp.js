// Kiểm tra việc bỏ unsafe-inline khỏi CSP:
//   1. Trang nào còn thuộc tính on*=
//   2. Mọi data-act dùng trong HTML có thật sự tồn tại trong ACTS của dispatcher
//      (thiếu thì nút bấm sẽ im lặng — lỗi khó thấy bằng mắt)
//   3. <script> inline còn lại
//   4. Trang nào đã nạp dispatcher
const fs = require("fs");
const path = require("path");
const PUBLIC = path.join(__dirname, "..", "public");

const handlers = fs.readFileSync(path.join(PUBLIC, "csp-handlers.js"), "utf8");
// Lay danh sach khoa trong ACTS
const actsBlock = handlers.slice(handlers.indexOf("var ACTS"), handlers.indexOf("};", handlers.indexOf("var ACTS")));
const known = [...actsBlock.matchAll(/^\s{4}(\w+):\s*function/gm)].map(m => m[1]);
console.log("  ACTS trong dispatcher: " + known.join(", "));

let bad = 0;
const files = fs.readdirSync(PUBLIC).filter(f => f.endsWith(".html"));
const needDispatch = new Set();

console.log("");
for (const f of files) {
  const html = fs.readFileSync(path.join(PUBLIC, f), "utf8");

  const inlineHandlers = (html.match(/\son[a-z]+\s*=\s*"/g) || []).length;
  const inlineScripts = (html.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || [])
    .filter(s => !/ld\+json/.test(s)).length;
  const acts = [...html.matchAll(/data-act="([^"]+)"/g)].map(m => m[1]);
  const unknown = [...new Set(acts)].filter(a => !known.includes(a));
  const hasDispatch = /csp-handlers\.js/.test(html);

  if (acts.length && !hasDispatch) needDispatch.add(f);

  const status = [];
  if (inlineHandlers) status.push(`${inlineHandlers} inline-handler`);
  if (inlineScripts) status.push(`${inlineScripts} script-inline`);
  if (unknown.length) status.push(`data-act la: ${unknown.join(",")}`);

  console.log(`  ${f}`);
  console.log(`      handler inline : ${inlineHandlers}`);
  console.log(`      <script> inline: ${inlineScripts}`);
  console.log(`      data-act       : ${acts.length}${hasDispatch ? " (da nap dispatcher)" : " (THIEU dispatcher!)"}`);
  if (status.length) { console.log("      -> " + status.join(" | ")); }
  if (unknown.length || (acts.length && !hasDispatch)) bad++;
}

console.log("\n" + "=".repeat(62));
console.log(bad === 0
  ? "  OK: khong co data-act nao thieu, moi trang co dispatcher."
  : `  ${bad} trang van co van de.`);