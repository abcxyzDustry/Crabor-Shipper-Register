// =============================================================================
//  Sinh public/legal-policy.js từ file DOCX bộ chính sách pháp lý.
//
//  Mục đích: landing page và trang đăng ký phải dùng chung một nguồn chuẩn là
//  DOCX bộ chính sách pháp lý mới nhất (v21). File này đọc TRỰC TIẾP docx để
//  không phải gõ tay hàng chục mục (gõ tay dễ sai chữ và lệch với bản gốc).
//
//  Cách chạy:
//    node sandbox/build-legal-policy.js "C:\Users\Admin\Downloads\gg\CRABOR_Bo_Chinh_Sach_Phap_Ly_v21.docx"
//
//  Cấu trúc docx dùng:
//    <w:p> có w:pStyle w:val="Heading1"  -> PHẦN (13 cái)
//    <w:p> có w:pStyle w:val="Heading2"  -> mục con (52 cái)
//    <w:numPr>                            -> gạch đầu dòng (danh sách)
//    Không có bảng (<w:tbl>) trong file này.
//
//  Header v21 gồm: tiêu đề, tên công ty, MST, địa chỉ trụ sở.
//  (không có dòng "(Bản sửa đổi...)" và không có lưu ý dự thảo như bản v3).
//  Người đại diện theo pháp luật KHÔNG còn đưa vào note hiển thị (theo yêu cầu
//  chủ sở hữu 2026-12-13) — dòng đó vẫn nằm trong DOCX gốc nếu cần đối chiếu.
// =============================================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');

// ── Đọc 1 entry bên trong file ZIP bằng zlib, không cần thư viện ngoài ────────
function zipRead(buf, wantName) {
  // Tìm End Of Central Directory
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 65558; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Khong tim thay EOCD trong ZIP');

  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);

  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt32LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const cmtLen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);

    if (name === wantName) {
      // Local file header: bo qua ten + extra de tới du lieu
      const lNameLen = buf.readUInt16LE(lho + 26);
      const lExtraLen = buf.readUInt16LE(lho + 28);
      const start = lho + 30 + lNameLen + lExtraLen;
      const raw = buf.slice(start, start + csize);
      if (method === 0) return raw;
      if (method === 8) return zlib.inflateRawSync(raw);
      throw new Error('Phuong nen ZIP khong ho tro: ' + method);
    }
    off += 46 + nameLen + extraLen + cmtLen;
  }
  throw new Error('Khong co entry: ' + wantName);
}

// ── Tach document.xml thanh cac doan, giu Heading + danh sach ────────────────
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function unescapeXml(s) {
  return s.replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => ENT[k]);
}

function parseDoc(xml) {
  const paras = [];
  const re = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const body = m[1];

    // Gom moi <w:t> theo thu tu, bo qua <w:instrText> va <w:delText>
    let text = '';
    const tre = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let t;
    while ((t = tre.exec(body)) !== null) text += t[1];

    const h = body.match(/<w:pStyle\s+w:val="Heading(\d)"/);
    paras.push({
      level: h ? Number(h[1]) : 0,
      isList: /<w:numPr>/.test(body),
      // Yêu cầu 2026-12-13: "nền tảng công nghệ trung gian" -> "nền tảng thương mại điện tử trung gian".
      text: unescapeXml(text).replace(/\s+/g, ' ').trim()
        .replace(/nền tảng công nghệ trung gian/g, 'nền tảng thương mại điện tử trung gian'),
    });
  }
  return paras;
}

// ── Bien cac doan thanh cau truc PHAN / muc ──────────────────────────────────
function structure(paras) {
  const doc = { head: [], parts: [] };
  let part = null;
  let sec = null;

  const push = (type, text) => {
    if (sec) sec.body.push([type, text]);
    else if (part) part.body.push([type, text]);
    else doc.head.push([type, text]);
  };

  for (const p of paras) {
    if (!p.text) continue;
    if (p.level === 1) {
      const t = p.text.replace(/^PHẦN\s+/i, '');
      const mm = t.match(/^([IVX]+)\.\s*(.+)$/);
      part = { roman: mm ? mm[1] : t, title: mm ? mm[2] : t, body: [], sections: [] };
      doc.parts.push(part);
      sec = null;
    } else if (p.level === 2) {
      const t = p.text.replace(/^\d+\.\s*/, '');
      sec = { title: t, body: [] };
      part.sections.push(sec);
    } else {
      push(p.isList ? 'li' : 'p', p.text);
    }
  }
  return doc;
}

