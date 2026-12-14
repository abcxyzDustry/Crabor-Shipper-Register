// Kiểm riêng register.html: mọi data-fn phải là hàm top-level trong
// register.js (để window[name] tra được), và mọi data-target phải có id
// thật trong trang.
//
// Verifier chung (verify-csp-targets.js) chỉ quét 5 landing page, không
// kiểm data-fn — mà register.html dùng rất nhiều data-fn. Nếu một tên sai,
// nút bấm im lặng.
const fs = require("fs");
const path = require("path");

const PUB = path.join(__dirname, "..", "public");
const html = fs.readFileSync(path.join(PUB, "register.html"), "utf8");
const js = fs.readFileSync(path.join(PUB, "register.js"), "utf8");

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { console.log(`  [PASS] ${name}`); pass++; }
  else { console.log(`  [FAIL] ${name}${extra ? " — " + extra : ""}`); fail++; }
}

console.log("════ register.html ════\n");

// 1. data-fn -> phai la function top-level trong register.js
const fns = [...new Set([...html.matchAll(/data-fn="([^"]+)"/g)].map(m => m[1]))].sort();
console.log("  Ham duoc goi qua data-fn: " + fns.length);
for (const f of fns) {
  const re = new RegExp(`^\\s*(async\\s+)?function\\s+${f.replace(/\$/g, '\\$')}\\s*\\(`, 'm');
  check(`  ${f} là function top-level trong register.js`, re.test(js));
}

// 2. data-target cho setText / scrollCenterFocus / scrollCenter phai co id that
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));
const targets = [...html.matchAll(/data-act="(setText|scrollCenterFocus|scrollCenter|hide|pickFile)"[^>]*data-target="([^"]+)"/g)];
console.log("\n  Muc tieu theo id: " + targets.length);
for (const [, act, id] of targets) {
  check(`  ${act} -> #${id} ton tai trong trang`, ids.has(id),
        `cac id co: ${[...ids].slice(0, 8).join(', ')}`);
}

// 3. data-class cho toggle
const classes = [...new Set([...html.matchAll(/data-class="([^"]+)"/g)].map(m => m[1]))];
const jsClasses = [...new Set([...js.matchAll(/data-class="([^"]+)"/g)].map(m => m[1]))];
console.log("\n  data-class trong HTML: " + classes.length + " | trong register.js: " + jsClasses.length);
check("  toggleChip(this,cls) thật sự là classList.toggle(cls)",
      /function toggleChip\(el,\s*cls\)\s*\{\s*el\.classList\.toggle\(cls\)/.test(js));

// 4. Handler trong file JS (sinh dong) cung phai sach
const dyn = (js.match(/\son[a-z]+\s*=\s*"/g) || []).length;
check("register.js khong con handler inline sinh dong", dyn === 0, dyn + " con");

// 5. Script tai duy nhat
const tags = (html.match(/<script src="\/register\.js/g) || []).length;
check("register.js chi duoc nap MOT lan", tags === 1, tags + " lan");

// 6. data-args phai la JSON hop le
let badArgs = 0;
for (const m of html.matchAll(/data-args='([^']*)'/g)) {
  try {
    const a = JSON.parse(m[1]);
    if (!Array.isArray(a)) badArgs++;
  } catch { badArgs++; }
}
for (const m of js.matchAll(/data-args='([^']*)'/g)) {
  try {
    const a = JSON.parse(m[1]);
    if (!Array.isArray(a)) badArgs++;
  } catch { badArgs++; }
}
check("mọi data-args là JSON mảng hợp lệ", badArgs === 0, badArgs + " loi");

// 7. co it nhat dispatcher
check("register.html nap csp-handlers.js", /csp-handlers\.js/.test(html));

console.log("\n" + "=".repeat(56));
console.log(`  PASS: ${pass}    FAIL: ${fail}`);
process.exit(fail ? 1 : 0);