'use strict';
// =============================================================================
//  Fix stored XSS: bọc esc() quanh giá trị đến từ DB trước khi nối vào innerHTML
// =============================================================================
//  Bài học từ lần chạy đầu: KHÔNG được xử lý theo từng dòng. Template literal
//  của hocho-admin.html trải qua nhiều dòng (innerHTML = ` ở dòng 535, nội dung
//  bắt đầu dòng 536) nên regex theo dòng không bao giờ khớp → tưởng như an toàn.
//
//  Cách đúng: quét toàn file, với mỗi lần gán `.innerHTML =` thì lấy trọn vùng
//  biểu thức bên phải (tới `;` ở độ sâu 0, bỏ qua chuỗi), rồi mới thay thế.
const fs = require('fs');

// Trường chuỗi do người dùng kiểm soát: tên trong hồ sơ, tên quán, tin nhắn,
// ghi chú, thông tin ngân hàng… Đều có thể chứa HTML nếu server không lọc
// (server.js:471 chỉ chống NoSQL injection, không lọc HTML).
const USER_FIELDS = [
  'fullName', 'firstName', 'lastName', 'full_name', 'phone', 'email',
  'bizName', 'address', 'district', 'name', 'message', 'note',
  'bank_name', 'bank_account', 'bank_owner', 'refCode', 'orderId',
  'order_code', 'username', 'title', 'university', 'building',
  'customer_name', 'customer_phone', 'partner_name', 'partner_phone',
  'company', 'taxCode', 'idNumber', 'reason', 'rejectReason',
  'waitingNote', 'content', 'aiReply', 'adminNote',
];
const FIELD_ALT = USER_FIELDS.map(f => f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');

// ${obj.field}  |  ${obj.field||''}  |  ${obj.field ?? '—'}
// [^}]* phải cân nhắc ngoặc nhọn lồng → dùng cân bằng thay vì [^}]*
const INTERP = new RegExp(
  '\\$\\{\\s*([A-Za-z_$][\\w$]*)\\.(' + FIELD_ALT + ')\\b' +
  '((?:\\{[^}]*\\}|[^}])*)\\}', 'g');

// Lấy trọn vùng biểu thức bên phải của `.innerHTML =`, tới `;` ở độ sâu 0.
function rhsRegion(src, from) {
  let i = from, depth = 0, quote = null;
  while (i < src.length) {
    const c = src[i];
    if (quote) {
      if (c === '\\') { i += 2; continue; }
      if (c === quote) quote = null;
      i++; continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; i++; continue; }
    if (c === '(' || c === '[' || c === '{') { depth++; i++; continue; }
    if (c === ')' || c === ']' || c === '}') {
      if (depth === 0) break;
      depth--; i++; continue;
    }
    if (depth === 0 && c === ';') break;
    i++;
  }
  return src.slice(from, i);
}

function lineAt(src, idx) { return src.slice(0, idx).split('\n').length; }

function fixFile(path, label) {
  let src = fs.readFileSync(path, 'utf8');
  const assign = /\.innerHTML\s*=\s*/g;
  // Thu thập mọi edit, rồi áp NGƯỢC THỨ TỰ. Lần trước dùng con trỏ `cursor`
  // tiến dần, nên khi vùng gán thứ hai bắt đầu trước `cursor` của vùng thứ nhất
  // thì `cursor` lùi lại và nuốt mất ký tự — cụ thể là mất dấu `;` ở `.join('')`.
  // Áp ngược thì mọi offset của vùng phía trước vẫn còn đúng.
  const edits = [];
  let total = 0, skipped = 0;
  let m;
  assign.lastIndex = 0;
  while ((m = assign.exec(src))) {
    const start = m.index + m[0].length;
    const region = rhsRegion(src, start);
    if (region.indexOf('${') === -1) continue;
    let n = 0;
    const replaced = region.replace(INTERP, (full, obj, field, rest) => {
      n++; total++;
      return `\${esc(${obj}.${field}${rest})}`;
    });
    if (!n) continue;
    if (replaced.length > region.length * 3) { skipped++; continue; }   // phòng chạy tràn
    edits.push({ start, end: start + region.length, text: replaced });
  }
  edits.sort((a, b) => b.start - a.start);
  for (const e of edits) src = src.slice(0, e.start) + e.text + src.slice(e.end);

  fs.writeFileSync(path, src, 'utf8');
  const l = [...new Set(edits.map(e => lineAt(fs.readFileSync(path, 'utf8'), 0) && 0))];
  console.log(`  ${label}: bọc ${total} giá trị ở ${edits.length} vùng gán innerHTML${skipped ? ` (bỏ qua ${skipped} vùng bị nghi)` : ''}`);
  return { total, regions: edits.length };
}

console.log('\n════ BỌC esc() ════');
fixFile('public/admin.html', 'admin.html');
fixFile('public/hocho-admin.html', 'hocho-admin.html');
