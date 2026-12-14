'use strict';
// Chứng minh esc() thực sự chặn XSS — dùng payload thật, không đụng DB production.
const PAYLOADS = [
  '<img src=x onerror=alert(1)>',
  '"><script>alert(1)</script>',
  "javascript:alert('xss')",
  "<svg/onload=alert(1)>",
  "' onmouseover='alert(1)",
];

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const DANGEROUS = /<\s*(script|img|svg|iframe)/i;

let pass = 0, fail = 0;
const check = (c, n) => { if (c) { pass++; console.log('  [PASS] ' + n); } else { fail++; console.log('  [LOGIC] ' + n); } };

console.log('\n════ esc() CHẶN PAYLOAD XSS ════');
// Bản chất của việc escape: sau khi escape, KHÔNG CÒN ký tự nào có thể thoát
// ra khỏi text node hoặc phá vỡ thuộc tính HTML. Tức là output không được chứa
// < > " ' nguyên trạng.
//
// Lưu ý: chuỗi "onerror=" hay "javascript:" VẪN còn trong output — nhưng đó chỉ
// là text hiển thị cho người đọc, không phải thuộc tính HTML, nên vô hại.
// (Bản test đầu tiên của tôi đòi phải xoá hẳn các chuỗi đó → sai, gây báo động giả.)
const RAW = /[<>"']/;

for (const p of PAYLOADS) {
  const out = esc(p);
  check(!RAW.test(out), `"${p.slice(0, 34)}" → không còn ký tự phá vỡ HTML`);
}

// Biến thể: giá trị rỗng / null không được ném lỗi
console.log('\n════ EDGE CASE ════');
check(esc(null) === '', 'null → chuỗi rỗng');
check(esc(undefined) === '', 'undefined → chuỗi rỗng');
check(esc(0) === '0', 'số 0 giữ nguyên');
check(esc(false) === 'false', 'false giữ nguyên');
check(esc({ a: 1 }) === '[object Object]', 'object không ném lỗi');
check(esc('<b>&amp;</b>') === '&lt;b&gt;&amp;amp;&lt;/b&gt;', 'escape hai lần vẫn an toàn (idempotent theo hướng an toàn)');

// Tên tiếng Việt + dấu nháy thực tế không bị hỏng
const vn = 'Nguyễn Văn "An" & Bé';
const outVn = esc(vn);
check(outVn.includes('&amp;') && outVn.includes('&quot;') && outVn.includes('Nguyễn'),
  'tên tiếng Việt + dấu nháy kép được escape đúng, không mất ký tự');

console.log('\n══════════════════════════════════════════');
console.log(`  PASS: ${pass}    FAIL: ${fail}`);
console.log('══════════════════════════════════════════\n');
process.exit(fail ? 1 : 0);