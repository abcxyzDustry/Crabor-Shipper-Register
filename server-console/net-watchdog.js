'use strict';
// =============================================================================
//  NETWORK WATCHDOG — tự khởi động lại máy khi mất mạng kéo dài
// =============================================================================
//
//  VÌ SAO CẦN
//  Laptop đôi lúc rớt WiFi và không tự hồi. Khi vậy cloudflared ngắt, tunnel
//  chết, crabor.asia không truy cập được cho tới khi có người ngồi sửa.
//
//  VÌ SAO CẨN THẬN
//  Khởi động lại máy là hành động phá hủy — mất dữ liệu chưa lưu. Internet
//  cũng hay tự hồi trong vài chục giây. Nếu watchdog nhảy sai một lần thì
//  người dùng mất công. Vì vậy:
//    1. TẮT mặc định. Phải bật thủ công trong GUI.
//    2. Chỉ "armed" sau khi ĐÃ từng có mạng. Máy bật lên mà không có WiFi thì
//       không bao giờ reboot (nếu không sẽ thành vòng lặp khởi động).
//    3. Phải hỏng LIÊN TỤC đủ ngưỡng (30s), một lần fail là chưa đủ.
//    4. Trước khi reboot có đếm ngược 20s, huỷ được bất kỳ lúc nào.
//    5. Chặn theo số lần: tối đa 2 lần / 6 giờ rồi tự ngắt để tránh loop.
//    6. Hạn chế cần NIC + DNS + TCP. Không có NIC thì KHÔNG reboot — đó là
//       chuyện người dùng tắt WiFi cố ý, reboot không giúp và sẽ loop.
//    7. Tạm dừng khi máy ngủ (suspend). Không bao giờ reboot ngay sau khi mở
//       máy lên — lúc đó WiFi chưa kịp kết nối.
//    8. Cần bật "Tự chạy khi đăng nhập Windows", nếu không sau reboot app
//       không chạy lại thì watchdog vô nghĩa.
// =============================================================================

const os = require('os');
const dns = require('dns');
const net = require('net');

const PROBE_INTERVAL_MS = 8000;   // 8s/lần → ngưỡng 30s = 4 lần fail liên tiếp
const COUNTDOWN_SEC     = 20;     // đếm ngược trước khi reboot
const REBOOT_WINDOW_MS  = 6 * 3600 * 1000;
const REBOOT_MAX        = 2;      // trong REBOOT_WINDOW_MS
const PROBE_TIMEOUT_MS  = 4000;

// IP Cloudflare — kiểm tra raw TCP không cần DNS, tách bạch với lỗi DNS.
const TCP_HOST = '1.1.1.1';
const TCP_PORT = 443;
// Tên miền trung tính để kiểm tra DNS có hoạt động không.
const DNS_NAME = 'cloudflare.com';

let state = null;
let timer = null;
let countdownTimer = null;
let cfg = null;         // { enabled, thresholdSec }
let logFn = () => {};
let onChange = () => {};
let isQuitting = false;
let paused = false;     // máy đang ngủ / app đang tắt
let rebootFn = doReboot;

// ── probe ────────────────────────────────────────────────────────────────────

// Trả về danh sách card mạng đang có địa chỉ (bỏ loopback 127.0.0.1).
function listInterfaces() {
  const out = [];
  const ifs = os.networkInterfaces();
  for (const name of Object.keys(ifs)) {
    for (const a of ifs[name] || []) {
      if (a.internal) continue;
      if (a.family === 'IPv4' || a.family === 4) out.push({ name, address: a.address });
    }
  }
  return out;
}

function tcpProbe(ms = PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      try { socket.destroy(); } catch { /* ignore */ }
      resolve(ok);
    };
    socket.setTimeout(ms);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    try { socket.connect(TCP_PORT, TCP_HOST); } catch { finish(false); }
  });
}

function dnsProbe(ms = PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      clearTimeout(t);
      resolve(ok);
    };
    const t = setTimeout(() => finish(false), ms);
    try {
      dns.lookup(DNS_NAME, (err) => finish(!err));
    } catch { finish(false); }
  });
}

// Mất mạng = có NIC nhưng không ra ngoài được. Không có NIC thì KHÔNG coi là
// mất mạng (xem giải thích ở đầu file).
async function probe() {
  const ifaces = listInterfaces();
  if (!ifaces.length) return { ok: false, reason: 'Không thấy card mạng', ifaces: [] };
  const [tcp, dnsOk] = await Promise.all([tcpProbe(), dnsProbe()]);
  if (tcp && dnsOk) return { ok: true, reason: '', ifaces };
  return {
    ok: false,
    reason: `TCP ${tcp ? 'OK' : 'Lỗi'} · DNS ${dnsOk ? 'OK' : 'Lỗi'}`,
    ifaces,
  };
}

