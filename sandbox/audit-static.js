// Quet tinh server.js tim cac mau code nguy hiem.
// Khong can chay server - doc file va tim mau.
// Ket qua la DIEM DE KIEM TRA, khong phai ket luan: moi mau deu phai xem tay
// truoc khi ket luan la lo hong.
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const files = [];
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === ".git" || e.name === "dist") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (e.name.endsWith(".js") && !full.includes(path.join("sandbox", "x")))
      files.push(full);
  }
})(ROOT);

const findings = [];
function add(file, line, sev, cat, text, note) {
  findings.push({ file: path.relative(ROOT, file), line, sev, cat, text, note: note || "" });
}

// ── 1. Random khong phuc vụ bao mat ──────────────────────────────────
const SEC_RANDOM = /Math\.random\(\)/;
const CRYPTO_CTX = /token|secret|otp|code|nonce|salt|reset|hash|key|randomBytes/i;
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (!SEC_RANDOM.test(ln)) return;
    // Nhin 4 dong quanh: neu co chu nghia bao mat thi la yeu
    const ctx = lines.slice(Math.max(0, i - 4), i + 1).join(" ");
    if (CRYPTO_CTX.test(ctx)) {
      add(f, i + 1, "CAO", "Random khong phuc vụ bao mat",
          ln.trim(),
          "Math.random() khong phuc vụ bao mat. Token/OTP/reset token sinh bang no thi "
          + "ke tan cong doan duoc. Phai dung crypto.randomBytes/randomInt.");
    }
  });
}

// ── 2. eval / new Function ───────────────────────────────────────────
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const lines = src.split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (/\beval\s*\(/.test(ln))
      add(f, i + 1, "CAO", "eval", ln.trim(), "eval voi du lieu tu nguoi dung = XSS/Code injection.");
    if (/new\s+Function\s*\(/.test(ln))
      add(f, i + 1, "CAO", "new Function", ln.trim(), "Tuong duong eval.");
    if (/\.innerHTML\s*=/.test(ln) && !/^\s*\/\//.test(ln)) {
      // Chi bao neu ben phai co bien la data
      const rhs = ln.split("=").slice(1).join("=");
      if (/req\.|params|query|body|\bvar\b|\bval\b|\bitem\b|\bo\b\s*\./i.test(rhs))
        add(f, i + 1, "TRUNG_BINH", "innerHTML co du lieu", ln.trim(),
            "Gan innerHTML tu du lieu co the chua HTML. Can esc() hoac textContent.");
    }
  });
}

// ── 3. Command injection ─────────────────────────────────────────────
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (/\b(exec|execSync|spawn|spawnSync|execFile)\s*\(/.test(ln)) {
      const ctx = lines.slice(i, i + 8).join(" ");
      if (/req\.|params|query|body/i.test(ctx))
        add(f, i + 1, "CAO", "Command injection", ln.trim(),
            "Lenh he thong co the nhan du lieu tu req. Kiem tra shell:true hoat bien so.");
    }
    if (/child_process/.test(ln) && /shell\s*:\s*true/.test(ln))
      add(f, i + 1, "CAO", "shell:true", ln.trim(), "shell:true chap nhan shell metacharacters.");
  });
}

// ── 4. Hash yeu ─────────────────────────────────────────────────────
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (/\b(md5|sha1)\b/i.test(ln) && /createHash|crypto/i.test(ln))
      add(f, i + 1, "TRUNG_BINH", "Hash yeu", ln.trim(),
          "md5/sha1 da bien. Neu la mat khau/OTP -> bat buoc dung bcrypt hoac SHA-256.");
  });
}

