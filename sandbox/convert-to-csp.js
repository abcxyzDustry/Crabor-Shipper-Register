// Chuyển handler inline (onclick=...) thành data-act cho CSP không unsafe-inline.
//
// NGUYEN TAC: KHONG DOAN. Handler nào khong khop duoc mau deu bi bao lai va
// GIU NGUYEN TRONG HTML — de nguoi ta xu ly tay. Script co the chay lai nhieu
// lan tren cung mot trang nen can phai idempotent.
//
// Cach dung:  node sandbox/convert-to-csp.js index.html
const fs = require("fs");
const path = require("path");

const PUBLIC = path.join(__dirname, "..", "public");

// Chuyen doi ma handler -> { data-act, ... }  hoac null neu khong hieu
function classify(code) {
  let m;

  // window.openHelp() / openTos() / openPrivacy() / openFaq()
  m = code.match(/^window\.(openHelp|openTos|openPrivacy|openFaq)\(\s*\)$/);
  if (m) {
    const box = { openHelp: 'mboxHelp', openTos: 'mboxTos', openPrivacy: 'mboxPrivacy', openFaq: 'mboxFaq' }[m[1]];
    return { act: 'box', target: box };
  }

  // document.getElementById('x').scrollIntoView({behavior:'smooth'})
  m = code.match(/^document\.getElementById\('([^']+)'\)\.scrollIntoView\(\{\s*behavior\s*:\s*'smooth'\s*\}\)$/);
  if (m) return { act: 'scroll', target: m[1] };

  // window.location.href = '/x'
  m = code.match(/^window\.location\.href\s*=\s*'([^']+)'$/);
  if (m) return { act: 'nav', target: m[1] };

  // window.open('...')  / window.open('...','_blank')
  m = code.match(/^window\.open\(\s*'([^']+)'(?:\s*,\s*'[^']*')?(?:\s*,\s*'[^']*')?\s*\)$/);
  if (m) return { act: 'open', target: m[1] };

  // submitHelpTicket(); return false;
  if (/^submitHelpTicket\(\s*\)\s*;\s*return\s+false\s*;?$/.test(code) ||
      /^window\.submitHelpTicket\(\s*\)\s*;\s*return\s+false\s*;?$/.test(code))
    return { act: 'helpSubmit' };

  // this.classList.toggle('x')
  m = code.match(/^this\.classList\.toggle\(\s*'([^']+)'\s*\)$/);
  if (m) return { act: 'toggle', target: m[1] };

  // document.getElementById('x').click()
  m = code.match(/^document\.getElementById\('([^']+)'\)\.click\(\)$/);
  if (m) return { act: 'pickFile', target: m[1] };

  // document.getElementById('x').classList.remove('show')
  m = code.match(/^document\.getElementById\('([^']+)'\)\.classList\.remove\(\s*'([^']+)'\s*\)$/);
  if (m) return { act: 'hide', target: m[1] };

  return null; // khong hieu -> giu nguyen, bao cao
}

// ── Mẫu riêng cho register.html ────────────────────────────────────────
// Trả về { act, fn, args, color, target, block } hoặc null nếu không hiểu.

