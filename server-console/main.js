'use strict';
// =============================================================================
//  CRABOR Server Console — tiến trình quản lý backend + Cloudflare Tunnel
//
//  Khi bật máy: app tự chạy ẩn (không cần đăng nhập Windows), tự khởi động
//  backend và tunnel, nên crabor.asia luôn sống.
//
//  Không cần quyền Administrator: Electron tự chạy khi đăng nhập qua
//  HKCU\...\Run, chỉ đúng user hiện tại — an toàn hơn Task Scheduler chạy
//  SYSTEM ở mức HIGHEST.
//
//  Chạy backend bằng Node đi kèm Electron (ELECTRON_RUN_AS_NODE=1) để máy
//  không cần cài Node.js riêng.
// =============================================================================

const {
  app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, nativeImage,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');
const NetWatchdog = require('./net-watchdog');

const PORT = Number(process.env.CRABOR_PORT) || 3001;
const TUNNEL_NAME = 'crabor-prod';
const LOCAL_HEALTH = `http://127.0.0.1:${PORT}/api/health`;
const PUBLIC_URL = 'https://crabor.asia';
const TRAY_TICK = 10000;

// ── Trạng thái ──────────────────────────────────────────────────────────────
const state = {
  backend: { proc: null, running: false, startedAt: null },
  tunnel:  { proc: null, running: false, startedAt: null, connections: 0 },
  health:  { local: null, public: null },
  autostart: false,
  starting: false,
  net: null,          // trạng thái network watchdog (xem net-watchdog.js)
  // Cổng 3001 bị tiến trình khác chiếm. Không có cờ này thì backend crash
  // EADDRINUSE cứ mỗi 15s mà GUI chỉ báo "Có vấn đề" — rất khó đoán.
  portConflict: null,
};

let win = null;
let tray = null;
let pollTimer = null;

// =============================================================================
//  Tìm thư mục project (chứa server.js)
// =============================================================================
// Chạy dev:  server-console/  ->  ..
let projectRoot = path.resolve(__dirname, '..');
if (process.resourcesPath && !fs.existsSync(path.join(projectRoot, 'server.js'))) {
  // Bản đóng gói: app.asar nằm trong resources/, phải tìm thư mục thật
  projectRoot = findProjectRoot();
}

// Dùng function declaration (được hoist) vì findProjectRoot() chạy TRƯỚC dòng
// này. Nếu dùng `const isBackend = ...` thì packaged app chết ngay với
// "Cannot access 'isBackend' before initialization" — dev mode không lộ vì
// nhánh if ở trên không chạy.
function isBackend(d) {
  return !!d && fs.existsSync(path.join(d, 'server.js'));
}

// Dò thư mục chứa server.js — tránh bắt người dùng chọn tay mỗi lần cài.
// Thư mục backend của CRABOR — không nhặt server.js của project khác nằm cùng
// Downloads (từng xảy ra: app chạy nhầm crab-backend và chết vì thiếu module).
function isCraborBackend(d) {
  if (!isBackend(d)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8'));
    if (pkg && pkg.name === 'crabor-server') return true;
  } catch { /* khong co package.json */ }
  return fs.existsSync(path.join(d, '.env')) && fs.existsSync(path.join(d, 'server-console'));
}

function findProjectRoot() {
  const home = app.getPath('home');
  const cfgPath = path.join(app.getPath('userData'), 'paths.json');
  const candidates = [];

  // 1. Đường dẫn đã lưu từ lần chọn trước
  try {
    const saved = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (saved.projectRoot && isBackend(saved.projectRoot)) return saved.projectRoot;
  } catch { /* chua co cau hinh */ }

  // 2. Bố cục repo thông thường: <project>/server-console -> <project>
  candidates.push(path.resolve(__dirname, '..', '..'));
  candidates.push(path.resolve(__dirname, '..'));

  // 3. Quét 1–2 cấp trong Downloads (hay đặt source ở đó)
  for (const base of ['Downloads', 'Documents', 'Desktop']) {
    const baseDir = path.join(home, base);
    if (!fs.existsSync(baseDir)) continue;
    let entries = [];
    try { entries = fs.readdirSync(baseDir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (!e.isDirectory()) continue;
      candidates.push(path.join(baseDir, e.name));
      let sub = [];
      try { sub = fs.readdirSync(path.join(baseDir, e.name), { withFileTypes: true }); } catch { continue; }
      for (const s of sub) if (s.isDirectory()) candidates.push(path.join(baseDir, e.name, s.name));
    }
  }

  for (const c of candidates) if (isCraborBackend(c)) return c;
  for (const c of candidates) if (isBackend(c)) return c;
  return path.resolve(__dirname, '..'); // chưa tìm thấy -> UI sẽ hỏi
}

function saveProjectRoot(dir) {
  const cfgPath = path.join(app.getPath('userData'), 'paths.json');
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify({ projectRoot: dir }, null, 2));
}

// =============================================================================
//  Tiến trình con
// =============================================================================
// File đóng gói nằm trong app.asar là filesystem VÀO, không thể spawn trực tiếp.
// electron-builder giải nén các mục trong "asarUnpack" sang app.asar.unpacked.
// Hàm này trỏ về bản giải nén khi đang chạy bản đóng gói.
function realPath(rel) {
  if (!rel.includes('app.asar')) return rel;
  return rel.replace('app.asar', 'app.asar.unpacked');
}

// cloudflared đóng gói kèm trong bin/; nếu thiếu thì dùng bản cài trên máy
function cloudflaredPath() {
  const unpacked = realPath(path.join(__dirname, 'bin', 'cloudflared.exe'));
  if (fs.existsSync(unpacked)) return unpacked;
  const installed = 'C:\\Program Files (x86)\\cloudflared\\cloudflared.exe';
  return fs.existsSync(installed) ? installed : null;
}

function tunnelConfigPath() {
  const unpacked = realPath(path.join(__dirname, 'cloudflared-config.yml'));
  return fs.existsSync(unpacked) ? unpacked : null;
}

function logTail(file, n = 25) {
  try {
    const s = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
    return s.slice(-n).join('\n');
  } catch { return '(chua co log)'; }
}

// Cổng có đang bị tiến trình khác chiếm không? Thử bind rồi buông ngay.
// Dùng trước khi spawn backend để biết chính xác nguyên nhân EADDRINUSE
// thay vì để backend crash rồi mới đoán.
function isPortBusy(port) {
  return new Promise((resolve) => {
    const net = require('net');
    const srv = net.createServer();
    srv.once('error', () => resolve(true));
    srv.once('listening', () => srv.close(() => resolve(false)));
    try { srv.listen(port, '127.0.0.1'); } catch { resolve(true); }
  });
}

// Ai đang giữ cổng? netstat -ano cho PID, không cần quyền admin như
// Get-CimInstance (đọc cmdline của tiến trình quyền cao sẽ ra rỗng).
function portOwner(port) {
  try {
    const out = require('child_process').execSync(`netstat -ano -p tcp`,
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(new RegExp(`^\\s*TCP\\s+\\S+:${port}\\s+\\S+\\s+LISTENING\\s+(\\d+)\\s*$`, 'i'));
      if (!m) continue;
      const pid = Number(m[1]);
      let name = '?';
      try {
        name = require('child_process').execSync(
          `tasklist /FI "PID eq ${pid}" /NH`, { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
          .replace(/\s+/g, ' ').trim();
      } catch { /* doc tasklist that → để '?' */ }
      return { pid, name: name || '?' };
    }
  } catch { /* netstat that → coi như khong ro */ }
  return null;
}

function startBackend() {
  // Không spawn nếu cổng đã bị chiếm — tránh vòng lặp crash mỗi 15s.
  isPortBusy(PORT).then((busy) => {
    if (app.isQuitting) return;
    if (busy && !state.backend.proc) {
      const owner = portOwner(PORT);
      state.portConflict = { port: PORT, at: Date.now(), owner };
      log(`[backend] CONG ${PORT} DA BI TIEN TRINH KHAC CHIEM`
        + (owner ? ` (PID ${owner.pid}: ${owner.name})` : '') + ' — khong spawn (EADDRINUSE)');
      pushState();
      return;
    }
    state.portConflict = null;
    spawnBackend();
  });
}

// Node nhúng của Electron 33 là 20.18.3 (đã EOL, không nhận bản vá 21/10/2026).
// Ưu tiên Node hệ thống đã vá; máy chưa cài Node thì vẫn chạy bằng Node nhúng.
const PATCHED_RUNTIMES = { 22: [23, 4], 24: [22, 1], 26: [12, 1] };

function isPatchedRuntime(version) {
  const [maj, min, pat] = String(version).trim().split('.').map(Number);
  if (![maj, min, pat].every(Number.isFinite)) return false;
  if (maj >= 27) return true;
  const need = PATCHED_RUNTIMES[maj];
  if (!need) return false;
  if (min !== need[0]) return min > need[0];
  return pat >= need[1];
}

function resolveBackendRuntime() {
  const candidates = [
    process.env.CRABOR_NODE_EXE,
    'C:\\Program Files\\nodejs\\node.exe',
    path.join(app.getPath('home'), 'node-v24.22.1-win-x64', 'node.exe'),
  ].filter(Boolean);

  for (const exe of candidates) {
    try {
      if (!fs.existsSync(exe)) continue;
      const version = execFileSync(exe, ['-p', 'process.versions.node'], {
        encoding: 'utf8', windowsHide: true, timeout: 5000,
      }).trim();
      if (isPatchedRuntime(version)) return { exe, version };
      log(`[backend] bo qua ${exe}: Node ${version} chua duoc va`);
    } catch (e) {
      log(`[backend] bo qua ${exe}: ${e.message}`);
    }
  }

  return { exe: process.execPath, version: process.versions.node };
}

function spawnBackend() {
  const logDir = app.getPath('userData');
  const out = fs.openSync(path.join(logDir, 'backend.log'), 'a');
  const err = fs.openSync(path.join(logDir, 'backend-error.log'), 'a');

  const runtime = resolveBackendRuntime();
  log(`[backend] runtime: ${runtime.exe} (Node ${runtime.version})`);

  state.backend.proc = spawn(runtime.exe, ['server.js'], {
    cwd: projectRoot,
    windowsHide: true,
    stdio: ['ignore', out, err],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_ENV: 'production' },
  });
  state.backend.running = true;
  state.backend.startedAt = Date.now();

  state.backend.proc.on('error', (err) => {
    log(`[backend] loi khoi dong: ${err.message}`);
    state.backend.running = false;
    state.backend.proc = null;
    pushState();
  });
  state.backend.proc.on('exit', (code) => {
    state.backend.running = false;
    state.backend.proc = null;
    pushState();
    // Backend chết thì dừng tunnel cho khỏi báo 502 rác, rồi thử lại
    stopTunnel();
    if (!app.isQuitting) {
      log(`[backend] ket thuc voi code ${code} — thu lai sau 15s`);
      setTimeout(() => { if (!app.isQuitting) startBackend(); }, 15000);
    }
  });
  log(`[backend] khoi dong, pid ${state.backend.proc.pid}`);
}

function startTunnel() {
  const cf = cloudflaredPath();
  if (!cf) { log('[tunnel] KHONG tim thay cloudflared.exe'); return; }

  const cfg = tunnelConfigPath();
  if (!cfg) { log('[tunnel] KHONG tim thay cloudflared-config.yml'); return; }

  const cred = readTunnelCredName();
  if (!cred) {
    log('[tunnel] chua co credentials — xem huong dan trong README');
    return;
  }

  const logDir = app.getPath('userData');
  const out = fs.openSync(path.join(logDir, 'tunnel.log'), 'a');
  const err = fs.openSync(path.join(logDir, 'tunnel-error.log'), 'a');

  state.tunnel.proc = spawn(cf,
    ['tunnel', '--no-autoupdate', '--config', cfg, 'run', TUNNEL_NAME],
    { cwd: path.dirname(cf), windowsHide: true, stdio: ['ignore', out, err] });

  state.tunnel.running = true;
  state.tunnel.startedAt = Date.now();

  state.tunnel.proc.on('error', (err) => {
    log(`[tunnel] loi khoi dong: ${err.message}`);
    state.tunnel.running = false;
    state.tunnel.proc = null;
    pushState();
  });
  state.tunnel.proc.on('exit', (code) => {
    state.tunnel.running = false;
    state.tunnel.proc = null;
    pushState();
    if (!app.isQuitting) {
      log(`[tunnel] ket thuc voi code ${code} — thu lai sau 15s`);
      setTimeout(() => { if (!app.isQuitting) startTunnel(); }, 15000);
    }
  });
  log(`[tunnel] khoi dong, pid ${state.tunnel.proc.pid}`);
}

// Đọc tên file credentials (<uuid>.json) trong ~/.cloudflared
function readTunnelCredName() {
  const dir = path.join(app.getPath('home'), '.cloudflared');
  try {
    const f = fs.readdirSync(dir).find(x => /^[0-9a-f-]{36}\.json$/i.test(x));
    return f ? path.join(dir, f) : null;
  } catch { return null; }
}

function stopProc(slot) {
  const p = state[slot].proc;
  if (p) { try { process.kill(p.pid); } catch { /* da chet */ } }
  state[slot].proc = null;
  state[slot].running = false;
  if (slot === 'backend') state.portConflict = null;
}
const stopBackend = () => stopProc('backend');
const stopTunnel  = () => stopProc('tunnel');

function log(msg) {
  console.log(msg);
  // Bản đóng gói không có devtools -> phải ghi ra file mới thấy được
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'console.log'),
      `[${new Date().toISOString()}] ${msg}\n`);
  } catch { /* userData chua san sang */ }
  pushState();
}

