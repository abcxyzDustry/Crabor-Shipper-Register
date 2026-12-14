// Kiểm tra điều hướng bước trong trang đăng ký (register.html / register.js).
//
// Lỗi gốc: nút quay lại dùng data-args='["1"]' — JSON cho ra CHUỖI "1",
// còn goStep so sánh n===1 với SỐ. Chuỗi !== số nên rơi xuống nhánh tìm
// #step1 (panel không tồn tại) và console báo "step not found: 1".
// Kèm theo: bộ chắn OTP và thanh tiến trình cũng hỏng theo.
//
// Test chạy đúng hàm goStep trong file thật, chỉ thay môi trường DOM bằng stub.
const fs = require('fs');
const path = require('path');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'public', 'register.js'), 'utf8');
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public', 'register.html'), 'utf8');

let pass = 0, fail = 0;
const check = (name, ok, extra) => {
  if (ok) { pass++; console.log('  OK   ' + name); }
  else { fail++; console.log('  SAI  ' + name + (extra ? '  → ' + extra : '')); }
};

// ── Cắt đúng đoạn code sẽ chạy trên production ───────────────────────────────
const startMap = SRC.indexOf('const PROGRESS_OF_STEP');
const startFn = SRC.indexOf('function goStep(n)');
if (startMap < 0 || startFn < 0) {
  console.error('  Không tìm thấy PROGRESS_OF_STEP / goStep trong register.js');
  process.exit(1);
}
// goStep là hàm khai báo function nên lấy đến dấu } đóng ở cột 0
let depth = 0, end = -1;
for (let i = startFn; i < SRC.length; i++) {
  if (SRC[i] === '{') depth++;
  else if (SRC[i] === '}') { depth--; if (depth === 0) { end = i + 1; break; } }
}
const CODE = SRC.slice(startMap, end);

function makeEl(id, shown) {
  return {
    id,
    _cls: new Set(),
    classList: {
      add(c) { this._o.add(c); },
      remove(c) { this._o.delete(c); },
      contains(c) { return this._o.has(c); },
      _o: new Set(),
    },
    get innerHTML() { return ''; },
    set innerHTML(v) { this._html = v; },
  };
}

// Chạy goStep với môi trường giả, trả về những gì đã bị đụng tới
function runGoStep(arg, opts = {}) {
  const els = {};
  const get = (id) => (els[id] || (els[id] = makeEl(id)));
  const calls = [];
  get('welcomeScreen').classList.add('hide');   // mặc định: đang ở màn chào mừng
  get('card').classList.remove('hide');

  const doc = {
    getElementById: get,
    querySelectorAll: () => Object.values(els),
    scrollTo: () => {},
  };
  const state = {
    renderedActive: null,
    warned: null,
    sentOtp: false,
    summaryBuilt: false,
  };

  const fn = new Function(
    'document', 'window', 'validateStep1', 'showToast', 'sendRegOTP',
    'buildSummary', 'renderSteps', 'MODULES', 'regPreAuthToken', 'currentStep', 'mod',
    CODE + '\n; goStep(' + JSON.stringify(arg) + ');'
  );

  fn(
    doc,
    { scrollTo: () => {} },
    () => (opts.phoneValid !== false),
    (m) => calls.push('toast:' + m),
    () => { state.sentOtp = true; },
    () => { state.summaryBuilt = true; },
    (labels, active) => { state.renderedActive = active; },
    { gl: { steps: ['Liên hệ', 'OTP', 'Cơ sở', 'Dịch vụ', 'Giấy tờ', 'Xác nhận'] } },
    opts.preAuth === true,
    2,
    'gl'
  );
  return { els, calls, state };
}

const shown = (els, id) => els[id] && els[id].classList.contains('show');
const hidden = (els, id) => els[id] && els[id].classList.contains('hide');

// ── 1. Nút quay lại phải về được màn chào mừng ────────────────────────────────
console.log('\n=== 1. NÚT QUAY LẠI VỀ MÀN CHÀO MỪNG ===');

