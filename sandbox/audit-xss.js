'use strict';
// Phân tích XSS tĩnh: tìm innerHTML = ... nhận ${...} KHÔNG được escape.
// Đây là cách duy nhất để biết chắc chỗ nào nguy hiểm, đọc tay 155 dòng innerHTML thì không đủ.

const fs = require('fs');
const path = require('path');

const PUB = process.argv[2] || 'public';
const ESCAPERS = /\b(esc|escHtml|escapeHtml|escAttr|sanitize|htmlEscape|e\()\s*\(/i;

function lineOf(src, idx) {
  return src.slice(0, idx).split('\n').length;
}

// Cắt "phai cua ben phai" cua innerHTML = cho den het dau cham/semicolon/dung trong template
function extractRhs(src, from) {
  let i = from;
  let depth = 0;
  let out = '';
  // Bỏ qua chuoi ' " `
  let quote = null;
  while (i < src.length && out.length < 4000) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { out += src.slice(i, i + 2); i += 2; continue; }
      if (c === quote) quote = null;
      out += c; i++; continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; out += c; i++; continue; }
    if (c === '(' || c === '[' || c === '{') { depth++; out += c; i++; continue; }
    if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) break;
      depth--; out += c; i++; continue;
    }
    if (depth === 0 && (c === ';' || c === ',')) break;
    out += c; i++;
  }
  return out;
}

let total = 0, risky = 0, safeInterp = 0;
const findings = [];

for (const name of fs.readdirSync(PUB).filter(f => f.endsWith('.html'))) {
  const src = fs.readFileSync(path.join(PUB, name), 'utf8');
  const re = /\.innerHTML\s*=\s*/g;
  let m;
  while ((m = re.exec(src))) {
    total++;
    const rhs = extractRhs(src, m.index + m[0].length);
    const ln = lineOf(src, m.index);
    // Lay cac bien duoc noi bang ${...}
    const interps = [...rhs.matchAll(/\$\{([^}]*)\}/g)].map(x => x[1].trim());
    if (!interps.length) continue;
    const unescaped = interps.filter(x => !ESCAPERS.test(x));
    if (!unescaped.length) { safeInterp++; continue; }
    // Loai bo rong: noi truc tiep chuoi hang (khong phai bien)
    const realRisk = unescaped.filter(x =>
      /[A-Za-z_$][\w.$[\]'"]*\s*(\.|\?|\||\+)/.test(x) || /\$\(/.test(x) || /[a-z_$]/i.test(x));
    if (!realRisk.length) { safeInterp++; continue; }
    risky++;
    findings.push({ file: name, line: ln, vars: realRisk.slice(0, 6), rhs: rhs.trim().slice(0, 150) });
  }
}

console.log('\n════════ XSS: innerHTML KHONG escape ════════');
console.log('  tong innerHTML        :', total);
console.log('  noi an toan (escape)   :', safeInterp);
console.log('  NGUY HIEM (khong escape):', risky);
console.log('  (chi dem nhung cho noi co bien noi truc tiep)');

const byFile = {};
for (const f of findings) (byFile[f.file] ||= []).push(f);
for (const [file, list] of Object.entries(byFile).sort((a, b) => b[1].length - a[1].length)) {
  console.log(`\n  ── ${file} (${list.length}) ──`);
  for (const f of list.slice(0, 40)) {
    console.log(`    d${f.line}: ${f.vars.join(' | ')}`);
  }
  if (list.length > 40) console.log(`    ... va ${list.length - 40} cho khac`);
}