// ── cấu hình ─────────────────────────────────────────────────────────────────

function cfgPath(userDataDir) { return require('path').join(userDataDir, 'net-watchdog.json'); }

function loadCfg(userDataDir) {
  try {
    const raw = JSON.parse(require('fs').readFileSync(cfgPath(userDataDir), 'utf8'));
    const t = Number(raw.thresholdSec);
    return {
      enabled: raw.enabled === true,
      thresholdSec: Number.isFinite(t) && t >= 10 && t <= 600 ? t : 30,
    };
  } catch {
    return { enabled: false, thresholdSec: 30 };   // TẮT mặc định
  }
}

function saveCfg(userDataDir) {
  try {
    // Chỉ lưu 2 khoá người dùng đặt. `userDataDir` là đường dẫn nội bộ,
    // không được ghi ra file.
    require('fs').writeFileSync(
      cfgPath(userDataDir),
      JSON.stringify({ enabled: cfg.enabled, thresholdSec: cfg.thresholdSec }, null, 2));
  } catch (e) {
    logFn('[watchdog] KHONG luoc duoc cau hinh: ' + e.message);
  }
}

// ── vòng đếm ─────────────────────────────────────────────────────────────────

function resetFailures(reason) {
  state.failures = 0;
  state.offlineSec = 0;
  state.lastError = '';
  if (reason) state.lastError = reason;
}

function armIfHealthy() {
  // Chỉ arm sau lần có mạng đầu tiên → chặn vòng lặp reboot khi boot offline.
  if (!state.armed && state.onlineOnce) {
    state.armed = true;
    logFn('[watchdog] da ARM (da thay co mang mot lan)');
  }
}

function startCountdown() {
  if (countdownTimer) return;
  state.countdownSec = COUNTDOWN_SEC;
  logFn(`[watchdog] MAT MANG > ${cfg.thresholdSec}s → dem nguoc ${COUNTDOWN_SEC}s roi khoi dong lai may`);
  onChange();

  countdownTimer = setInterval(() => {
    if (isQuitting || paused) { cancelCountdown('tam dung'); return; }
    state.countdownSec -= 1;
    if (state.countdownSec <= 0) { stopCountdown(); reboot(); return; }
    if (state.countdownSec === 10 || state.countdownSec === 3) {
      logFn(`[watchdog] con ${state.countdownSec}s`);
    }
    onChange();
  }, 1000);
}

function stopCountdown() {
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
}

function cancelCountdown(reason) {
  if (!countdownTimer) return;
  stopCountdown();
  state.countdownSec = 0;
  logFn('[watchdog] HUY khoi dong lai may (' + reason + ')');
  resetFailures('');
  onChange();
}

// Tách riêng để test thay được — test không bao giờ được reboot máy thật.
function doReboot() {
  // /r = restart, /f = đóng app không hỏi, /t 0 = ngay.
  // Không dùng `shutdown /s` (tắt máy) — người dùng muốn máy chạy lại.
  require('child_process').exec('shutdown /r /f /t 0', (err) => {
    if (err) {
      logFn('[watchdog] KHONG lenh duoc khoi dong lai may: ' + err.message);
      state.lastError = 'Không khởi động lại được: ' + err.message;
      onChange();
    }
  });
}

function reboot() {
  // Ghi lại lý do TRƯỚC khi chết để sau reboot còn dấu vết trong log.
  logFn('[watchdog] KHOI DONG LAI MAY — mat mang lien tuc ' + cfg.thresholdSec + 's');
  try {
    require('fs').appendFileSync(
      require('path').join(cfg.userDataDir, 'watchdog-reboots.log'),
      `[${new Date().toISOString()}] reboot do mat mang > ${cfg.thresholdSec}s\n`);
  } catch { /* ignore */ }

  rebootFn();
}

// ── vòng lặp chính ──────────────────────────────────────────────────────────

function alreadyRebootedTooMuch() {
  const now = Date.now();
  state.reboots = (state.reboots || []).filter(t => now - t < REBOOT_WINDOW_MS);
  if (state.reboots.length >= REBOOT_MAX) {
    if (!state.capped) {
      state.capped = true;
      logFn(`[watchdog] DA REBOOT ${REBOOT_MAX} LAN TRONG ${REBOOT_WINDOW_MS / 3600000}h — TU TAT de tranh loop.`);
    }
    return true;
  }
  return false;
}