// =============================================================================
//  Health check
// =============================================================================
async function probe(url, ms = 6000) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), ms);
    const r = await fetch(url, { signal: ctl.signal });
    clearTimeout(t);
    const body = await r.text();
    return { ok: r.ok, code: r.status, body: body.slice(0, 400) };
  } catch (e) {
    return { ok: false, code: 0, error: e.message };
  }
}

async function pollHealth() {
  state.health.local = await probe(LOCAL_HEALTH);
  state.health.public = await probe(`${PUBLIC_URL}/api/health`, 9000);
  pushState();
}

// =============================================================================
//  Tự chạy khi đăng nhập (KHÔNG cần admin — ghi HKCU\...\Run)
// =============================================================================
// PHẢI đọc thẳng registry, không dùng app.getLoginItemSettings().
// Lý do: đã thử cả bản không args lẫn bản truyền args:['--hidden'] — cả hai đều
// trả openAtLogin=false trong khi HKCU\...\Run VẪN có mục "CRABOR Server" trỏ
// đúng exe kèm --hidden. Electron đọc lại không khớp khi dùng openAsHidden.
// Hậu quả: GUI hiện sai và cảnh báo watchdog "cần bật autostart" hiện oan.
// Registry là nguồn sự thật — Windows chạy app từ đó, không phải từ Electron.
function readAutostart() {
  try {
    const out = require('child_process').execSync(
      'reg query "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v "CRABOR Server"',
      { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    return /crabor\s+server/i.test(out);
  } catch {
    // Không có mục trong registry → chắc chắn chưa bật.
    return false;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  Tự chạy khi đăng nhập Windows (KHÔNG cần admin — ghi HKCU\...\Run)
// ─────────────────────────────────────────────────────────────────────────────
function setAutostart(on) {
  app.setLoginItemSettings({
    openAtLogin: !!on,
    openAsHidden: true,           // mở ẩn, chỉ có tray icon
    args: ['--hidden'],
    name: 'CRABOR Server',
  });
  state.autostart = readAutostart();
  log(`[autostart] ${state.autostart ? 'BAT' : 'TAT'}`);
}

// =============================================================================
//  NETWORK WATCHDOG — xem net-watchdog.js để hiểu vì sao có các chốt an toàn
// =============================================================================
let _netDialog = null;

function startNetWatchdog() {
  state.net = NetWatchdog.start({
    userDataDir: app.getPath('userData'),
    log,
    onChange: () => {
      // Phải lấy snapshot(), không dùng state thô của watchdog — bản thô
      // thiếu intervalSec/countdownTotal nên GUI in ra "undefined".
      state.net = NetWatchdog.snapshot();
      // Chỉ mở cửa sổ khi thật sự cần người dùng can thiệp.
      if (state.net && state.net.countdownSec > 0 && !_netDialog && win && !win.isDestroyed()) {
        showWindow();
      }
      refreshTray();
    },
  });
  state.net = NetWatchdog.snapshot();
  if (state.net?.enabled) {
    // Watchdog chỉ có ý nghĩa nếu sau reboot app tự chạy lại. Không bật
    // autostart thì watchdog reboot xong rồi im — nên bật luôn cho khớp.
    if (!state.autostart) setAutostart(true);
    log(`[watchdog] dang theo doi, nguong ${state.net.thresholdSec}s`);
  }
}

// Đếm ngược có thể huỷ: cửa sổ luôn ở trên cùng, có nút Huỷ.
function refreshNetDialog() {
  const n = state.net;
  if (!n || n.countdownSec <= 0) {
    if (_netDialog) { _netDialog.destroy(); _netDialog = null; }
    return;
  }
  if (!_netDialog) {
    _netDialog = new BrowserWindow({
      width: 440, height: 240, parent: win || undefined, modal: false,
      title: 'CRABOR — Mất mạng', backgroundColor: '#2b0f0f',
      alwaysOnTop: true, resizable: false, minimizable: false, maximizable: false,
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
    });
    _netDialog.setMenu(null);
    _netDialog.on('closed', () => { _netDialog = null; });
    _netDialog.loadFile('net-alert.html');
    _netDialog.webContents.once('did-finish-load', () => {
      _netDialog.webContents.send('state', snapshot());
      updateNetDialog();
    });
  }
  updateNetDialog();
}

function updateNetDialog() {
  if (!_netDialog || _netDialog.isDestroyed() || !state.net) return;
  _netDialog.webContents.send('state', snapshot());
}

// =============================================================================
//  Giao diện
// =============================================================================
function snapshot() {
  const backendExists = fs.existsSync(path.join(projectRoot, 'server.js'));
  return {
    backendRunning: state.backend.running,
    backendPid: state.backend.proc?.pid ?? null,
    tunnelRunning: state.tunnel.running,
    tunnelPid: state.tunnel.proc?.pid ?? null,
    health: state.health,
    net: NetWatchdog.snapshot(),
    autostart: state.autostart,
    starting: state.starting,
    projectRoot,
    backendExists,
    port: PORT,
    publicUrl: PUBLIC_URL,
    hasEnv: fs.existsSync(path.join(projectRoot, '.env')),
    net: NetWatchdog.snapshot(),
    portConflict: state.portConflict,
  };
}
function pushState() {
  if (win && !win.isDestroyed()) win.webContents.send('state', snapshot());
}

function buildTray() {
  const icon = makeIcon();
  tray = new Tray(icon);
  refreshTray();
  tray.setToolTip('CRABOR Server');
  tray.on('click', () => { if (win) showWindow(); });
  tray.on('double-click', () => showWindow());
}

function refreshTray() {
  const ok = state.backend.running && state.tunnel.running && state.health.public?.ok;
  const n = state.net;
  // Mất mạng là vấn đề nghiêm trọng hơn backend/tunnel, nên ưu tiên cảnh báo.
  const netBad = n && n.enabled && !n.healthy;
  const portBad = !!state.portConflict;
  const title = portBad
    ? `CRABOR - CONG ${PORT} BI CHIEM`
    : netBad
    ? `CRABOR - MAT MANG (${n.offlineSec}s)`
    : ok ? 'CRABOR - dang hoat dong'
    : state.starting ? 'CRABOR - dang khoi dong...'
    : 'CRABOR - CO VAN DE';
  const menu = Menu.buildFromTemplate([
    { label: title, enabled: false },
    { type: 'separator' },
    { label: `Backend: ${state.backend.running ? 'chay' : 'dung'} (port ${PORT})`, enabled: false },
    { label: `Tunnel:  ${state.tunnel.running ? 'chay' : 'dung'}`, enabled: false },
    { label: `Website: ${state.health.public?.ok ? 'OK' : 'LOI'}`, enabled: false },
    ...(portBad ? [{ type: 'separator' }, {
      label: `Cong ${PORT}: PID ${state.portConflict.owner?.pid ?? '?'} dang giu cong — Task Manager`,
      enabled: false,
    }] : []),
    ...(n && n.enabled ? [{ type: 'separator' }, {
      label: n.countdownSec > 0
        ? `HUY khoi dong lai may (${n.countdownSec}s)`
        : `Mang: ${n.healthy ? 'OK' : 'mat ' + n.offlineSec + 's'} · nguong ${n.thresholdSec}s`,
      enabled: n.countdownSec > 0,
      click: () => NetWatchdog.cancelCountdown('huỷ từ tray'),
    }] : []),
    { type: 'separator' },
    { label: 'Mo trang quan tri', click: () => shell.openExternal(`${PUBLIC_URL}/admin.html`) },
    { label: 'Mo crabor.asia',     click: () => shell.openExternal(PUBLIC_URL) },
    { type: 'separator' },
    { label: 'Khoi dong lai', click: () => { stopBackend(); stopTunnel(); setTimeout(boot, 1000); } },
    { label: 'Đặt tự chạy khi đăng nhập',
      type: 'checkbox', checked: state.autostart,
      click: (mi) => setAutostart(mi.checked) },
    { label: 'Tự khởi động lại máy khi mất mạng',
      type: 'checkbox', checked: !!(n && n.enabled),
      click: (mi) => NetWatchdog.setEnabled(mi.checked, n?.thresholdSec ?? 30) },
    { type: 'separator' },
    { label: 'Thoát', click: () => { app.isQuitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu);
  tray.setImage(makeIcon(ok, netBad || portBad));
  refreshNetDialog();
  pushState();
}

// Icon: xanh khi ổn, vàng khi mất mạng (khởi động lại máy đang đếm ngược),
// đỏ khi backend/tunnel hỏng.
function makeIcon(ok = true, warn = false) {
  const size = 32;
  const buf = Buffer.alloc(size * size * 4);
  const cx = 15.5, cy = 15.5, r = 13;
  const bg = ok ? (warn ? [200, 150, 40, 255] : [232, 80, 74, 255]) : [200, 40, 40, 255];
  const fg = [255, 255, 255, 255];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy);
      const i = (y * size + x) * 4;
      const c = d <= r ? bg : [0, 0, 0, 0];
      buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2]; buf[i + 3] = c[3];
      // hai chấm mắt
      for (const ex of [10.5, 20.5]) {
        if (Math.hypot(x - ex, y - 13) <= 2.4) {
          buf[i] = fg[0]; buf[i + 1] = fg[1]; buf[i + 2] = fg[2]; buf[i + 3] = 255;
        }
      }
      // vạch miệng cong (nửa vòng dưới)
      const dm = Math.hypot(x - cx, y - 22);
      if (dm >= 5.5 && dm <= 7.2 && y >= 20) {
        buf[i] = fg[0]; buf[i + 1] = fg[1]; buf[i + 2] = fg[2]; buf[i + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBuffer(rawToPng(buf, size, size), { scaleFactor: 1 });
}

// Bọc buffer RGBA thành PNG không cần thư viện (PNG = signature + IHDR + IDAT + IEND)
const zlib = require('zlib');
function rawToPng(rgba, w, h) {
  const crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (b) => {
    let c = 0xFFFFFFFF;
    for (const x of b) c = crcTable[(c ^ x) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  // mỗi dòng: filter byte 0 + dữ liệu RGBA
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0;
    rgba.copy(raw, y * (1 + w * 4) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function createWindow() {
  win = new BrowserWindow({
    width: 620, height: 660,
    title: 'CRABOR Server',
    backgroundColor: '#0f1115',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile('index.html');
  win.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); win.hide(); } });
}

// Khi bật máy lên chạy ẩn: không mở cửa sổ, chỉ có tray icon
const startedHidden = process.argv.includes('--hidden');

function showWindow() {
  if (!win) createWindow();
  win.show();
  win.focus();
}

// =============================================================================
//  Khởi động / dừng
// =============================================================================
function boot() {
  state.starting = true;

  // Không tìm thấy backend (chạy lần đầu ở bản đóng gói) — dừng lại, bắt
  // người dùng chọn thư mục. Không log lỗi rồi im lặng, lúc đó không ai biết
  // tại sao web không lên.
  if (!fs.existsSync(path.join(projectRoot, 'server.js'))) {
    state.starting = false;
    log(`[LOI] Khong tim thay server.js trong: ${projectRoot}`);
    log('[LOI] Bam nut "Đổi thư mục" va chon thu muc chua server.js');
    refreshTray();
    showWindow();      // bắt buộc hiện cửa sổ dù khởi động bằng --hidden
    return;
  }

  if (!fs.existsSync(path.join(projectRoot, '.env'))) {
    log('[LOI] Khong thay file .env — backend se tu refuse khoi dong');
  }
  startBackend();
  // Đợi backend listen + MongoDB kết nối rồi mới bật tunnel (tránh 502 lúc đầu)
  setTimeout(() => { startTunnel(); state.starting = false; refreshTray(); }, 12000);
  setTimeout(() => pollHealth(), 8000);
  setTimeout(() => pollHealth(), 20000);
  refreshTray();
}

function shutdown() {
  app.isQuitting = true;
  if (_netDialog) { _netDialog.destroy(); _netDialog = null; }
  NetWatchdog.stop();
  stopTunnel();
  stopBackend();
  if (pollTimer) clearInterval(pollTimer);
}

// =============================================================================
//  IPC
// =============================================================================
ipcMain.handle('getState', () => snapshot());
ipcMain.handle('restart', async () => {
  stopTunnel(); stopBackend();
  setTimeout(boot, 800);
  return true;
});
ipcMain.handle('openBrowser', async (_e, url) => {
  if (/^https?:\/\/(crabor\.asia|www\.crabor\.asia)/.test(url)) shell.openExternal(url);
  return true;
});
ipcMain.handle('getLogs', async () => {
  const d = app.getPath('userData');
  return {
    backend: logTail(path.join(d, 'backend-error.log')),
    tunnel: logTail(path.join(d, 'tunnel-error.log')),
    dir: d,
  };
});
ipcMain.handle('setAutostart', async (_e, on) => { setAutostart(on); return state.autostart; });
ipcMain.handle('getNet', async () => NetWatchdog.snapshot());
ipcMain.handle('setNetWatchdog', async (_e, on, thresholdSec) => {
  try {
    // Bắt buộc có autostart: reboot xong mà app không tự chạy thì vô nghĩa.
    if (on && !state.autostart) setAutostart(true);
    return { ok: true, net: NetWatchdog.setEnabled(on, thresholdSec) };
  } catch (e) {
    return { ok: false, message: e.message };
  }
});
ipcMain.handle('cancelNetReboot', async () => { NetWatchdog.cancelCountdown('huỷ từ giao diện'); return true; });
ipcMain.handle('rebootNow', async () => {
  const n = NetWatchdog.snapshot();
  const r = await dialog.showMessageBox(win || undefined, {
    type: 'warning', buttons: ['Không', 'Khởi động lại ngay'], defaultId: 0, cancelId: 0,
    title: 'Khởi động lại máy',
    message: 'Khởi động lại máy ngay?',
    detail: 'Mọi chương trình chưa lưu sẽ mất. Backend và Cloudflare Tunnel sẽ tự chạy lại sau khi bạn đăng nhập Windows.'
      + (n ? `\n\nWatchdog: ${n.enabled ? 'đang bật' : 'đang tắt'}, ngưỡng ${n.thresholdSec}s.` : ''),
  });
  if (r.response === 1) {
    app.isQuitting = true;
    require('child_process').exec('shutdown /r /f /t 0');
    return true;
  }
  return false;
});
ipcMain.handle('pickProject', async () => {
  const r = await dialog.showOpenDialog({
    properties: ['openDirectory'],
    title: 'Chọn thư mục CRABOR (thư mục chứa server.js)',
  });
  if (r.canceled || !r.filePaths.length) return null;
  const dir = r.filePaths[0];
  if (!fs.existsSync(path.join(dir, 'server.js'))) {
    await dialog.showMessageBox({ type: 'error', message: 'Thư mục đã chọn không có file server.js' });
    return null;
  }
  saveProjectRoot(dir);
  projectRoot = dir;
  stopBackend(); stopTunnel();
  setTimeout(boot, 800);
  return dir;
});
ipcMain.handle('appInfo', async () => ({
  version: app.getVersion(),
  electron: process.versions.electron,
  node: process.versions.node,
  logDir: app.getPath('userData'),
  cloudflared: cloudflaredPath(),
  tunnelConfig: tunnelConfigPath(),
  credentials: readTunnelCredName(),
}));

// =============================================================================
//  Vòng đời
// =============================================================================
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());

  app.whenReady().then(() => {
    state.autostart = readAutostart();
    buildTray();
    startNetWatchdog();
    // Máy ngủ: dừng đếm. Mở máy lên WiFi chưa kịp lên, đếm tiếp sẽ reboot oan.
    const { powerMonitor } = require('electron');
    powerMonitor.on('suspend', () => { NetWatchdog.pause(); log('[watchdog] may ngu'); });
    powerMonitor.on('lock-screen', () => NetWatchdog.pause());
    powerMonitor.on('resume', () => { NetWatchdog.resume(); log('[watchdog] may mo lai'); });
    powerMonitor.on('unlock-screen', () => NetWatchdog.resume());
    boot();
    pollTimer = setInterval(() => { pollHealth().then(refreshTray); }, TRAY_TICK);
    if (!startedHidden) createWindow();
    else { win = null; }
  });

  app.on('window-all-closed', () => { /* giu app song trong tray */ });
  app.on('before-quit', shutdown);
  app.on('will-quit', shutdown);
  app.on('activate', showWindow);
}