// ── Ghi ra public/legal-policy.js ───────────────────────────────────────────
function gen(doc, srcName) {
  // Cac PHAN luon co mat tren moi trang
  const COMMON = ['I', 'X', 'XIII'];
  const roles = {
    customer: {
      label: 'Điều khoản dành cho Khách hàng',
      scope: 'Người dùng đặt dịch vụ / đặt món trên CRABOR',
      parts: ['II', 'VI', 'VII', 'VIII', 'IX'],
    },
    shipper: {
      label: 'Điều khoản dành cho Đối tác giao hàng (Shipper)',
      scope: 'Đối tác vận chuyển độc lập, không phải nhân viên của CRABOR',
      parts: ['IV', 'V', 'VI', 'VII', 'IX'],
    },
    partner: {
      label: 'Điều khoản dành cho Đối tác (Nhà hàng / Cung cấp dịch vụ)',
      scope: 'Nhà hàng, quán ăn, đối tác giúp việc và tiệm giặt là trên nền tảng',
      parts: ['III', 'V', 'VI', 'VII', 'IX', 'XI', 'XII'],
    },
    // v21 không còn PHẦN riêng về tín dụng; trang Ví Trả Sau dùng các phần
    // về thanh toán, hoàn tiền và bảo vệ dữ liệu thay thế.
    finance: {
      label: 'Điều khoản thanh toán, hoàn tiền & bảo mật',
      scope: 'Người dùng thực hiện thanh toán, yêu cầu hoàn tiền trên nền tảng CRABOR',
      parts: ['II', 'V', 'VI', 'VII', 'VIII', 'IX'],
    },
    // Trang đăng ký: người đăng ký là đối tác hoặc shipper nên gộp cả hai vai trò
    apply: {
      label: 'Điều khoản đăng ký Đối tác & Đối tác giao hàng',
      scope: 'Áp dụng cho Đối tác (nhà hàng / dịch vụ / giúp việc / giặt là) và Đối tác giao hàng (Shipper)',
      parts: ['III', 'IV', 'V', 'VI', 'VII', 'IX', 'XI', 'XII'],
    },
  };
  // Gian thu tu: PHAN chung luon dung truoc, phan rieng theo vai tro sau
  const ORDER = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII'];

  // Header docx v21 không cố định số dòng như v3, nên nhận diện theo nội dung.
  const head = doc.head.map(function (x) { return x[1]; });
  function findHead(re) {
    for (let i = 0; i < head.length; i++) if (re.test(head[i])) return head[i];
    return '';
  }
  const address = findHead(/^Địa chỉ trụ sở/i);
  // Cố ý không lấy dòng "Người đại diện theo pháp luật..." vào dữ liệu hiển thị.

  const out = {
    version: 'v21',
    generatedFrom: srcName,
    doc: {
      header: findHead(/^BỘ CHÍNH SÁCH/i) || 'BỘ CHÍNH SÁCH PHÁP LÝ CRABOR',
      subtitle: '',
      company: findHead(/^CÔNG TY/i),
      mstLine: findHead(/Mã số doanh nghiệp|Mã số thuế/i),
      note: address,
    },
    parts: doc.parts.map((p) => ({
      roman: p.roman,
      title: p.title,
      body: p.body,
      sections: p.sections.map((s) => ({ title: s.title, body: s.body })),
    })),
    roles: Object.fromEntries(
      Object.entries(roles).map(([k, v]) => [k, {
        label: v.label,
        scope: v.scope,
        // Phan chung + phan rieng, xep theo thu tu PHAN
        romans: [...new Set([...COMMON, ...v.parts])].sort(
          (a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)),
      }])
    ),
  };

  const j = JSON.stringify(out, null, 2);
  const file = path.join(ROOT, 'public', 'legal-policy.js');
  fs.writeFileSync(
    file,
    '/* File SINH TU DONG — do sandbox/build-legal-policy.js tao ra tu DOCX.\n' +
    '   Doi noi dung: sua file .docx roi chay lai script, khong sua tay file nay.\n' +
    '   Nguon: ' + srcName + ' */\n' +
    'window.CRABOR_LEGAL = ' + j + ';\n',
    'utf8'
  );

  // ── Bao cao ────────────────────────────────────────────────────────────────
  console.log('  Docx      : ' + srcName + '  (version ' + out.version + ')');
  console.log('  PHAN      : ' + out.parts.length);
  console.log('  muc con   : ' + out.parts.reduce((a, p) => a + p.sections.length, 0));
  console.log('  doan      : ' +
    out.parts.reduce((a, p) =>
      a + p.body.length + p.sections.reduce((b, s) => b + s.body.length, 0), 0));
  console.log('  MST       : ' + out.doc.mstLine);
  console.log('');
  for (const [k, v] of Object.entries(out.roles)) {
    console.log('  ' + k.padEnd(9) + ' -> PHAN ' + v.romans.join(', '));
  }
  console.log('');
  console.log('  Da ghi: public/legal-policy.js (' +
    (fs.statSync(file).size / 1024).toFixed(1) + ' KB)');
}

// ── Chay ─────────────────────────────────────────────────────────────────────
const src = process.argv[2] ||
  path.join('C:\\', 'Users', 'Admin', 'Downloads', 'gg',
            'CRABOR_Bo_Chinh_Sach_Phap_Ly_v21.docx');

if (!fs.existsSync(src)) {
  console.error('  Khong tim thay DOCX: ' + src);
  process.exit(1);
}
const xml = zipRead(fs.readFileSync(src), 'word/document.xml').toString('utf8');
gen(structure(parseDoc(xml)), path.basename(src));