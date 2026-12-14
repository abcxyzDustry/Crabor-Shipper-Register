// Kiem tra 4 khoi script cua register.html co chay code o top-level khong.
//
// RUI RO: neu mot khoi co lenh gan DOM ngay o cap cao thi chuyen ra file
// .js se chay TRUOC khi DOM san sang (script o <head> hoac truoc <body>) va
// bi loi null. Can biet de quyet dinh boi wrapper DOMContentLoaded hay de
// nguyen cho cac khoi o cuoi <body>.
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "public", "register.html"), "utf8");
const blocks = [];
let i = 0;
while (i < html.length) {
  const lt = html.indexOf("<script", i);
  if (lt < 0) break;
  const gt = html.indexOf(">", lt);
  const attrs = html.slice(lt + 7, gt);
  const closeAt = html.indexOf("</script>", gt);
  if (closeAt < 0) break;
  const code = html.slice(gt + 1, closeAt);
  if (!/\bsrc\s*=/.test(attrs) && !/ld\+json/.test(attrs) && code.trim()) {
    // Script nam trong <head> hay <body>?
    const before = html.slice(0, lt);
    const inHead = before.lastIndexOf("<head") > before.lastIndexOf("</head>");
    blocks.push({ code, inHead, pos: lt });
  }
  i = closeAt + 9;
}

blocks.forEach((b, n) => {
  console.log(`\n  === KHOI ${n + 1} (${b.code.length} ky tu, ${b.inHead ? "trong <head>" : "trong <body>"}) ===`);

  const lines = b.code.split(/\r?\n/).filter(l => l.trim());
  console.log("  6 dong dau:");
  lines.slice(0, 6).forEach(l => console.log("    " + l.trim().slice(0, 105)));

  // Dem cac lenh gan DOM o top-level (khong boc trong function)
  let topLevelDom = 0;
  let depth = 0;
  for (const raw of b.code.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    // dem dau ngoac ngoai truoc
    for (const ch of l) {
      if (ch === "(" || ch === "{" || ch === "[") depth++;
      else if (ch === ")" || ch === "}" || ch === "]") depth--;
    }
    if (depth <= 0 && /^(document|window)\.(getElementById|querySelector|addEventListener)/.test(l)) {
      topLevelDom++;
      if (topLevelDom <= 3) console.log("    > DOM top-level: " + l.slice(0, 90));
    }
  }
  console.log("  so lenh DOM o top-level: " + topLevelDom);

  // Co wrapper DOMContentLoaded / window.onload khong?
  const wrapped = /DOMContentLoaded|window\.addEventListener\(\s*['"]load|^\s*\(function\s*\(\)\s*\{/m.test(b.code);
  console.log("  co boc trong DOMContentLoaded/onload: " + (wrapped ? "CO" : "KHONG"));
});