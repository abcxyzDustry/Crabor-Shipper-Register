/* =============================================================================
   CRABOR — Bộ dựng HTML cho điều khoản pháp lý.

   Dữ liệu: public/legal-policy.js (sinh tự động từ DOCX bộ chính sách v21).
   File này chỉ lo PHẦN DỰNG HTML, dùng chung cho landing.js và register.js
   để cùng một bộ luật pháp, không phải mỗi trang một bản riêng.

   Cấu trúc thẻ ra:
     <h4>PHẦN I. …</h4>   tiêu đề phần
     <h5>1. …</h5>       tiêu đề mục con
     <p>…</p>            đoạn văn
     <ul class="legal-ul"><li>…</li></ul>   gạch đầu dòng

   Không gắn class vào h4/h5/p để mỗi trang tự style bằng selector lùy hậu:
     landing.css  → .mbox-body h4 / h5 / p
     register.css → .legal-doc h4 / h5 / p
   ========================================================================== */
(function () {
  'use strict';

  function data() { return window.CRABOR_LEGAL || null; }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function part(roman) {
    var L = data();
    if (!L) return null;
    for (var i = 0; i < L.parts.length; i++) {
      if (L.parts[i].roman === roman) return L.parts[i];
    }
    return null;
  }

  function parts(romans) {
    return (romans || []).map(part).filter(Boolean);
  }

  /* Vai trò đăng nhập; không có thì lùi về 'customer' */
  function role(name) {
    var L = data();
    if (!L) return null;
    return L.roles[name] || L.roles.customer || null;
  }

  /* 'p' thành <p>, 'li' thành gạch đầu dòng, các 'li' liền nhau gộp một <ul> */
  function bodyHtml(rows) {
    var out = '', open = false;
    (rows || []).forEach(function (r) {
      if (r[0] === 'li') {
        if (!open) { out += '<ul class="legal-ul">'; open = true; }
        out += '<li>' + esc(r[1]) + '</li>';
      } else {
        if (open) { out += '</ul>'; open = false; }
        out += '<p>' + esc(r[1]) + '</p>';
      }
    });
    return out + (open ? '</ul>' : '');
  }

  function partHtml(p) {
    var h = '<h4>PHẦN ' + esc(p.roman) + '. ' + esc(p.title) + '</h4>' + bodyHtml(p.body);
    p.sections.forEach(function (s, i) {
      h += '<h5>' + (i + 1) + '. ' + esc(s.title) + '</h5>' + bodyHtml(s.body);
    });
    return h;
  }

  /* Đầu tài liệu: tên bộ chính sách, công ty, hồ sơ ĐKKD, phạm vi áp dụng */
  function headHtml(roleName) {
    var L = data();
    if (!L) return '';
    var d = L.doc, r = role(roleName);
    return '<div class="legal-meta">' +
      '<b>' + esc(d.header) + '</b>' +
      (d.subtitle ? '<span>' + esc(d.subtitle) + '</span>' : '') +
      '<span>' + esc(d.company) + '</span>' +
      '<span>' + esc(d.mstLine) + '</span>' +
      (d.note ? '<span>' + esc(d.note) + '</span>' : '') +
      (r ? '<span class="legal-scope">Phạm vi: ' + esc(r.scope) + '</span>' : '') +
      '</div>';
  }

  /* Toàn bộ điều khoản của một vai trò */
  function build(roleName) {
    var r = role(roleName);
    return parts(r ? r.romans : []).map(partHtml).join('');
  }

  /* Chính sách bảo mật = toàn bộ PHẦN VI, không rút gọn */
  function privacy() {
    var p = part('VI');
    return p ? partHtml(p) : '';
  }

  /* Thiếu legal-policy.js thì báo rõ thay vì im lặng để trang trắng */
  function missing(msg) {
    return '<p class="legal-missing">Không tải được ' +
      (msg || 'nội dung điều khoản') + '. Vui lòng tải lại trang.</p>';
  }

  function ready() { return !!data(); }

  window.CRABOR_RENDER = {
    ready: ready, esc: esc, part: part, parts: parts, role: role,
    bodyHtml: bodyHtml, partHtml: partHtml, headHtml: headHtml,
    build: build, privacy: privacy, missing: missing,
  };
})();