'use strict';
// Cửa sổ cảnh báo đếm ngược — đồng bộ với net-watchdog.js.
// File riêng vì CSP của index.html chặn inline script.
const $ = id => document.getElementById(id);

function render(s) {
  const n = s && s.net;
  if (!n || n.countdownSec <= 0) { document.body.style.display = 'none'; return; }
  document.body.style.display = '';

  $('cd').textContent = n.countdownSec + 's';
  $('ttl').textContent = 'Mất kết nối Internet ' + n.offlineSec + ' giây';
  $('why').textContent = n.lastError
    ? n.lastError + ' · ngưỡng ' + n.thresholdSec + 's · đã thử ' + n.failures + ' lần'
    : 'ngưỡng ' + n.thresholdSec + 's';

  // Dưới 10s thì đổi nút thành hành động rõ ràng hơn.
  const c = $('cancel');
  if (n.countdownSec <= 10) {
    c.textContent = 'HỦY — dừng lại (' + n.countdownSec + 's)';
    c.style.background = 'var(--bad)';
    c.style.color = '#fff';
  } else {
    c.textContent = 'Giữ máy, hủy khởi động lại';
    c.style.background = 'var(--ok)';
    c.style.color = '#06210f';
  }
}

window.api.onState(render);
window.api.getState().then(render).catch(() => {});

$('cancel').addEventListener('click', () => window.api.cancelNetReboot());
