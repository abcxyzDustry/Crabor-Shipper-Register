'use strict';
// Kiểm chứng: trong mọi vùng gán innerHTML, có trường do NGƯỜI DÙNG kiểm soát
// nào chưa được bọc esc() không. Đây là metric đúng — audit-xss đếm chung cả
// biến nội bộ (it.ico, fmtDate(), s.status…) nên báo nhiều false positive.
const fs = require('fs');

const USER_FIELDS = [
  'fullName', 'firstName', 'lastName', 'full_name', 'phone', 'email',
  'bizName', 'address', 'district', 'name', 'message', 'note',
  'bank_name', 'bank_account', 'bank_owner', 'refCode', 'orderId',
  'order_code', 'username', 'title', 'university', 'building',
  'customer_name', 'customer_phone', 'partner_name', 'partner_phone',
  'company', 'taxCode', 'idNumber', 'reason', 'rejectReason',
  'waitingNote', 'content', 'aiReply', 'adminNote',
];
const ALT = USER_FIELDS.map(f => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
const UNESCAPED = new RegExp(
  '\\$\\{\\s*(?!esc\\s*\\()(?:[A-Za-z_$][\\w$]*)\\s*\\.\\s*(' + ALT + ')\\b', 'g');

function rhsRegion(src, from) {
  let i = from, depth = 0, quote = null;
  while (i < src.length) {
    const c = src[i];
    if (quote) { if (c === '\\') { i += 2; continue; } if (c === quote) quote = null; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { quote = c; i++; continue; }
    if (c === '(' || c === '[' || c === '{') { depth++; i++; continue; }
    if (c === ')' || c === ']' || c === '}') { if (depth === 0) break; depth--; i++; continue; }
    if (depth === 0 && c === ';') break;
    i++;
  }
  return src.slice(from, i);
}

let totalChecked = 0, left = [];
for (const f of ['public/admin.html', 'public/hocho-admin.html', 'public/register.html', 'public/hocho-admin.html']) {
  if (!fs.existsSync(f)) continue;
  const src = fs.readFileSync(f, 'utf8');
  const re = /\.innerHTML\s*=\s*/g;
  let m;
  while ((m = re.exec(src))) {
    const start = m.index + m[0].length;
    const region = rhsRegion(src, start);
    UNESCAPED.lastIndex = 0;
    for (const hit of region.matchAll(UNESCAPED)) {
      totalChecked++;
      left.push({ file: f, line: src.slice(0, start).split('\n').length, field: hit[1] });
    }
  }
}

console.log('\n════ TRUONG DU NGUOI DUNG CHUA ESCAPE ════');
if (!left.length) {
  console.log('  KHONG CON — tat ca truong nguoi dung da duoc boc esc()');
} else {
  console.log('  con ' + left.length + ' truong:');
  const byFile = {};
  for (const x of left) (byFile[x.file] ||= []).push(x);
  for (const [file, list] of Object.entries(byFile)) {
    console.log(`   ${file}:`);
    for (const x of list) console.log(`     d${x.line}: .${x.field}`);
  }
}
console.log('  tong truong da kiem tra:', totalChecked);
process.exit(left.length ? 1 : 0);