async function tick() {
  if (!state || !cfg.enabled || isQuitting || paused) return;

  const r = await probe();
  state.ifaces = r.ifaces;
  state.healthy = r.ok;
  state.lastProbeAt = Date.now();

  if (r.ok) {
    state.onlineOnce = true;
    armIfHealthy();
    state.capped = false;
    if (countdownTimer) cancelCountdown('da co lai mang');
    else if (state.failures > 0) logFn('[watchdog] mang da tot lai');
    resetFailures('');
    onChange();
    return;
  }

  // Chưa từng có mạng kể từ lúc bật app → không arm, không reboot.
  if (!state.armed) {
    state.lastError = r.reason;
    state.offlineSec = 0;
    onChange();
    return;
  }

  state.failures += 1;
  state.offlineSec += PROBE_INTERVAL_MS / 1000;
  state.lastError = r.reason;
  onChange();

  const need = Math.max(1, Math.ceil(cfg.thresholdSec / (PROBE_INTERVAL_MS / 1000)));
  if (state.failures < need) {
    logFn(`[watchdog] mat mang ${state.offlineSec}s (${state.failures}/${need})`);
    return;
  }

  if (alreadyRebootedTooMuch()) {
    state.lastError = 'Đã khởi động lại quá nhiều lần — watchdog tạm ngắt';
    onChange();
    return;
  }

  state.reboots.push(Date.now());
  startCountdown();
}

// ── API ──────────────────────────────────────────────────────────────────────

function start(opts) {
  // loadCfg phải chạy TRƯỚC khi gán userDataDir — cfg khởi đầu là null.
  const dir = opts.userDataDir;
  logFn = opts.log || logFn;
  onChange = opts.onChange || onChange;

  cfg = loadCfg(dir);
  cfg.userDataDir = dir;
  state = null;

  state = {
    enabled: cfg.enabled,
    thresholdSec: cfg.thresholdSec,
    healthy: true,
    onlineOnce: false,
    armed: false,
    capped: false,
    failures: 0,
    offlineSec: 0,
    countdownSec: 0,
    lastError: '',
    lastProbeAt: 0,
    ifaces: [],
    reboots: [],
  };

  if (cfg.enabled) {
    logFn(`[watchdog] BAT, nguong ${cfg.thresholdSec}s`);
    // Quét ngay 1 lần rồi đều đặn — tránh phải chờ hết 8s mới biết trạng thái.
    tick();
    timer = setInterval(tick, PROBE_INTERVAL_MS);
  }
  return state;
}

function stop() {
  isQuitting = true;
  if (timer) { clearInterval(timer); timer = null; }
  stopCountdown();
}

// Máy ngủ / người dùng khoá máy: dừng đếm. Mở máy lên thì xoá sạch bộ đếm —
// lúc này WiFi chưa kịp lên, đếm tiếp sẽ reboot oan.
function pause() { paused = true; stopCountdown(); state.failures = 0; state.offlineSec = 0; }
function resume() { paused = false; resetFailures(''); tick(); }

function setEnabled(on, thresholdSec) {
  if (!cfg) throw new Error('watchdog chua khoi dong');
  cfg.enabled = !!on;
  const t = Number(thresholdSec);
  if (Number.isFinite(t) && t >= 10 && t <= 600) cfg.thresholdSec = t;
  saveCfg(cfg.userDataDir);
  state.enabled = cfg.enabled;
  state.thresholdSec = cfg.thresholdSec;

  if (timer) { clearInterval(timer); timer = null; }
  if (cfg.enabled) {
    logFn(`[watchdog] BAT, nguong ${cfg.thresholdSec}s`);
    resetFailures('');
    state.armed = false;          // arm lại từ đầu, cần một lần có mạng
    tick();
    timer = setInterval(tick, PROBE_INTERVAL_MS);
  } else {
    logFn('[watchdog] TAT');
    stopCountdown();
    resetFailures('');
  }
  onChange();
  return snapshot();
}

function snapshot() {
  if (!state) return null;
  return { ...state, countdownTotal: COUNTDOWN_SEC, intervalSec: PROBE_INTERVAL_MS / 1000 };
}

module.exports = {
  start, stop, pause, resume, setEnabled, cancelCountdown, snapshot, probe,
  // nội bộ, phục vụ test
  _internal: {
    listInterfaces, tcpProbe, dnsProbe, loadCfg,
    REBOOT_MAX, COUNTDOWN_SEC, PROBE_INTERVAL_MS,
    // Test thay hàm reboot để không bao giờ reboot máy thật.
    setReboot: (fn) => { rebootFn = typeof fn === 'function' ? fn : doReboot; },
    forceCountdown: () => { if (cfg && state && state.armed) startCountdown(); },
  },
};
