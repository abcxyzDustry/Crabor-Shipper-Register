/* ==========================================================================
   CRABOR — SCRIPT DÙNG CHUNG cho 4 landing page
   index.html · user.html · shipper.html · partner.html
   Không phụ thuộc thư viện ngoài.
   ========================================================================== */
(function () {
  'use strict';

  /* ── ĐIỀU HƯỚNG: đổ trạng thái khi cuộn + menu di động ─────────────── */
  var nav  = document.getElementById('nav');
  var dock = document.getElementById('dock');
  var burger = document.getElementById('burger');
  var mnav = document.getElementById('mnav');

  function onScroll() {
    var y = window.scrollY || 0;
    if (nav) nav.classList.toggle('scrolled', y > 12);
    // Thanh dính đáy chỉ hiện sau khi qua hero, ẩn ở cuối trang
    if (dock) {
      var atBottom = (window.innerHeight + y) >= (document.body.scrollHeight - 80);
      dock.classList.toggle('on', y > 620 && !atBottom);
    }
  }

  if (burger && mnav) {
    burger.addEventListener('click', function () {
      var open = mnav.classList.toggle('on');
      burger.classList.toggle('on', open);
      document.body.style.overflow = open ? 'hidden' : '';
    });
    mnav.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') {
        mnav.classList.remove('on');
        burger.classList.remove('on');
        document.body.style.overflow = '';
      }
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  /* Cuộn mượt cho mọi liên kết dạng #neo */
  document.addEventListener('click', function (e) {
    var a = e.target.closest ? e.target.closest('a[href^="#"]') : null;
    if (!a) return;
    var id = a.getAttribute('href');
    if (!id || id === '#') return;
    var t = document.querySelector(id);
    if (!t) return;
    e.preventDefault();
    t.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  /* ── LỘI THEO KHI CUỘN ─────────────────────────────────────────────── */
  var revealables = document.querySelectorAll('.rv');
  if ('IntersectionObserver' in window && revealables.length) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: .08 });
    revealables.forEach(function (el) { io.observe(el); });
  } else {
    revealables.forEach(function (el) { el.classList.add('in'); });
  }

  /* ── BỘ ĐẾM SỐ LIỆU ──────────────────────────────────────────────── */
  document.querySelectorAll('[data-count]').forEach(function (el) {
    var target = parseFloat(el.getAttribute('data-count'));
    if (!isFinite(target)) return;
    var dur = 900, t0 = null;
    function step(t) {
      if (t0 === null) t0 = t;
      var k = Math.min(1, (t - t0) / dur);
      var eased = 1 - Math.pow(1 - k, 3);
      var val = target * eased;
      el.textContent = (target % 1 === 0 ? Math.round(val) : val.toFixed(1)) + (el.getAttribute('data-suffix') || '');
      if (k < 1) requestAnimationFrame(step);
    }
    if ('IntersectionObserver' in window) {
      var o = new IntersectionObserver(function (en) {
        if (en[0].isIntersecting) { requestAnimationFrame(step); o.disconnect(); }
      }, { threshold: .4 });
      o.observe(el);
    } else {
      el.textContent = target + (el.getAttribute('data-suffix') || '');
    }
  });

  /* ── TIN TỨC: nạp từ API, lặp liền mạch ──────────────────────────── */
  (function news() {
    var track = document.getElementById('newsTrack');
    if (!track) return;
    var appRole = track.getAttribute('data-app') || 'customer';

    function esc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
    function card(p) {
      var img = p.image || p.imageUrl || p.banner || '';
      var d = p.createdAt ? new Date(p.createdAt) : null;
      var date = d && !isNaN(d) ? d.toLocaleDateString('vi-VN') : '';
      return '<article class="news-item">' +
        (img ? '<img class="lum" style="width:100%;aspect-ratio:16/9;object-fit:cover" src="' + esc(img) + '" alt="" loading="lazy">' : '') +
        '<span class="mono-sm">' + esc(p.tag || p.category || 'TIN TỨC') + (date ? ' · ' + esc(date) : '') + '</span>' +
        '<h4>' + esc(p.title || p.text || '') + '</h4>' +
        '<p>' + esc((p.excerpt || p.content || '').slice(0, 130)) + '</p>' +
      '</article>';
    }

    fetch('/api/social/posts?app=' + encodeURIComponent(appRole), { credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : { posts: [] }; })
      .then(function (d) {
        var list = d.posts || d.data || [];
        if (!Array.isArray(list) || !list.length) {
          track.innerHTML = '<div class="news-empty">/api/social/posts — chưa có bài đăng nào cho nhóm “' +
            esc(appRole) + '”.</div>';
          return;
        }
        var html = list.map(card).join('');
        track.innerHTML = html + html;   // nhân đôi để cuộn liền mạch
      })
      .catch(function () {
        track.innerHTML = '<div class="news-empty">Không tải được tin tức. Vui lòng tải lại trang.</div>';
      });
  })();

  /* ── BIỂU MẪU ĐĂNG KÝ → /api/support ────────────────────────────────
     Trước đây hỏi SĐT. Nay hỏi EMAIL: đây là kênh duy nhất hệ thống gửi
     mail tự động, nên người dùng nhập SĐT sẽ không nhận được link hoàn
     tất đăng ký. Backend vẫn nhận `phone` cho box "Trợ giúp". */
  document.querySelectorAll('form[data-lead]').forEach(function (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var role  = form.getAttribute('data-lead');       // customer | shipper | partner
      var btn   = form.querySelector('button[type="submit"]');
      var box   = form.querySelector('.form-msg');
      var data  = new FormData(form);
      var name  = (data.get('name') || '').trim();
      var email = (data.get('email') || '').trim();
      var note  = (data.get('note') || '').trim();

      function say(txt, kind) {
        if (!box) return;
        box.textContent = txt;
        box.className = 'form-msg on ' + kind;
      }

      if (name.length < 2)  return say('Vui lòng nhập họ và tên.', 'err');
      if (!email)           return say('Vui lòng nhập email của bạn.', 'err');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email))
        return say('Email không hợp lệ. Ví dụ: ten@email.com', 'err');

      var roleVN = { customer: 'Khách hàng', shipper: 'Shipper', partner: 'Đối tác' }[role] || 'Khách hàng';
      var message = 'Đăng ký ' + roleVN + ' qua landing page.\n' +
                    'Họ tên: ' + name + '\nEmail: ' + email +
                    (note ? '\nGhi chú: ' + note : '');

      if (btn) btn.disabled = true;
      say('Đang gửi yêu cầu…', 'ok');

      fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          type: 'other',
          role: role,
          name: name,
          email: email,
          orderId: '',
          message: message
        })
      })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (r) {
        if (btn) btn.disabled = false;
        if (!r.ok || !r.d.success) {
          return say(r.d.message || 'Gửi thất bại. Vui lòng thử lại.', 'err');
        }
        say(r.d.message || 'Đã gửi! Vui lòng kiểm tra hộp thư.', 'ok');
        form.reset();
      })
      .catch(function () {
        if (btn) btn.disabled = false;
        say('Không kết nối được máy chủ. Vui lòng thử lại.', 'err');
      });
    });
  });

