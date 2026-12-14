// Them JWT_SECRET vao .env va .env.example.
// Khong in gia tri secret ra man hinh/console.
const fs = require("fs");
const crypto = require("crypto");
const path = require("path");

const ROOT = path.join(__dirname, "..");

function upsert(file, line, comment) {
  const p = path.join(ROOT, file);
  let s = fs.readFileSync(p, "utf8");
  if (new RegExp("^JWT_SECRET=", "m").test(s)) {
    // doi secret cu -> thay bang secret moi
    s = s.replace(/^JWT_SECRET=.*$/m, line);
    fs.writeFileSync(p, s, "utf8");
    return "thay the";
  }
  s = s.replace(/\s*$/, "\n\n" + comment + "\n" + line + "\n");
  fs.writeFileSync(p, s, "utf8");
  return "them moi";
}

const secret = crypto.randomBytes(48).toString("hex");

const COMMENT = [
  "# Module hocho (JWT). Bat buoc >= 32 ky tu.",
  "# Thieu JWT_SECRET thi moi token JWT cua hocho deu bi tu choi.",
  "# Sinh bang:",
  "#   node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"",
].join("\r\n");

console.log("  .env         : " + upsert(".env", "JWT_SECRET=" + secret, COMMENT));
console.log("  .env.example : " + upsert(".env.example", "JWT_SECRET=", COMMENT));

// Kiem tra: file .env phai co secret du dai
const v = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
const m = v.match(/^JWT_SECRET=(.*)$/m);
const ok = m && m[1].trim().length >= 32;
console.log("\n  JWT_SECRET trong .env: " +
  (ok ? "OK (do dai " + m[1].trim().length + " ky tu)" : "LOI — thieu hoac qua ngan"));
console.log("  Gia tri KHONG duoc in ra.");