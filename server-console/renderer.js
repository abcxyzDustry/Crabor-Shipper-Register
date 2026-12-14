'use strict';
// =============================================================================
//  CRABOR Server Console — renderer
//
//  File này TRƯỚC đây nằm inline trong index.html. CSP trong index.html khai
//  báo "default-src 'self'" mà KHÔNG có script-src, nên default-src áp cho
//  script và Electron chặn inline script:
//    "Refused to execute inline script because it violates ... default-src 'self'"
//  => render() không bao giờ chạy, UI đứng yên ở HTML tĩnh (đều hiện "—").
//  Tách ra file ngoài để 'self' cho phép, không cần nới CSP thêm 'unsafe-inline'.
// =============================================================================

const $ = id => document.getElementById(id);

function setPill(el, ok, onText, offText) {
  el.className = 'pill ' + (ok === null ? 'idle' : ok ? 'ok' : 'bad');
  el.textContent = ok === null ? '—' : ok ? onText : offText;
}

function render(s) {
  const allOk = s.backendRunning && s.tunnelRunning && s.health.public?.ok;

  $('dot').className = 'dot ' + (allOk ? 'ok' : s.starting ? '' : 'bad');
  $('sub').textContent = allOk
    ? 'Đang hoạt động — crabor.asia truy cập bình thường'
    : s.starting ? 'Đang khởi động, vui lòng chờ…' : 'Có vấn đề — xem chi tiết bên dưới';

  setPill($('pillPublic'), s.health.public?.ok ?? null, 'HTTP 200', s.health.public?.code ? 'HTTP ' + s.health.public.code : 'Không kết nối');
  $('site').href = s.publicUrl;

  $('bName').textContent = s.backendRunning ? 'Đang chạy' : 'Đã dừng';
  $('bMeta').textContent = s.backendPid
    ? `PID ${s.backendPid} · 127.0.0.1:${s.port}`
    : `cổng ${s.port}`;
  setPill($('pillBack'), s.health.local?.ok ?? null, 'OK', 'Lỗi');

  $('tName').textContent = s.tunnelRunning ? 'Đang chạy' : 'Đã dừng';
  $('tMeta').textContent = s.tunnelPid ? `PID ${s.tunnelPid}` : 'chưa kết nối';
  setPill($('pillTun'), s.tunnelRunning, 'OK', 'Dừng');

  $('auto').checked = s.autostart;
  $('warnEnv').style.display = s.hasEnv ? 'none' : 'block';

  renderNet(s.net, s.autostart);

  const noB = $('noBackend');
  noB.style.display = s.backendExists ? 'none' : 'block';
  if (!s.backendExists) $('noBackendPath').textContent = s.projectRoot;

  // Cổng bị chiếm: nói rõ nguyên nhân thay vì chỉ "Có vấn đề".
  const pc = $('warnPort');
  if (pc) {
    if (s.portConflict) {
      const o = s.portConflict.owner;
      pc.style.display = 'block';
      pc.textContent = 'Cổng ' + s.portConflict.port + ' đang bị tiến trình khác chiếm nên backend không khởi động được '
        + '(lỗi EADDRINUSE).'
        + (o ? ' Tiến trình giữ cổng: ' + o.name + ' — PID ' + o.pid + '.' : '')
        + ' Mở Task Manager → tab Chi tiết, kết thúc PID đó, rồi bấm Khởi động lại. '
        + 'Nếu Task Manager không cho tắt, hãy mở nó bằng "Run as administrator". '
        + 'Lưu ý: nếu PID nằm trong cột "Chạy với tư cách quản trị viên" thì cần mở Task Manager quyền quản trị.';
    } else {
      pc.style.display = 'none';
    }
  }
}