// onclick="fn()" / onclick="fn('a')" / oninput="otpIn(this,4)"
const RE_CALL = /^([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*;?$/;
// Chuyển danh sách tham số sang JSON. "this" -> "@this" (dispatcher thay bằng
// chính phần tử). Chuỗi trong nháy đơn giữ nguyên; số giữ nguyên.
function argsToJson(raw) {
  const parts = [];
  let cur = "", inStr = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === "'") { inStr = !inStr; cur += ch; continue; }
    if (ch === "," && !inStr) { parts.push(cur.trim()); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  // Hàm KHÔNG có tham số phải trả "[]", không phải null. Trả null khiến
  // lần chạy đầu báo 11 handler "chưa hiểu" trong khi thực ra chỉ là gọi
  // hàm rỗng — tôi đọc báo cáo sai và tưởng cần viết thêm mẫu.
  if (!parts.length) return "[]";
  const out = parts.map(p => {
    if (p === "this") return '"@this"';
    if (/^'.*'$/.test(p)) return p;                       // chuỗi
    if (/^-?\d+(\.\d+)?$/.test(p)) return p;              // số
    if (/^(true|false|null)$/.test(p)) return p;
    return null;                                          // biểu thức -> bo qua
  });
  return out.some(x => x === null) ? null : "[" + out.join(",") + "]";
}

function classifyReg(code, evt) {
  let m;

  // onkeydown="if(event.key==='Enter') lookupProfile()"
  m = code.match(/^if\s*\(\s*event\.key\s*===\s*'Enter'\s*\)\s*([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*;?$/);
  if (m) {
    const args = argsToJson(m[2]);
    return args ? { act: 'callEnter', fn: m[1], args } : null;
  }

  // onkeydown="if(event.key==='Enter'){event.preventDefault();fn();}"
  m = code.match(/^if\s*\(\s*event\.key\s*===\s*'Enter'\s*\)\s*\{\s*event\.preventDefault\(\)\s*;\s*([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*;\s*\}\s*;?$/);
  if (m) {
    const args = argsToJson(m[2]);
    return args ? { act: 'callEnterBlock', fn: m[1], args } : null;
  }

  // onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();fn();}"
  m = code.match(/^if\s*\(\s*event\.key\s*===\s*'Enter'\s*\|\|\s*event\.key\s*===\s*'\s*'\s*\)\s*\{\s*event\.preventDefault\(\)\s*;\s*([A-Za-z_$][\w$]*)\s*\(([^()]*)\)\s*;\s*\}\s*;?$/);
  if (m) {
    const args = argsToJson(m[2]);
    return args ? { act: 'callEnterOrSpaceBlock', fn: m[1], args } : null;
  }

  // oninput="this.value=this.value.replace(/\D/g,'')"
  if (/^this\.value\s*=\s*this\.value\.replace\(\s*\/\\D\/g\s*,\s*''\s*\)$/.test(code))
    return { act: 'digitsOnly' };
  if (/^this\.value\s*=\s*this\.value\.replace\(\s*\/\\s\/g\s*,\s*''\s*\)$/.test(code))
    return { act: 'noSpace' };

  // onfocus="this.style.borderColor='#E8504A'" / onblur="...='#e0e0e0'"
  m = code.match(/^this\.style\.borderColor\s*=\s*'([^']+)'$/);
  if (m) {
    return evt === 'onfocus'
      ? { act: 'borderFocus', color: m[1] }
      : { act: 'borderBlur', color: m[1] };
  }

  // window.location.reload()
  if (/^window\.location\.reload\(\s*\)$/.test(code)) return { act: 'reload' };

  // scrollIntoView với block:'center'
  m = code.match(/^document\.getElementById\('([^']+)'\)\.scrollIntoView\(\{behavior:'smooth',block:'center'\}\)$/);
  if (m) return { act: 'scrollCenter', target: m[1] };

  // Cuộn giữa rồi focus sau N ms:
  //   document.getElementById('x').scrollIntoView({...block:'center'});
  //   setTimeout(()=>document.getElementById('x').focus(),400)
  m = code.match(/^document\.getElementById\('([^']+)'\)\.scrollIntoView\(\{behavior:'smooth',block:'center'\}\);\s*setTimeout\(\s*\(\)\s*=>\s*document\.getElementById\('([^']+)'\)\.focus\(\)\s*,\s*(\d+)\s*\)$/);
  if (m && m[1] === m[2]) return { act: 'scrollCenterFocus', target: m[1], delay: m[3] };

  // Gọi hàm đơn giản
  m = code.match(RE_CALL);
  if (m) {
    const args = argsToJson(m[2]);
    if (args === null) return null;
    return { act: 'call', fn: m[1], args };
  }

  return null;
}

// ── Chuyển handler của một file ────────────────────────────────────────
function convert(file) {
  const full = path.join(PUBLIC, file);
  let html = fs.readFileSync(full, "utf8");

  const unknown = [];
  let converted = 0;

  html = html.replace(/\s(on[a-z]+)\s*=\s*"([^"]*)"/g, (whole, evt, body) => {
    const code = body.trim();
    if (!code) return whole;

    let r = classify(code);
    // Mẫu riêng cần biết tên sự kiện (onfocus/onblur đổi màu khác nhau)
    if (!r) r = classifyReg(code, evt);
    if (!r) { unknown.push({ evt, code }); return whole; }

    const attrs = [`data-act="${r.act}"`];
    if (r.target) attrs.push(`data-target="${r.target}"`);
    if (r.delay) attrs.push(`data-delay="${r.delay}"`);
    if (r.color) attrs.push(`data-color="${r.color}"`);
    if (r.fn) {
      attrs.push(`data-fn="${r.fn}"`);
      if (r.args) attrs.push(`data-args='${r.args}'`);
    }

    converted++;
    return ' ' + attrs.join(' ');
  });

  if (!converted) {
    console.log(`  ${file}: khong co handler nao de chuyen doi`);
    return { converted: 0, unknown };
  }

  fs.writeFileSync(full, html, "utf8");
  return { converted, unknown };
}

// ── chay ──────────────────────────────────────────────────────────────
const targets = process.argv.slice(2);
if (!targets.length) {
  console.log("  Dung: node sandbox/convert-to-csp.js <file.html> [...]");
  process.exit(0);
}

for (const f of targets) {
  const before = fs.readFileSync(path.join(PUBLIC, f), "utf8");
  const { converted, unknown } = convert(f);
  const after = fs.readFileSync(path.join(PUBLIC, f), "utf8");
  const left = (after.match(/\son[a-z]+\s*=\s*"/g) || []).length;
  console.log(`\n  ${f}`);
  console.log(`    da chuyen doi : ${converted}`);
  console.log(`    con lai inline: ${left}`);
  if (unknown.length) {
    console.log(`    CHUA HIEU ${unknown.length} (giu nguyen trong HTML):`);
    const seen = new Set();
    for (const u of unknown) {
      if (seen.has(u.code)) continue;
      seen.add(u.code);
      console.log(`      ${u.evt}="${u.code.slice(0, 100)}"`);
    }
  }
}