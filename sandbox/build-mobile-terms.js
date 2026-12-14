// =============================================================================
//  Sinh lại nội dung điều khoản trong 3 app mobile từ DOCX bộ chính sách v21.
//
//  Nguồn DUY NHẤT: public/legal-policy.js (do build-legal-policy.js đọc DOCX).
//  Mỗi app chỉ lấy các PHẦN đúng với vai trò của mình + 3 phần chung I, X, XIII,
//  giống hệt cơ chế lọc trên landing page và register.html.
//
//  Cách chạy (từ thư mục Crabor-Shipper-Register):
//    node sandbox/build-legal-policy.js "..\CRABOR_Bo_Chinh_Sach_Phap_Ly_v21.docx"
//    node sandbox/build-mobile-terms.js
//
//  FILE ĐƯỢC GHI ĐÈ (không sửa tay):
//    ..\customer-app\shared\customerTerms.js
//    ..\shipper-app\shared\shipperTerms.js
//    ..\partner-app\shared\partnerTerms.js
// =============================================================================
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');          // Crabor-Shipper-Register
const WORKSPACE = path.join(ROOT, '..');          // gg

global.window = {};
require(path.join(ROOT, 'public', 'legal-policy.js'));
const L = global.window.CRABOR_LEGAL;
if (!L || L.version !== 'v21') {
  console.error('  Can doc du lieu v21. Chay lai build-legal-policy.js truoc.');
  process.exit(1);
}

const COMMON = ['I', 'X', 'XIII'];
const ORDER = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII'];

const ROLES = {
  customer: {
    app: 'customer-app',
    file: 'customerTerms.js',
    prefix: 'CUSTOMER',
    label: 'Khách hàng',
    title: 'ĐIỀU KHOẢN & CHÍNH SÁCH SỬ DỤNG DÀNH CHO NGƯỜI DÙNG',
    romans: ['II', 'VI', 'VII', 'VIII', 'IX'],
  },
  shipper: {
    app: 'shipper-app',
    file: 'shipperTerms.js',
    prefix: 'SHIPPER',
    label: 'Đối tác giao hàng (Shipper)',
    title: 'ĐIỀU KHOẢN, CHÍNH SÁCH VÀ HỢP ĐỒNG DÀNH CHO ĐỐI TÁC GIAO HÀNG (SHIPPER)',
    romans: ['IV', 'V', 'VI', 'VII', 'IX'],
  },
  partner: {
    app: 'partner-app',
    file: 'partnerTerms.js',
    prefix: 'PARTNER',
    label: 'Đối tác (Nhà hàng / Nhà cung cấp dịch vụ)',
    title: 'ĐIỀU KHOẢN & CHÍNH SÁCH HỢP TÁC DÀNH CHO ĐỐI TÁC (NHÀ HÀNG / NHÀ CUNG CẤP DỊCH VỤ)',
    romans: ['III', 'V', 'VI', 'VII', 'IX', 'XI', 'XII'],
  },
};

const AGREEMENT_TEXT = {
  customer: 'Tôi đã đọc, hiểu và đồng ý với Điều khoản & Chính sách sử dụng dành cho Người dùng của CRABOR (bản v21).',
  shipper: 'Tôi đã đọc, hiểu và đồng ý với toàn bộ Điều khoản, Chính sách và Hợp đồng dành cho Đối tác Giao hàng (shipper) của CRABOR nêu trên (bản v21).',
  partner: 'Tôi đã đọc, hiểu và đồng ý với Điều khoản & Chính sách hợp tác dành cho Đối tác của CRABOR (bản v21).',
};

/* 'p' -> body (nối bằng \n), 'li' -> items. Màn hình render cả hai. */
function makeSection(title, rows) {
  const body = [];
  const items = [];
  (rows || []).forEach(function (r) {
    (r[0] === 'li' ? items : body).push(r[1]);
  });
  const sec = { title: title };
  if (body.length) sec.body = body.join('\n');
  if (items.length) sec.items = items;
  return sec;
}