/* ── ĐIỀU KHOẢN PHÁP LÝ ──────────────────────────────────────────────────
     Dữ liệu lấy từ DOCX "CRABOR_Bo_Chinh_Sach_Phap_Ly_v21.docx"
     qua public/legal-policy.js; phần dựng HTML nằm ở public/legal-render.js
     và được dùng chung với trang đăng ký. Đừng gõ lại nội dung ở đây.

     Trước đây cả 5 trang dùng chung một bộ điều khoản phẳng 13 mục, không khớp
     bản cũ và không có phần riêng cho từng vai trò. Nay mỗi trang chỉ hiện phần
     đúng với vai trò của nó, lấy từ <body data-legal-role="...">, thiếu thì lấy
     data-app của #newsTrack:

       customer — Khách hàng            shipper — Đối tác giao hàng
       partner  — Nhà hàng / quán ăn    finance — Thanh toán, hoàn tiền, bảo mật

     PHẦN I (giới thiệu), X (vai trò pháp lý) và XIII (điều khoản chung) luôn
     có mặt ở mọi trang. Bản đầy đủ cho mọi vai trò nằm trong legal-policy.js.  */
  var R = window.CRABOR_RENDER || null;

  var legalRole = (document.body && document.body.getAttribute('data-legal-role')) ||
    (function () {
      var t = document.getElementById('newsTrack');
      return t && t.getAttribute('data-app');
    })() || 'customer';

  /* Chỉ các PHẦN đúng với vai trò của trang này */
  function buildTos() {
    if (!R || !R.ready()) return '<div class="mbox-body">' + (R ? R.missing('điều khoản') : '') + '</div>';
    return '<div class="mbox-body">' + R.headHtml(legalRole) + R.build(legalRole) + '</div>';
  }

  /* Chính sách bảo mật = toàn bộ PHẦN VI, không rút gọn */
  function buildPrivacy() {
    if (!R || !R.ready()) return '<div class="mbox-body">' + (R ? R.missing('chính sách bảo mật') : '') + '</div>';
    return '<div class="mbox-body">' + R.headHtml(legalRole) + R.privacy() + '</div>';
  }

  /* FAQ — nội dung câu hỏi thường gặp (không thuộc bộ luật pháp, không đọc từ DOCX) */
  var FAQ = [
    ['Ứng dụng có phí đăng ký không?', 'Không. Tải ứng dụng và đăng ký hoàn toàn miễn phí.'],
    ['Thời gian giao đồ ăn mất bao lâu?', 'Phần lớn đơn trong nội thành Hà Nội được giao trong khoảng 30 phút.'],
    ['Tôi có được hoàn tiền khi đối tác huỷ đơn không?', 'Có. Tiền được hoàn về đúng phương thức thanh toán ban đầu (Ví MoMo), không cộng vào số dư trong ứng dụng; xử lý trong 5–10 ngày làm việc.'],
    ['Thanh toán đơn hàng có những cách nào?', 'Tiền mặt (COD) hoặc thanh toán trực tuyến qua Ví MoMo của M_Service. Ứng dụng không cho nạp tiền trước và không lưu số dư tiền của Người dùng.'],
    ['Shipper nhận tiền khi nào?', 'Đối soát hằng tuần, chi trả trong 03 ngày làm việc sau khi chốt bảng kê; rút ngoài kỳ về Ví MoMo cũng xử lý trong 03 ngày làm việc.'],
    ['Đối tác đăng ký có mất phí không?', 'Đối tác nhà hàng đăng ký miễn phí, hoa hồng 20% trên đơn thành công; riêng Shipper nộp phí hồ sơ một lần 200.000đ. Gói ưu tiên hiển thị là tùy chọn.'],
    ['Tôi khiếu nại về một đơn hàng thì làm sao?', 'Mở Trung tâm Trợ giúp trong ứng dụng, chọn chủ đề phù hợp và gửi yêu cầu. Chúng tôi phản hồi trong 30 phút.'],
    ['Có thể dùng CRABOR ở ngoài Hà Nội không?', 'Hiện CRABOR tập trung vận hành tại Hà Nội. Kế hoạch mở rộng sẽ được công bố trên ứng dụng.']
  ];

  function buildFaq() {
    return '<div class="mbox-body">' + FAQ.map(function (s) {
      return '<div class="faq-item"><b>' + s[0] + '</b><p>' + s[1] + '</p></div>';
    }).join('') + '</div>';
  }

  function mountModal(id, title, html) {
    var box = document.getElementById(id);
    if (!box) return;
    var head = box.querySelector('.mbox-head');
    if (head && !head.querySelector('h3')) {
      head.insertAdjacentHTML('afterbegin', '<h3>' + title + '</h3>');
    }
    var body = box.querySelector('.mbox-body-slot');
    if (body && !body.innerHTML.trim()) body.innerHTML = html;
  }

  /* Tiêu đề hộp điều khoản lấy theo vai trò: "Điều khoản dành cho Shipper"… */
  mountModal('mboxTos', (R && R.role(legalRole) || {}).label || 'Điều khoản pháp lý', buildTos());
  mountModal('mboxPrivacy', 'Chính sách bảo mật', buildPrivacy());
  mountModal('mboxFaq', 'Câu hỏi thường gặp', buildFaq());

  window.openTos      = function () { document.getElementById('mboxTos').classList.add('on'); };
  window.openPrivacy  = function () { document.getElementById('mboxPrivacy').classList.add('on'); };
  window.openFaq      = function () { document.getElementById('mboxFaq').classList.add('on'); };
  window.openHelp     = function () { document.getElementById('mboxHelp').classList.add('on'); };
  window.closeBox     = function (id) { document.getElementById(id).classList.remove('on'); };

  /* Bấm ra ngoài hoặc bấm ✕ để đóng */
  document.addEventListener('click', function (e) {
    if (e.target.classList && e.target.classList.contains('mbox-x')) {
      var b = e.target.closest('.mbox');
      if (b) b.classList.remove('on');
    } else if (e.target.classList && e.target.classList.contains('mbox')) {
      e.target.classList.remove('on');
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      document.querySelectorAll('.mbox.on').forEach(function (m) { m.classList.remove('on'); });
    }
  });

  /* Gửi yêu cầu hỗ trợ từ hộp thoại */
  window.submitHelpTicket = function () {
    var name    = document.getElementById('helpName').value.trim();
    var contact = document.getElementById('helpContact').value.trim();
    var topic   = document.getElementById('helpTopic').value;
    var message = document.getElementById('helpMessage').value.trim();
    var err = document.getElementById('helpErr');
    var ok  = document.getElementById('helpOk');
    err.style.display = 'none'; ok.style.display = 'none';

    if (!name || !contact || !message) {
      err.textContent = 'Vui lòng điền đủ họ tên, liên hệ và nội dung.';
      err.style.display = 'block';
      return;
    }
    var topicMap = { support:'other', order:'order_issue', payment:'payment',
                     shipper:'other', partner:'other', privacy:'other',
                     complaint:'complaint', sos:'sos' };

    fetch('/api/support', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        type: topicMap[topic] || 'other',
        role: 'customer',
        phone: contact,
        orderId: '',
        message: '[' + topic + '] Từ: ' + name + ' (' + contact + ')\n\n' + message
      })
    })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d.success) {
        ok.style.display = 'block';
        ['helpName', 'helpContact', 'helpMessage'].forEach(function (i) { document.getElementById(i).value = ''; });
        setTimeout(function () { window.closeBox('mboxHelp'); }, 1800);
      } else {
        err.textContent = d.message || 'Gửi thất bại.';
        err.style.display = 'block';
      }
    })
    .catch(function () {
      err.textContent = 'Không kết nối được máy chủ.';
      err.style.display = 'block';
    });
  };
})();