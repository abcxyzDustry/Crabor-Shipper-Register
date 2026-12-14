'use strict';
// =============================================================================
//  TEST — network watchdog (server-console/net-watchdog.js)
//  KHÔNG BAO GIỜ reboot máy thật: mọi lần reboot đều bị thay bằng counter.
// =============================================================================

const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = path.join(os.tmpdir(), 'crabor-wd-test-' + process.pid);
fs.mkdirSync(DIR, { recursive: true });

let pass = 0, fail = 0;
const bad = [];
function check(cond, name, why) {
  if (cond) { pass++; console.log('  [PASS] ' + name); }
  else { fail++; bad.push(name + (why ? ' — ' + why : '')); console.log('  [LOGIC] ' + name); }
}

const wd = require('../server-console/net-watchdog.js');
const I = wd._internal;

(async () => {
  console.log('\n══════ 1. MẶC ĐỊNH PHẢI TẮT ══════');
  {
    const st = wd.start({ userDataDir: DIR, log: () => {} });
    check(st.enabled === false, 'mac dinh TAT', 'khong duoc bat tu dong khi cai app');
    check(st.thresholdSec === 30, 'nguong mac dinh 30s');
    check(st.armed === false, 'chua ARM khi moi mo app');
    wd.stop();
  }

  console.log('\n══════ 2. PROBE MẠNG ══════');
  {
    const ifaces = I.listInterfaces();
    check(Array.isArray(ifaces), 'listInterfaces tra ve danh sach');
    check(ifaces.every(i => i.address !== '127.0.0.1'), 'khong tinh loopback',
          'loopback khong phai card mang that');
    const r = await wd.probe();
    check(typeof r.ok === 'boolean', 'probe tra ok boolean');
    check(Array.isArray(r.ifaces), 'probe kem danh sach NIC');
    // Không assert r.ok === true: máy test có thể đang offline.
    console.log('       (may dang ' + (r.ok ? 'CO mang' : 'KHONG co mang — ' + r.reason) + ')');
  }

  console.log('\n══════ 3. CHẶN VÒNG LẶP KHỞI ĐỘNG ══════');
  {
    let reboots = 0;
    I.setReboot(() => { reboots++; });
    // Bật nhưng máy KHÔNG có mạng: probe lỗi mọi lần → phải không bao giờ reboot
    // vì chưa từng có mạng (chưa ARM).
    const st = wd.start({ userDataDir: DIR, log: () => {} });
    wd.setEnabled(true, 10);
    // Giả lập: ép onlineOnce = false, rồi đẩy hết ngưỡng
    const snap = wd.snapshot();
    check(snap.onlineOnce === false, 'chua co lan nao thay co mang');
    check(snap.armed === false, 'chua ARM → khong duoc reboot');
    // Không có mạng thật trong CI: chạy vài vòng, phải vẫn 0 reboot.
    await new Promise(r => setTimeout(r, 500));
    check(reboots === 0, 'khong reboot khi chua ARM', 'thay ' + reboots + ' lan');
    wd.stop();
    I.setReboot(null);
  }

  console.log('\n══════ 4. ARM CHỈ KHI ĐÃ CÓ MẠNG ══════');
  {
    // Thư mục RIÊNG: block trên đã bật watchdog rồi nên cấu hình đã bị ghi.
    const fresh = path.join(DIR, 'fresh');
    fs.mkdirSync(fresh, { recursive: true });
    wd.start({ userDataDir: fresh, log: () => {} });
    const s = wd.snapshot();
    check(s.enabled === false, 'thu muc moi → TAT mac dinh');
    check(s.armed === false, 'mo app xong chua ARM (can mot lan co mang truoc)');
    check(!fs.existsSync(path.join(fresh, 'net-watchdog.json')),
          'start() khong tu ghi file khi nguoi dung chua bat');
    wd.stop();
  }

  console.log('\n══════ 5. NGƯỠNG & ĐẾM NGƯỢC ══════');
  {
    wd.start({ userDataDir: DIR, log: () => {} });
    wd.setEnabled(true, 45);
    check(wd.snapshot().thresholdSec === 45, 'nguong 45s duoc luu');
    wd.setEnabled(true, 3);
    check(wd.snapshot().thresholdSec === 45, 'nguong <10s bi tu choi (giu 45)');
    wd.setEnabled(true, 99999);
    check(wd.snapshot().thresholdSec === 45, 'nguong >600s bi tu choi (giu 45)');
    check(I.COUNTDOWN_SEC === 20, 'dem nguoc 20s truoc khi reboot');
    const need = Math.ceil(30 / (I.PROBE_INTERVAL_MS / 1000));
    check(need === 4, 'nguong 30s = 4 lan probe fail lien tiep', 'tinh ra ' + need);
    wd.setEnabled(false);
    check(wd.snapshot().enabled === false, 'tat duoc');
    wd.stop();
  }

  console.log('\n══════ 6. HỦY ĐẾM NGƯỢC ══════');
  {
    let reboots = 0;
    I.setReboot(() => { reboots++; });
    wd.start({ userDataDir: DIR, log: () => {} });
    wd.setEnabled(true, 30);
    // Ép ARM rồi ép đếm ngược rồi hủy — phải không reboot
    const s = wd.snapshot();
    check(s.countdownSec === 0, 'chua co dem nguoc mac dinh');
    wd._internal.forceCountdown();
    // forceCountdown cần armed; nếu máy không có mạng thì armed=false nên
    // gọi trực tiếp cancelCountdown vẫn phải an toàn.
    wd.cancelCountdown('test');
    check(wd.snapshot().countdownSec === 0, 'huy dem nguoc xoa bien dem');
    check(reboots === 0, 'khong reboot sau khi huy');
    wd.stop();
    I.setReboot(null);
  }

  console.log('\n══════ 7. TẠM DỪNG KHI MÁY NGỦ ══════');
  {
    let reboots = 0;
    I.setReboot(() => { reboots++; });
    wd.start({ userDataDir: DIR, log: () => {} });
    wd.setEnabled(true, 10);
    wd.pause();
    check(wd.snapshot().failures === 0, 'pause xoa bo dem loi');
    wd.resume();
    check(wd.snapshot().failures === 0, 'resume khong dem lai tu dau');
    check(reboots === 0, 'pause/resume khong reboot');
    wd.stop();
    I.setReboot(null);
  }

  console.log('\n══════ 8. LƯU CẤU HÌNH ══════');
  {
    wd.start({ userDataDir: DIR, log: () => {} });
    wd.setEnabled(true, 90);
    wd.stop();
    const raw = JSON.parse(fs.readFileSync(path.join(DIR, 'net-watchdog.json'), 'utf8'));
    check(raw.enabled === true, 'ghi enabled=true xuong dia');
    check(raw.thresholdSec === 90, 'ghi nguong xuong dia');
    // Mở lại → phải nhớ trạng thái
    const st2 = wd.start({ userDataDir: DIR, log: () => {} });
    check(st2.enabled === true, 'mo lai app van con BAT');
    check(st2.thresholdSec === 90, 'mo lai van giu nguong 90s');
    wd.setEnabled(false);
    wd.stop();
  }

  console.log('\n══════ 9. DỌN DẸP ══════');
  try { fs.rmSync(DIR, { recursive: true, force: true }); } catch { /* ignore */ }

  console.log('\n══════════════════════════════════════════');
  console.log(`  PASS: ${pass}    FAIL: ${fail}`);
  if (fail) {
    console.log('\n  CAN XEM:');
    bad.forEach(b => console.log('   - ' + b));
  }
  console.log('══════════════════════════════════════════\n');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('LOI: ' + e.message); process.exit(1); });
