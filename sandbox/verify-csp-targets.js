// Kiểm tra mọi data-act trong HTML có trỏ tới thứ thật sự tồn tại không.
//
// Có thể bằng cách bấm thử trên trình duyệt, nhưng ở đây ta kiểm tĩnh: nếu
// data-box trỏ tới một id không có trong trang, nút sẽ im lặng — đúng cái lỗi
// khó phát hiện bằng mắt khi vừa refactor.
const fs = require("fs");
const path = require("path");
const PUBLIC = path.join(__dirname, "..", "public");

const files = ["index.html", "user.html", "shipper.html", "partner.html", "vi-tra-sau.html"];
let problems = 0;

for (const f of files) {
  const html = fs.readFileSync(path.join(PUBLIC, f), "utf8");
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]));

  // Gom mọi cặp data-act + thuộc tính đi kèm
  const tags = [...html.matchAll(/<[^>]*data-act="[^"]*"[^>]*>/g)].map(m => m[0]);

  const seen = new Map();
  for (const t of tags) {
    const act = (t.match(/data-act="([^"]+)"/) || [])[1];
    const box = (t.match(/data-box="([^"]+)"/) || [])[1];
    const tgt = (t.match(/data-target="([^"]+)"/) || [])[1];
    const href = (t.match(/data-href="([^"]+)"/) || [])[1];

    let bad = null;
    if (act === "box" || act === "closeBox") {
      if (!box) bad = "thieu data-box";
      else if (!ids.has(box)) bad = `khong ton tai #${box}`;
    }
    if (act === "scroll" || act === "pickFile" || act === "hide") {
      if (!tgt) bad = "thieu data-target";
      else if (!ids.has(tgt)) bad = `khong ton tai #${tgt}`;
    }
    if (act === "nav") {
      if (!tgt) bad = "thieu data-target";
      else if (!/^\//.test(tgt) && !/^https?:/.test(tgt)) bad = `duong dan la doi: ${tgt}`;
    }
    if (act === "open" && tgt && !/^https?:/.test(tgt)) bad = `open phai la http(s): ${tgt}`;

    const key = act + "|" + (box || tgt || href || "");
    if (!seen.has(key)) seen.set(key, { n: 0, bad });
    seen.get(key).n++;
  }

  console.log(`\n  ${f}  (${ids.size} id trong trang)`);
  for (const [key, v] of seen) {
    const mark = v.bad ? "SAI" : "ok ";
    console.log(`    [${mark}] x${String(v.n).padStart(2)}  ${key}${v.bad ? "  <-- " + v.bad : ""}`);
    if (v.bad) problems++;
  }
}

console.log("\n" + "=".repeat(62));
console.log(problems === 0
  ? "  OK: moi data-act deu tro toi muc tien co that."
  : `  ${problems} muc tien bi sai — se phai sua truoc khi dung.`);