// ── Watchdog mạng ───────────────────────────────────────────────────────────
function renderNet(n, autostart) {
  const on = $('netOn');
  if (!n) return;
  if (document.activeElement !== on) on.checked = !!n.enabled;
  $('netOpts').style.display = n.enabled ? 'flex' : 'none';

  const thr = $('netThreshold');
  if (document.activeElement !== thr && Number(thr.value) !== n.thresholdSec) {
    thr.value = n.thresholdSec;
  }

  const card = $('netStatus');
  if (n.countdownSec > 0) {
    card.textContent = '⚠ ĐANG ĐẾM NGƯỢC — khởi động lại máy sau ' + n.countdownSec + 's'
      + (n.lastError ? ' (' + n.lastError + ')' : '');
    card.style.color = 'var(--bad)';
  } else if (!n.healthy) {
    card.textContent = 'Đang mất mạng ' + n.offlineSec + 's — chờ đủ ' + n.thresholdSec + 's mới xử lý'
      + (n.lastError ? ' · ' + n.lastError : '');
    card.style.color = 'var(--warn)';
  } else {
    card.textContent = 'Mạng ổn · kiểm tra mỗi ' + n.intervalSec + 's · ngưỡng ' + n.thresholdSec + 's';
    card.style.color = 'var(--dim)';
  }

  // Vì sao chưa được reboot — nói rõ để người dùng không tưởng app hỏng.
  const arm = $('netArmed');
  if (n.capped) {
    arm.textContent = '⛔ Đã khởi động lại quá nhiều lần trong 6 giờ — watchdog tạm ngắt để tránh lặp.';
    arm.style.color = 'var(--bad)';
  } else if (!n.onlineOnce) {
    arm.textContent = 'Chờ lần đầu có mạng. Nếu bạn cố ý tắt WiFi thì máy sẽ không bao giờ khởi động lại.';
    arm.style.color = 'var(--dim)';
  } else if (!n.armed) {
    arm.textContent = 'Đang chờ một lần kiểm tra thành công để kích hoạt.';
    arm.style.color = 'var(--dim)';
  } else if (!n.ifaces.length) {
    arm.textContent = 'Không thấy card mạng — coi như bạn tắt WiFi cố ý nên watchdog không hành động.';
    arm.style.color = 'var(--dim)';
  } else {
    arm.textContent = 'Đang kích hoạt · card mạng: ' + n.ifaces.map(i => i.name).join(', ');
    arm.style.color = 'var(--dim)';
  }

  // Watchdog chỉ hữu ích nếu sau reboot app tự chạy lại.
  const warn = $('netWarn');
  if (n.enabled && !autostart) {
    warn.style.display = 'block';
    warn.textContent = 'Cần bật "Tự chạy khi đăng nhập Windows" — nếu không, sau khi khởi động lại app sẽ không chạy lại.';
  } else {
    warn.style.display = 'none';
  }
}

$('netOn').addEventListener('change', async (e) => {
  const thr = Number($('netThreshold').value) || 30;
  const r = await window.api.setNetWatchdog(e.target.checked, thr);
  if (r && !r.ok) {
    $('netOn').checked = false;
    $('netStatus').textContent = 'Không bật được: ' + (r.message || 'lỗi không rõ');
    $('netStatus').style.color = 'var(--bad)';
  }
});

$('netApply').addEventListener('click', async () => {
  let thr = Math.round(Number($('netThreshold').value));
  if (!(thr >= 10 && thr <= 600)) thr = 30;
  $('netThreshold').value = thr;
  await window.api.setNetWatchdog($('netOn').checked, thr);
});

$('btnRebootNow').addEventListener('click', () => window.api.rebootNow());

$('auto').addEventListener('change', async (e) => {
  await window.api.setAutostart(e.target.checked);
});

$('btnRestart').addEventListener('click', async () => {
  $('btnRestart').disabled = true;
  $('btnRestart').textContent = 'Đang khởi động lại…';
  await window.api.restart();
  setTimeout(() => { $('btnRestart').disabled = false; $('btnRestart').textContent = 'Khởi động lại'; }, 6000);
});

$('btnOpen').addEventListener('click', () => window.api.openBrowser('https://crabor.asia'));

$('btnLogs').addEventListener('click', async () => {
  const p = $('log');
  if (p.style.display === 'none') {
    const l = await window.api.getLogs();
    p.textContent =
      `Thư mục log: ${l.dir}\n\n── backend-error.log ──\n${l.backend}\n\n── tunnel-error.log ──\n${l.tunnel}`;
    p.style.display = 'block';
    $('btnLogs').textContent = 'Ẩn log';
  } else {
    p.style.display = 'none';
    $('btnLogs').textContent = 'Xem log';
  }
});

$('btnPick').addEventListener('click', async () => {
  const d = await window.api.pickProject();
  if (d) $('log').textContent = 'Đã đổi thư mục: ' + d;
});

window.api.onState(render);
window.api.getState().then(render).catch((e) => {
  $('sub').textContent = 'Lỗi giao diện: ' + e.message;
});
