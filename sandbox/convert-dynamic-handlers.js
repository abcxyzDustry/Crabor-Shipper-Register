// Chuyen handler inline DUOC SINH BOI JS trong mot file .js sang data-act.
//
// VAN DE: register.js xay HTML bang template literal, trong do co
//   onclick="toggleChip(this,'on-gl')"
// Neu CSP bo 'unsafe-inline', trinh duyet chan cac handler nay — nhung
// chung KHONG xuat hien trong file HTML nen cong cu quet HTML se bo sot.
// Phai sua ngay trong file JS.
//
// BA MAU duoc xu ly (xem sandbox/list-dynamic-handlers.js de xac nhan duy nhat):
//   onclick="toggleChip(this,'X')"
//     -> data-act="toggle" data-class="X"
//     (toggleChip(el,cls) chinh la el.classList.toggle(cls) — giong het ACTS.toggle)
//   onchange="prevFile(this,'p1','cccdFront')"
//     -> data-act="callOnChange" data-fn="prevFile" data-args='["@this","p1","cccdFront"]'
//   oninput="document.getElementById('x').textContent=this.value+' ca/tuan'"
//     -> data-act="setText" data-target="x" data-suffix=" ca/tuan"
const fs = require("fs");
const path = require("path");

const file = process.argv[2] || "register.js";
const full = path.join(__dirname, "..", "public", file);
let src = fs.readFileSync(full, "utf8");
const before = src;

let counts = { toggle: 0, prevFile: 0, setText: 0 };
const failed = [];

// 1) onclick="toggleChip(this,'X')"
src = src.replace(/\s+onclick\s*=\s*"toggleChip\(this,\s*'([^']+)'\s*\)"/g, (w, cls) => {
  counts.toggle++;
  return ` data-act="toggle" data-class="${cls}"`;
});

// 2) onchange="prevFile(this,'a','b')"
src = src.replace(/\s+onchange\s*=\s*"prevFile\(this,\s*'([^']+)'\s*,\s*'([^']+)'\s*\)"/g, (w, a, b) => {
  counts.prevFile++;
  return ` data-act="callOnChange" data-fn="prevFile" data-args='["@this","${a}","${b}"]'`;
});

// 3) oninput="document.getElementById('id').textContent=this.value+'suffix'"
src = src.replace(
  /\s+oninput\s*=\s*"document\.getElementById\('([^']+)'\)\.textContent\s*=\s*this\.value\s*\+\s*'([^']*)'"/g,
  (w, id, suffix) => {
    counts.setText++;
    return ` data-act="setText" data-target="${id}" data-suffix="${suffix}"`;
  }
);

// 4) Danh sach handler con lai — bao cao, KHONG tu doan
const leftover = [...src.matchAll(/\s(on[a-z]+)\s*=\s*"([^"]*)"/g)];
if (leftover.length) {
  const seen = new Set();
  for (const m of leftover) {
    if (seen.has(m[2])) continue;
    seen.add(m[2]);
    failed.push(`${m[1]}="${m[2].slice(0, 80)}"`);
  }
}

fs.writeFileSync(full, src, "utf8");

console.log(`  ${file}`);
console.log(`  toggleChip -> toggle          : ${counts.toggle}`);
console.log(`  prevFile   -> callOnChange    : ${counts.prevFile}`);
console.log(`  slider     -> setText         : ${counts.setText}`);
console.log(`  handler inline con lai        : ${leftover.length}`);
if (failed.length) {
  console.log("  CHUA CHUYEN (giai thuong khong duoc sua an toan):");
  failed.forEach(f => console.log("    " + f));
}
console.log(`  file thay doi: ${before !== src ? "co" : "KHONG"}`);