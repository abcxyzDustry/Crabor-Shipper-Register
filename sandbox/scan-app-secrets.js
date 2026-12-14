// Quét secret nhúng trong 3 app mobile.
// Mục đích: tìm xem có API key / mật khẩu / DSN nào nằm trong code mà app
// gửi cho người dùng. Đây là thứ LỘ THẬT khi ai đó decompile — và cũng lộ
// ngay cả khi họ chỉ tải app về, không cần decompile gì cả.
//
// Bỏ qua node_modules (thư viện của bên thứ ba, không phải mã của bạn).
const fs = require("fs");
const path = require("path");

const ROOT = "C:\\Users\\Admin\\Downloads\\gg";
const APPS = ["customer-app", "shipper-app", "partner-app"];

// Tên biến có thể chứa bí mật. Chỉ đánh dấu TÊN, không in giá trị.
const SECRET_NAMES = [
  "ADMIN_APP_KEY", "SESSION_SECRET", "MONGODB_URI", "MONGO_URI",
  "GROQ_API_KEY", "OPENROUTER_API_KEY", "RESEND_API_KEY",
  "SPEEDSMS_ACCESS_TOKEN", "SPEEDSMS_TOKEN",
  "EMAIL_PASSWORD", "EMAIL_PASS", "SMTP_PASS", "JWT_SECRET",
  "PRIVATE_KEY", "API_SECRET", "CLIENT_SECRET",
];

// File nên bỏ qua
const SKIP_DIR = new Set(["node_modules", ".git", "build", ".expo", "Pods", ".gradle"]);

// File text nen quet
const TEXT_EXT = new Set([
  ".js", ".jsx", ".ts", ".tsx", ".json", ".env", ".txt", ".yml", ".yaml",
  ".xml", ".gradle", ".properties", ".plist", ".html", ".css", ".m", ".mm",
  ".java", ".kt", ".swift", ".dart", ".env.local", ".env.production",
]);

const MAX_BYTES = 8 * 1024 * 1024; // bo qua file qua lon

let totalHits = 0;

for (const app of APPS) {
  const base = path.join(ROOT, app);
  if (!fs.existsSync(base)) { console.log(`\n=== ${app}: KHONG TON TAI`); continue; }

  const found = [];
  let scanned = 0;

  (function walk(dir, depth) {
    if (depth > 6) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIR.has(e.name)) continue;
        walk(full, depth + 1);
      } else {
        const ext = path.extname(e.name).toLowerCase();
        const isEnv = e.name.startsWith(".env");
        if (!TEXT_EXT.has(ext) && !isEnv) continue;
        let st;
        try { st = fs.statSync(full); } catch { continue; }
        if (st.size === 0 || st.size > MAX_BYTES) continue;
        let txt;
        try { txt = fs.readFileSync(full, "utf8"); } catch { continue; }
        scanned++;
        for (const name of SECRET_NAMES) {
          if (!txt.includes(name)) continue;
          // Khong bao gio in gia tri — chi bao co ten bien xuat hien
          const lines = txt.split(/\r?\n/);
          lines.forEach((ln, i) => {
            if (!ln.includes(name)) return;
            // Loc ra cac dong chua ket qua gan nhu chuoi dang gan gia tri that
            const looksAssigned = new RegExp(
              `(${name})\\s*[:=]\\s*['"\`]?[A-Za-z0-9_\\-]{12,}`
            ).test(ln);
            found.push({
              file: path.relative(base, full),
              line: i + 1,
              name,
              assigned: looksAssigned,
            });
          });
        }
      }
    }
  })(base, 0);

  console.log(`\n=== ${app}  (quet ${scanned} file) ===`);
  if (!found.length) {
    console.log("  KHONG tim thay ten bien khoa nao.");
  } else {
    // Gom theo ten bien
    const byName = {};
    for (const f of found) (byName[f.name] ||= []).push(f);
    for (const [name, list] of Object.entries(byName)) {
      const risky = list.filter((x) => x.assigned);
      console.log(`  ${name}: ${list.length} cho`);
      for (const r of list.slice(0, 4)) {
        console.log(`      ${r.assigned ? "!! GAN GIA TRI THAT" : ".. chi nhan ten"}  ${r.file}:${r.line}`);
      }
      if (risky.length) totalHits += risky.length;
    }
  }
}

console.log(`\n${"=".repeat(60)}`);
console.log(totalHits === 0
  ? "  KET LUAN: khong co secret nao duoc gan gia tri that trong ma app."
  : `  KET LUAN: ${totalHits} cho co kha nang chua secret THAT.`);