// ============================================================
// CRABOR — compress-assets.js
// Nén ảnh tĩnh trong public/ để tiết kiệm băng thông.
// - Chỉ xử lý ảnh ≥ 200KB (png/jpg/jpeg) trong các thư mục liệt kê.
// - Mỗi file: giữ nguyên dimension, target ≤ 300KB.
// - PNG lớn (nhiều màu) → chuyển WebP (nhỏ hơn nhiều); nếu WebP không
//   nhỏ hơn PNG thì giữ PNG nén lại. JPG → nén quality giảm dần.
// - Ghi log ra console: từng file + kích thước trước/sau.
// Chạy: node scripts/compress-assets.js
// ============================================================
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.join(__dirname, '..', 'public');
const TARGET_BYTES = 300 * 1024; // 300KB
const MIN_BYTES = 200 * 1024;    // chỉ nén file ≥ 200KB

// Các thư mục cần quét (tương đối so với public/)
const SCAN_DIRS = ['', 'app', 'partner', 'shipper', 'user', 'partner-app', 'shipper-app'];

async function compressOne(file) {
  const before = fs.statSync(file).size;
  if (before < MIN_BYTES) return null;
  const meta = await sharp(file).metadata();
  const base = path.basename(file);
  const dir = path.dirname(file);
  const ext = path.extname(file).toLowerCase();

  let candidates = [];
  const buf = fs.readFileSync(file);

  // PNG: thử WebP (lossless-ish ở quality 80) rồi PNG nén lại
  if (ext === '.png') {
    const webp = await sharp(buf).rotate().webp({ quality: 78, effort: 4 }).toBuffer();
    candidates.push({ buf: webp, out: path.join(dir, base.replace(/\.png$/i, '.webp')) });
    const png = await sharp(buf).rotate().png({ quality: 80, compressionLevel: 9, palette: true }).toBuffer();
    candidates.push({ buf: png, out: file });
  } else if (ext === '.jpg' || ext === '.jpeg') {
    for (const q of [70, 55, 40]) {
      const j = await sharp(buf).rotate().jpeg({ quality: q, mozjpeg: true }).toBuffer();
      if (j.length <= TARGET_BYTES) { candidates.push({ buf: j, out: file }); break; }
    }
  }

  // Chọn candidate nhỏ nhất (≤ target), ưu tiên không đổi extension nếu đủ nhỏ
  let best = null;
  for (const c of candidates) {
    if (c.buf.length <= TARGET_BYTES) {
      if (!best || c.buf.length < best.buf.length) best = c;
    }
  }
  if (!best) {
    // Không candidate nào ≤300KB → chọn nhỏ nhất để vẫn giảm được phần nào
    best = candidates.sort((a, b) => a.buf.length - b.buf.length)[0];
  }
  if (!best || best.buf.length >= before) return { file, before, after: before, skipped: 'đã nhỏ hơn bản nén' };

  fs.writeFileSync(best.out, best.buf);
  if (best.out !== file) fs.unlinkSync(file); // thay PNG cũ bằng .webp
  return { file, before, after: best.buf.length, out: best.out };
}

async function main() {
  const files = [];
  for (const d of SCAN_DIRS) {
    const dirPath = path.join(ROOT, d);
    if (!fs.existsSync(dirPath)) continue;
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isFile()) continue;
      if (!/\.(png|jpe?g)$/i.test(e.name)) continue;
      files.push(path.join(dirPath, e.name));
    }
  }

  console.log(`Tìm thấy ${files.length} file ảnh trong public/`);
  let saved = 0, count = 0;
  const log = [];
  for (const f of files) {
    try {
      const r = await compressOne(f);
      if (r && r.after < r.before) {
        saved += r.before - r.after;
        count++;
        log.push(`✓ ${path.relative(ROOT, r.out || f)}: ${(r.before/1024).toFixed(0)}KB → ${(r.after/1024).toFixed(0)}KB`);
      } else if (r?.skipped) {
        log.push(`- ${path.relative(ROOT, f)}: bỏ qua (${r.skipped})`);
      }
    } catch (err) {
      log.push(`✗ ${path.relative(ROOT, f)}: LỖI ${err.message}`);
    }
  }
  console.log(log.join('\n'));
  console.log(`\nĐã nén ${count} file · tiết kiệm ${(saved/1024/1024).toFixed(1)}MB`);
}

main().catch(e => { console.error(e); process.exit(1); });
