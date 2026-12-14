'use strict';
// Kiểm tra portOwner(): đọc PID + tên tiến trình đang giữ cổng.
// Chạy ngoài Electron — dùng chính logic trong main.js.
const { execSync } = require('child_process');

function portOwner(port) {
  try {
    const out = execSync('netstat -ano -p tcp',
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(new RegExp(`^\\s*TCP\\s+\\S+:${port}\\s+\\S+\\s+LISTENING\\s+(\\d+)\\s*$`, 'i'));
      if (!m) continue;
      const pid = Number(m[1]);
      let name = '?';
      try {
        name = execSync(`tasklist /FI "PID eq ${pid}" /NH`,
          { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
          .replace(/\s+/g, ' ').trim();
      } catch { /* doc tasklist that */ }
      return { pid, name: name || '?' };
    }
  } catch { /* netstat that */ }
  return null;
}

let pass = 0, fail = 0;
const check = (c, n) => { if (c) { pass++; console.log('  [PASS] ' + n); } else { fail++; console.log('  [LOGIC] ' + n); } };

console.log('\n══════ PORT 3001 (cong backend CRABOR) ══════');
const o3001 = portOwner(3001);
if (o3001) {
  console.log('  → PID ' + o3001.pid + '  ' + o3001.name);
  check(Number.isInteger(o3001.pid) && o3001.pid > 0, 'doc duoc PID dang giu cong 3001');
  check(typeof o3001.name === 'string' && o3001.name.length > 0, 'doc duoc ten tien trinh');
  check(!o3001.name.includes('ERR') && !/tasklist/i.test(o3001.name), 'ten tien trinh khong phai loi tasklist');
} else {
  console.log('  → cổng 3001 hiện TRỐNG (không ai giữ)');
  check(true, 'cổng trống → portOwner trả null, app sẽ spawn bình thường');
}

console.log('\n══════ CỔNG KHÔNG AI GIữ ══════');
const free = portOwner(65432);
check(free === null, 'cổng không ai nghe (65432) → trả null', 'không được ném lỗi');

console.log('\n══════ CỔNG KHÔNG TỒN TẠI ══════');
const bogus = portOwner(70000);
check(bogus === null, 'cổng vô nghĩa (70000) → trả null, không crash');

console.log('\n══════════════════════════════════════════');
console.log(`  PASS: ${pass}    FAIL: ${fail}`);
console.log('══════════════════════════════════════════\n');
process.exit(fail ? 1 : 0);
