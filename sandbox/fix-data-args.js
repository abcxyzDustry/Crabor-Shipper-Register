// Sua data-args bi hong do xung cot dau nhay — viet lai tu dau.
//
// VAN DE GOC:
//   data-args='['gv']'
// dau nhay don BEN TRONG ket thuc thuoc tinh HTML ngay tai do. Trinh duyet
// tach thanh data-args='[' + thuoc tinh rac + ']' va tham so bien mat.
//
// LAN SUA TRUOC CUA TOI CUNG SAI: slice(1,-1) cat dau ngoac vuong chu khong
// cat dau nhay, tao ra data-args='"gv"' — khong con la JSON mang nua.
//
// CACH SAI DUNG DUOC CHO MOI DANG: boc noi dung, tach token theo dau phay,
// boc lai bang JSON hop le voi dau nhay kep ben trong, nhay don ben ngoai.
const fs = require("fs");
const path = require("path");

const files = ["register.html", "register.js"];
let totalFixed = 0;

for (const f of files) {
  const full = path.join(__dirname, "..", "public", f);
  let src = fs.readFileSync(full, "utf8");
  let fixed = 0;

  src = src.replace(/data-args='([^']*)'/g, (w, inner) => {
    // Tach token: bo ngoac vuong va moi dau nhay, cat theo dau phay
    const raw = inner.replace(/[[\]]/g, "");
    const tokens = raw
      .split(",")
      .map(t => t.trim().replace(/^['"]|['"]$/g, "").trim())
      .filter(t => t.length);

    const rebuilt = "[" + tokens.map(t => '"' + t.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"').join(",") + "]";
    if (w === `data-args='${rebuilt}'`) return w;   // da dung
    fixed++;
    return `data-args='${rebuilt}'`;
  });

  fs.writeFileSync(full, src, "utf8");
  totalFixed += fixed;
  console.log(`  ${f}: sua ${fixed} data-args`);
}
console.log(`  tong sua: ${totalFixed}\n`);

// Kiem tra lai
let bad = 0, ok = 0;
for (const f of files) {
  const src = fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8");
  for (const m of src.matchAll(/data-args='([^']*)'/g)) {
    try {
      const a = JSON.parse(m[1]);
      if (!Array.isArray(a)) { bad++; console.log(`  LOI (khong phai mang) ${f}: ${m[1]}`); }
      else ok++;
    } catch {
      bad++;
      console.log(`  LOI (JSON sai) ${f}: ${m[1]}`);
    }
  }
}
console.log(bad === 0
  ? `  OK: tat ca data-args deu la JSON mang hop le (${ok} cai)`
  : `  -> ${bad} loi`);
process.exit(bad ? 1 : 0);