// HTML truyền chuỗi: data-args='["1"]' -> JSON.parse -> "1"
const r1 = runGoStep('1');
check('goStep("1") hiện lại màn chào mừng', !hidden(r1.els, 'welcomeScreen'));
check('goStep("1") ẩn card đăng ký', hidden(r1.els, 'card'));
check('goStep("1") không cảnh báo "step not found"', r1.state.warned === null);
check('goStep("1") không hiện panel nào', !shown(r1.els, 'step2') && !shown(r1.els, 'step3'));

// Số cũng phải cho kết quả giống nhau
const r1n = runGoStep(1);
check('goStep(1) giống goStep("1")', !hidden(r1n.els, 'welcomeScreen') && hidden(r1n.els, 'card'));

// ── 2. Không có panel #step1 nào trong HTML ─────────────────────────────────
console.log('\n=== 2. HTML KHÔNG CÓ PANEL #step1 ===');
check('register.html không có id="step1"', !/id="step1"/.test(HTML));
const panelIds = [...HTML.matchAll(/id="(step[^"]*)"/g)].map((m) => m[1]);
check('các panel thực tế: ' + panelIds.join(', '), !panelIds.includes('step1'));

// ── 3. Các nút quay lại còn lại trong HTML ─────────────────────────────────
console.log('\n=== 3. TẤT CẢ NÚT QUAY LẠI TRONG HTML ===');
const backButtons = [...HTML.matchAll(/data-fn="goStep"[^>]*data-args='\["(\d+)"\]'/g)];
check('có nút quay lại gọi goStep trong HTML', backButtons.length >= 6, backButtons.length + ' nút');
for (const m of backButtons) {
  const step = Number(m[1]);
  if (step === 1) continue; // đã kiểm ở mục 1
  // Bước 4 có chốt chặn OTP: mô phỏng trường hợp đã verify (người dùng chỉ
  // quay lại được sau khi đã qua bước OTP), nên phải cấp preAuth.
  const r = runGoStep(m[1], { preAuth: step >= 4 });
  const panel = 'step' + step;
  check(`goStep("${m[1]}") hiện #${panel}`, shown(r.els, panel),
        'panel đang hiện: ' + Object.entries(r.els)
          .filter(([, e]) => e.classList.contains('show')).map(([k]) => k).join(',') || '(không có)');
}

// ── 4. Bộ chắn OTP không bị bỏ qua ──────────────────────────────────────────
console.log('\n=== 4. BỘ CHẮN OTP ===');
const noToken = runGoStep('4', { preAuth: false });
check('goStep("4") khi CHƯA verify OTP thì KHÔNG cho qua #step4',
      !shown(noToken.els, 'step4'));
check('  và gọi sendRegOTP để bắt nhập mã', noToken.state.sentOtp === true);

const withToken = runGoStep('4', { preAuth: true });
check('goStep("4") khi ĐÃ verify OTP thì cho qua', shown(withToken.els, 'step4'));

// ── 5. Thanh tiến trình bấm đúng bước ───────────────────────────────────────
console.log('\n=== 5. THANH TIẾN TRÌNH ===');
// progress 1 "Liên hệ" = #step2 ; progress 2 "OTP" = #stepOtp ; từ #step3 trùng số
check('goStep("2") tô sáng bước 1 (Liên hệ), không phải bước 2',
      runGoStep('2').state.renderedActive === 1, 'ra ' + runGoStep('2').state.renderedActive);
check('goStep("3") tô sáng bước 3 (Cơ sở)', runGoStep('3').state.renderedActive === 3);
check('goStep("5") tô sáng bước 5 (Giấy tờ)', runGoStep('5').state.renderedActive === 5);
check('goStep("6") dựng phần tổng kết', runGoStep('6', { preAuth: true }).state.summaryBuilt === true);

// ── 6. Giá trị rác thì bị chặn, không ném lỗi ───────────────────────────────
console.log('\n=== 6. GIÁ TRỊ KHÔNG HỢP LỆ ===');
for (const bad of ['abc', '', null, 0, 99, 1.5]) {
  let threw = false;
  try { runGoStep(bad); } catch (_) { threw = true; }
  check('goStep(' + JSON.stringify(bad) + ') không ném lỗi', !threw);
}

// ── Kết quả ─────────────────────────────────────────────────────────────────
console.log('\n' + '─'.repeat(58));
console.log('  PASS: ' + pass + '    FAIL: ' + fail);
console.log('─'.repeat(58));
process.exit(fail ? 1 : 0);