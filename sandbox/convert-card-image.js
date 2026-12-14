// Chuyen anh PNG (1254x1254, nen trong suot) sang WebP cho card khach hang.
//
// CAN GIU ALPHA: anh co nen trong suot, bo alpha se thanh nen den.
// CAN GIU KICH THUOC: index.html khai bao width=1254 height=1254 va CSS
// dung cover-1x1, doi kich thuoc se lam anh lech hoac bi keo.
//
// Muc tieu dung luong: card hien tai 226 KB. Anh nguon 1.489 KB nen phai nen
// lai — WebP o chat luong ~85 thuong dat du cho anh minh hoa, van giu alpha.
const sharp = require("sharp");
const fs = require("fs");
const path = require("path");

const SRC = process.argv[2];
const DST = process.argv[3] || path.join(__dirname, "..", "public", "user-card.webp");

(async () => {
  if (!SRC) { console.log("  Dung: node sandbox/convert-card-image.js <anh.png> [anh.webp]"); process.exit(0); }
  if (!fs.existsSync(SRC)) { console.log("  KHONG tim thay: " + SRC); process.exit(1); }

  const before = fs.statSync(SRC).size;
  const meta = await sharp(SRC).metadata();
  console.log(`  nguon : ${path.basename(SRC)}`);
  console.log(`          ${meta.width} x ${meta.height}, ${(before / 1024).toFixed(0)} KB, co alpha: ${meta.hasAlpha}`);

  if (meta.width !== 1254 || meta.height !== 1254) {
    console.log(`  CANH BAO: kich thuoc khong phai 1254x1254 nhu index.html khai bao.`);
  }

  await sharp(SRC)
    .resize(1254, 1254, { fit: "cover", position: "centre" })
    .webp({ quality: 85, alphaQuality: 90, effort: 5 })
    .toFile(DST);

  const after = fs.statSync(DST).size;
  const out = await sharp(DST).metadata();
  console.log(`\n  xuat  : ${path.basename(DST)}`);
  console.log(`          ${out.width} x ${out.height}, ${(after / 1024).toFixed(0)} KB, co alpha: ${out.hasAlpha}`);
  console.log(`          giam ${(100 - (after / before * 100)).toFixed(0)}% so voi anh nguon`);

  if (out.width !== 1254 || out.height !== 1254) {
    console.log("  LOI: kich thuoc xuat ra khong dung.");
    process.exit(1);
  }
  if (!out.hasAlpha) {
    console.log("  LOI: mat alpha — anh nen trong suot se bi nen nen.");
    process.exit(1);
  }
  console.log("  OK: kich thuoc dung, alpha giu nguyen.");
})().catch(e => { console.error("  LOI:", e.message); process.exit(1); });