function buildSections(romans) {
  const want = new Set([...COMMON, ...romans]);
  const out = [];
  ORDER.filter(function (r) { return want.has(r); }).forEach(function (roman) {
    const p = L.parts.find(function (x) { return x.roman === roman; });
    if (!p) return;
    if (p.body && p.body.length) {
      out.push(makeSection('PHẦN ' + roman + '. ' + p.title, p.body));
    }
    (p.sections || []).forEach(function (s, i) {
      out.push(makeSection('PHẦN ' + roman + ' · ' + (i + 1) + '. ' + s.title, s.body));
    });
  });
  return out;
}

function q(v) { return JSON.stringify(v); }

function serializeBlock(name, obj) {
  const lines = [];
  lines.push('export const ' + name + ' = {');
  lines.push('  title: ' + q(obj.title) + ',');
  lines.push('  subtitle: ' + q(obj.subtitle) + ',');
  lines.push('  sections: [');
  obj.sections.forEach(function (sec) {
    lines.push('    {');
    lines.push('      title: ' + q(sec.title) + ',');
    if (sec.body) lines.push('      body: ' + q(sec.body) + ',');
    if (sec.items) {
      lines.push('      items: [');
      sec.items.forEach(function (it) { lines.push('        ' + q(it) + ','); });
      lines.push('      ],');
    }
    lines.push('    },');
  });
  lines.push('  ],');
  lines.push('  footer: ' + q(obj.footer) + ',');
  lines.push('};');
  return lines.join('\n');
}

const d = L.doc;
const subtitle = d.header + ' — ' + d.company + ', ' + d.mstLine +
  '. ' + d.note + '. ' +
  'CRABOR là nền tảng thương mại điện tử trung gian kết nối Người dùng với Đối tác ' +
  'và Đối tác Giao hàng độc lập, hoạt động với vai trò chủ quản nền tảng ' +
  'thương mại điện tử theo Luật Thương mại điện tử 2025.';
const part13 = L.parts.find(function (p) { return p.roman === 'XIII'; });
const footer = part13 ? part13.body.map(function (r) { return r[1]; }).join('\n') : '';

for (const [key, cfg] of Object.entries(ROLES)) {
  const terms = {
    title: cfg.title,
    subtitle: subtitle,
    sections: buildSections(cfg.romans),
    footer: footer,
  };
  const banner = [
    '// ============================================================',
    '// CRABOR ' + cfg.label + ' — Nội dung Điều khoản & Chính sách',
    '// FILE SINH TỰ ĐỘNG từ DOCX CRABOR_Bo_Chinh_Sach_Phap_Ly_v21.docx.',
    '// Nguồn: Crabor-Shipper-Register/public/legal-policy.js (bản ' + L.version + ').',
    '// Sửa DOCX rồi chạy: node sandbox/build-legal-policy.js ... && node sandbox/build-mobile-terms.js',
    '// Không sửa tay file này — sẽ bị ghi đè.',
    '// ============================================================',
    '',
  ].join('\n');
  let out = banner +
    "export const " + cfg.prefix + "_TERMS_VERSION = 'v21';\n\n" +
    serializeBlock(cfg.prefix + '_TERMS', terms) + '\n';
  out += '\nexport const ' + cfg.prefix + '_AGREEMENT_TEXT = ' + q(AGREEMENT_TEXT[key]) + ';\n';
  const dest = path.join(WORKSPACE, cfg.app, 'shared', cfg.file);
  fs.writeFileSync(dest, out, 'utf8');
  console.log('  ' + cfg.app.padEnd(14) + ' -> ' + cfg.file.padEnd(18) +
    '  ' + terms.sections.length + ' mục  (' +
    (Buffer.byteLength(out, 'utf8') / 1024).toFixed(1) + ' KB)');
}
