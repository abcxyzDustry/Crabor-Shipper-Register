// ═══════════════════════════════════════════════════════════════════
// Bộ điều phối thay cho handler inline — phục vụ việc bỏ 'unsafe-inline'
// khỏi CSP của server.
//
// VÌ SAO:
//   <button onclick="openHelp()"> bị CSP chặn khi bỏ 'unsafe-inline', vì đó là
//   mã chạy ngay trong thuộc tính HTML. Đổi tên thành data-onclick="openHelp()"
//   cũng vô dụng — trình duyệt vẫn chạy mã đó, CSP vẫn chặn.
//   Cách đúng: HTML chỉ khai báo DỮ LIỆU (data-act), còn hành vi nằm ở đây,
//   trong file .js ngoài mà CSP cho phép.
//
// VÌ SAO KHÔNG DÙNG eval:
//   Nếu ta viết `new Function(el.dataset.onclick)()` thì coi như giữ nguyên
//   inline script, chỉ đổi chỗ. Nó vẫn là lỗ hổng XSS, và CSP sẽ chặn
//   new Function trừ khi mở 'unsafe-eval' — tức là tệ hơn ban đầu.
//   Ở đây mỗi hành động là một mục được viết tay trong ACTS: không có đường
//   nào biến chuỗi từ DOM thành mã chạy được.
// ═══════════════════════════════════════════════════════════════════
(function () {
  'use strict';

  // Từ chuỗi sang giá trị đơn giản. Chỉ nhận chuỗi rời rạc, KHÔNG phân tích
  // biểu thức — không có new Function, không có eval.
  function attr(el, name) {
    const v = el.getAttribute(name);
    return v === null ? '' : v;
  }

  function byId(id) {
    if (!id) return null;
    return document.getElementById(id);
  }

  function anyOn() { return document.querySelector('.mbox.on'); }

  var ACTS = {
    // Mở một hộp thoại .mbox
    box: function (el) {
      var b = byId(attr(el, 'data-box'));
      if (!b) return;
      var cur = anyOn();
      if (cur && cur !== b) cur.classList.remove('on');
      b.classList.add('on');
    },

    // Đóng hộp thoại
    closeBox: function (el) {
      var b = byId(attr(el, 'data-box'));
      if (b) b.classList.remove('on');
    },

    // Cuộn tới phần trang
    scroll: function (el) {
      var t = byId(attr(el, 'data-target'));
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    },

    // Đi tới trang khác
    nav: function (el) {
      var href = attr(el, 'data-target');
      if (href) window.location.href = href;
    },

    // Mở app/tab ngoài
    open: function (el) {
      var url = attr(el, 'data-target');
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
    },

    // Gửi form hỗ trợ (landing.js đã có sẵn submitHelpTicket)
    helpSubmit: function (el, ev) {
      if (typeof window.submitHelpTicket === 'function') window.submitHelpTicket();
    },

    // Bật/tắt một lớp trên chính phần tử — thay cho this.classList.toggle(...)
    toggle: function (el) {
      var cls = attr(el, 'data-class');
      if (cls) el.classList.toggle(cls);
    },

    // Đóng overlay
    hide: function (el) {
      var t = byId(attr(el, 'data-target'));
      if (t) t.classList.remove('show', 'on');
    },

    // Kích hoạt file input ẩn — thay cho document.getElementById(x).click()
    pickFile: function (el) {
      var t = byId(attr(el, 'data-target'));
      if (t) t.click();
    },

    // Gọi hàm theo TÊN, tham số dạng JSON.
    //
    // Đây là cách xử lý các handler dạng `fn('a','b')` mà không cần viết tay
    // từng hàm trong ACTS. An toàn vì:
    //   - chỉ tra cứu tên trong window.__cspRegistry hoặc window, KHÔNG eval
    //   - tham số phải là JSON hợp lệ, không phân tích biểu thức
    //   - chuỗi "@this" được thay bằng chính phần tử, cho prevFile(this, ...)
    // Nếu hàm không tồn tại thì im lặng (không ném lỗi) — nút sẽ không làm
    // gì, đúng như khi handler viết sai tên.
    call: function (el) {
      var name = attr(el, 'data-fn');
      if (!name) return;

      var f = (window.__cspRegistry && window.__cspRegistry[name]) || window[name];
      if (typeof f !== 'function') {
        // KHÔNG im lặng. Nút bấm không làm gì mà không có dấu vết là lỗi
        // khó nhất để phát hiện sau khi refactor hàng loạt.
        console.warn('[csp-handlers] khong tim thay ham: ' + name);
        return;
      }

      var args;
      try { args = JSON.parse(attr(el, 'data-args') || '[]'); }
      catch (_) { return; }
      if (!Array.isArray(args)) return;

      var self = this;
      args = args.map(function (a) { return a === '@this' ? el : a; });
      f.apply(el, args);
    },

    // Gọi hàm khi nhấn Enter trên ô nhập — thay cho onkeydown="if(event.key==='Enter')f()"
    callOnEnter: function (el, ev) {
      if (ev.key !== 'Enter') return;
      if (ev.shiftKey) return;          // Enter+Shift xuống dòng trong textarea
      ACTS.call.call(this, el, ev);
    },

    // Gọi hàm khi bấm ra ngoài — thay cho onblur
    callOnBlur: function (el, ev) {
      ACTS.call.call(this, el, ev);
    },

    // Gọi hàm khi giá trị đổi — thay cho onchange="fn(this,'x')"
    callOnChange: function (el, ev) {
      ACTS.call.call(this, el, ev);
    },

    // Gọi hàm khi gõ — thay cho oninput="fn(this)"
    callOnInput: function (el, ev) {
      ACTS.call.call(this, el, ev);
    },

    // Gọi hàm khi cuộn — thay cho onscroll="fn(this)"
    callOnScroll: function (el, ev) {
      ACTS.call.call(this, el, ev);
    },

    // ── Các mẫu viết tay trong register.html ──────────────────────
    // Những mẫu dưới đây KHÔNG phải lời gọi hàm đơn giản nên không quy được
    // về `call`. Chúng được viết thành hành động cụ thể — vẫn không có eval.

    // Gọi hàm KHI gõ, chỉ lấy chữ số: this.value = this.value.replace(/\D/g,'')
    digitsOnly: function (el, ev) {
      el.value = el.value.replace(/\D/g, '');
    },

    // Bỏ khoảng trắng: this.value = this.value.replace(/\s/g,'')
    noSpace: function (el, ev) {
      el.value = el.value.replace(/\s/g, '');
    },

    // Đổi viền khi vào / rời ô nhập:
    //   this.style.borderColor = '#E8504A'  /  '#e0e0e0'
    borderFocus: function (el) { el.style.borderColor = attr(el, 'data-color') || '#E8504A'; },
    borderBlur:  function (el) { el.style.borderColor = attr(el, 'data-color') || '#e0e0e0'; },

    // window.location.reload()
    reload: function () { window.location.reload(); },

    // Cuộn tới giữa màn hình (landing pages cuộn lên đầu):
    //   document.getElementById(x).scrollIntoView({behavior:'smooth',block:'center'})
    scrollCenter: function (el) {
      var t = byId(attr(el, 'data-target'));
      if (t) t.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },

    // Gọi hàm khi nhấn Enter (chặn luôn hành vi mặc định):
    //   onkeydown="if(event.key==='Enter'){event.preventDefault();fn();}"
    callEnterBlock: function (el, ev) {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      ACTS.call.call(this, el, ev);
    },

    // Gọi hàm khi nhấn Enter KHÔNG chặn (form tự xử lý):
    //   onkeydown="if(event.key==='Enter') fn()"
    callEnter: function (el, ev) {
      if (ev.key !== 'Enter') return;
      ACTS.call.call(this, el, ev);
    },

    // Gọi hàm khi nhấn Enter HOẶC phím cách (nút được focus):
    //   onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();fn();}"
    callEnterOrSpaceBlock: function (el, ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      ACTS.call.call(this, el, ev);
    },

    // Đặt nội dung chữ cho một phần tử khác, lấy từ giá trị ô nhập hiện tại:
    //   document.getElementById(x).textContent = this.value + ' ca/tuần'
    // Dùng cho thanh trượt: kéo thanh trượt thì cập nhật nhãn giá trị.
    setText: function (el) {
      var t = byId(attr(el, 'data-target'));
      if (!t) return;
      t.textContent = el.value + attr(el, 'data-suffix');
    },

    // Cuộn tới giữa rồi đưa con trỏ vào ô nhập sau một khoảng chờ:
    //   document.getElementById(x).scrollIntoView({behavior:'smooth',block:'center'});
    //   setTimeout(()=>document.getElementById(x).focus(), 400)
    // Chờ 400ms là để trình duyệt kịp render sau khi cuộn; focus ngay lập tức
    // sẽ làm trình duyệt cuộn lại về đầu trang.
    scrollCenterFocus: function (el) {
      var t = byId(attr(el, 'data-target'));
      if (!t) return;
      t.scrollIntoView({ behavior: 'smooth', block: 'center' });
      var delay = parseInt(attr(el, 'data-delay') || '400', 10);
      if (isNaN(delay) || delay < 0) delay = 400;
      setTimeout(function () { t.focus(); }, delay);
    }
  };

  // Bắt sự kiện ở cấp document nên không phải gắn listener cho từng phần tử.
  // Nhờ vậy thêm/bớt phần tử sau này cũng tự hoạt động, không cần gắn lại.
  function dispatch(ev, preventDefault) {
    var el = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el) return;
    var fn = ACTS[el.getAttribute('data-act')];
    if (!fn) return;              // hành động lạ -> im lặng, không ném lỗi
    if (preventDefault) ev.preventDefault();
    try { fn.call(el, el, ev); }
    catch (err) { console.error('[csp-handlers]', err); }
  }

  document.addEventListener('click', function (e) { dispatch(e, false); });
  document.addEventListener('submit', function (e) { dispatch(e, true); });
  document.addEventListener('keydown', function (e) { dispatch(e, false); });
  document.addEventListener('focus', function (e) { dispatch(e, false); });
  document.addEventListener('blur', function (e) { dispatch(e, false); });
  document.addEventListener('change', function (e) { dispatch(e, false); });
  document.addEventListener('input', function (e) { dispatch(e, false); });

  // onscroll gắn thẳng (scroll không nổi bọt), nhưng vẫn dùng cùng cơ chế.
  window.addEventListener('scroll', function (e) {
    var t = e.target;
    if (!t || !t.getAttribute) return;
    var act = t.getAttribute('data-act');
    if (!act) return;
    var fn = ACTS[act];
    if (!fn) return;
    try { fn.call(t, t, e); }
    catch (err) { console.error('[csp-handlers]', err); }
  }, true);
})();