// ── 5. Truy van DB nhan thang req.body/query/params ──────────────────
// find({...req.body}) hoac findOne(req.query) = NoSQL injection truc tiep,
// du qua middleware sanitize (vi chua dung toan bo body lam query).
const DB_DIRECT = /\b(find|findOne|findOneAndUpdate|findByIdAndUpdate|updateOne|updateMany|deleteOne|deleteMany|count|aggregate|distinct)\s*\(\s*req\.(body|query|params)/;
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (DB_DIRECT.test(ln))
      add(f, i + 1, "CAO", "Query lay nguyen req.body/query/params", ln.trim(),
          "Doi so truy van lay thang tu nguoi dung. Ke tan dung toan bo body lam "
          + " dieu kien loc: co the chon bat ky tai khoan nao.");
    // Truong hop gian: { ...req.body } hoac { email: req.body.x } voi gia tri nguyen
    if (/\{\s*\.\.\.req\.body\s*\}/.test(ln))
      add(f, i + 1, "CAO", "Spread req.body vao truy van", ln.trim(),
          "Spread toan bo body vao dieu kien loc — mass assignment o cap truy van.");
  });
}

// ── 6. Regex nguy hiem (ReDoS) ───────────────────────────────────────
// Dinh luong lap lai long nhau tren cung mot ky tu: (a+)+ , (a*)* , (\w+\s?)+
const REDOS = /(\[[^\]]*\][+*]|\w[+*])\s*\)[+*]/;
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (/\.(match|test|replace|split|exec)\s*\(|\/\^?[^/]*\/[gimsuy]*\.test/.test(ln) || /=~\//.test(ln) || /\.replace\(\s*\/[^^]*\/[gimsuy]*\s*,/.test(ln)) {
      const ms = ln.match(/\/([^^\/][^\/]*?)\/[gimsuy]*/g);
      if (ms) for (const m of ms) {
        const body = m.slice(1, -1).replace(/\/[gimsuy]*$/, "");
        if (REDOS.test(body))
          add(f, i + 1, "TRUNG_BINH", "Regex co kha nang ReDoS", ln.trim().slice(0, 120),
              "Linh hoan lap lai long nhau -> input dai gay treo CPU (DoS).");
      }
    }
  });
}

// ── 7. Secret hardcode ──────────────────────────────────────────────
const SECRET_VAL = /(password|secret|token|apikey|api_key|passwd)\s*[:=]\s*['"][^'"]{6,}['"]/i;
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (ln.trim().startsWith("//") || ln.trim().startsWith("*")) return;
    if (SECRET_VAL.test(ln) && !/process\.env/.test(ln) && !/bcrypt|compare|hash\(/i.test(ln))
      add(f, i + 1, "CAO", "Secret hardcode", ln.trim().slice(0, 110),
          "Gia tri gan truc tiep trong ma. Napo len Git = lo.");
  });
}

// ── 8. Open redirect ────────────────────────────────────────────────
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
  lines.forEach((ln, i) => {
    if (/res\.redirect\s*\(/.test(ln) && /req\.(query|params|body)/.test(ln))
      add(f, i + 1, "TRUNG_BINH", "Open redirect", ln.trim(),
          "Chuyen huong den gia tri nguoi dung chon -> dung de phishing.");
  });
}

// ── In ket qua ──────────────────────────────────────────────────────
const ORDER = { CAO: 0, TRUNG_BINH: 1, THAP: 2 };
findings.sort((a, b) => ORDER[a.sev] - ORDER[b.sev] || a.cat.localeCompare(b.cat));

console.log("  Quet " + files.length + " file JS.\n");
if (!findings.length) { console.log("  Khong tim thay mau nguy hiem."); process.exit(0); }

let curCat = "";
for (const f of findings) {
  if (f.cat !== curCat) { curCat = f.cat; console.log("\n  === " + curCat + " ==="); }
  console.log(`  [${f.sev}] ${f.file}:${f.line}`);
  console.log(`         ${f.text.slice(0, 100)}`);
  console.log(`         -> ${f.note}`);
}

const bySev = {};
findings.forEach(f => bySev[f.sev] = (bySev[f.sev] || 0) + 1);
console.log("\n" + "=".repeat(64));
console.log(`  Tong: ${findings.length}  (CAO ${bySev.CAO || 0}, TRUNG_BINH ${bySev.TRUNG_BINH || 0})`);
console.log("  Day la DIEM DE KIEM TRA — phai doc code truoc khi ket luan.");