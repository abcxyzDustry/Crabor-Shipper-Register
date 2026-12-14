'use strict';
// Kiểm tra logic đọc autostart từ registry — chạy ngoài Electron.
const { execSync } = require('child_process');

function readAutostart() {
  try {
    const out = execSync(
      'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "CRABOR Server"',
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return /crabor\s+server/i.test(out);
  } catch {
    return false;
  }
}

console.log('  reg doc duoc :', readAutostart());
console.log('  => phai la true neu muc Run "CRABOR Server" ton tai');

// Ngược lại: hỏi một mục chắc chắn không tồn tại -> phải false, không ném lỗi
try {
  execSync('reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "KHONG_CO_MUC_NAY_12345"',
    { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  console.log('  (!) reg tra ve 0 exit, khong mong doi');
} catch {
  console.log('  mục không tồn tại -> execSync ném lỗi, được catch trả false: OK');
}
