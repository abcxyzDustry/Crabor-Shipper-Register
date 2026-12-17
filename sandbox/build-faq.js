// =============================================================================
//  Sinh dữ liệu FAQ từ DOCX thành shared/faq.js của cả 3 app
//
//  Chạy: node sandbox/build-faq.js
//  Nguồn: ..\CRABOR_FAQ_Nguoi_Dung.docx / CRABOR_FAQ_Shipper.docx / CRABOR_FAQ_Doi_Tac.docx
//  Đầu ra: customer-app/shared/faq.js (USER_FAQ), shipper-app/shared/faq.js (SHIPPER_FAQ),
//          partner-app/shared/faq.js (PARTNER_FAQ) — mỗi mục {section,q,a}
//  File sinh ra KHÔNG sửa tay — sửa DOCX rồi chạy lại script này.
//
//  Cấu trúc DOCX: 2 dòng đầu là tiêu đề/phụ đề; các dòng "N. ..." là mục lớn;
//  mỗi đoạn còn lại là một cặp hỏi-đáp dính liền nhau, câu hỏi kết thúc ở
//  dấu "?" đầu tiên của đoạn.
// =============================================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const WORKSPACE = path.join(ROOT, '..');
const SRC = path.join(WORKSPACE, 'CRABOR_FAQ_Nguoi_Dung.docx');
const OUT = path.join(WORKSPACE, 'customer-app', 'shared', 'faq.js');

function zipRead(buf, wantName) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= 0 && i > buf.length - 65558; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Khong tim thay EOCD');
  const count = buf.readUInt16LE(eocd + 10);
  let off = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(off) !== 0x02014b50) break;
    const method = buf.readUInt16LE(off + 10);
    const csize = buf.readUInt16LE(off + 20);
    const nameLen = buf.readUInt16LE(off + 28);
    const extraLen = buf.readUInt16LE(off + 30);
    const cmtLen = buf.readUInt16LE(off + 32);
    const lho = buf.readUInt32LE(off + 42);
    const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
    if (name === wantName) {
      const lNameLen = buf.readUInt16LE(lho + 26);
      const lExtraLen = buf.readUInt16LE(lho + 28);
      const start = lho + 30 + lNameLen + lExtraLen;
      const raw = buf.slice(start, start + csize);
      if (method === 0) return raw;
      if (method === 8) return zlib.inflateRawSync(raw);
      throw new Error('ZIP method khong ho tro: ' + method);
    }
    off += 46 + nameLen + extraLen + cmtLen;
  }
  throw new Error('Khong co entry: ' + wantName);
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function unescapeXml(s) { return s.replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => ENT[k]); }

function parseDoc(xml) {
  const paras = [];
  const re = /<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g;
  let m;
  while ((m = re.exec(xml)) !== null) {
    const body = m[1];
    let text = '';
    const tre = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g;
    let t;
    while ((t = tre.exec(body)) !== null) text += t[1];
    paras.push(unescapeXml(text).replace(/\s+/g, ' ').trim());
  }
  return paras.filter(Boolean);
}

function buildOne({ srcName, outRel, exportName }) {
  const src = path.join(WORKSPACE, srcName);
  const outPath = path.join(WORKSPACE, outRel);
  const buf = fs.readFileSync(src);
  const xml = zipRead(buf, 'word/document.xml').toString('utf8');
  const lines = parseDoc(xml);

  // Bỏ 2 dòng tiêu đề/phụ đề đầu tài liệu
  const body = lines.slice(2);

  const entries = [];
  let section = '';
  for (const line of body) {
    if (/^\d+\.\s/.test(line) && !line.includes('?')) {
      section = line;
      continue;
    }
    const qEnd = line.indexOf('?');
    if (qEnd < 0) {
      // Đoạn không có dấu hỏi: nối vào câu trả lời trước đó nếu có
      if (entries.length) entries[entries.length - 1].a += ' ' + line;
      continue;
    }
    const q = line.slice(0, qEnd + 1).trim();
    const a = line.slice(qEnd + 1).trim();
    entries.push({ section, q, a });
  }

  const out = [
    `// Sinh tự động từ ${srcName} bằng sandbox/build-faq.js — KHÔNG sửa tay.`,
    '// Sửa nội dung FAQ: cập nhật file DOCX rồi chạy lại: node sandbox/build-faq.js (từ thư mục Crabor-Shipper-Register)',
    `export const ${exportName} = ` + JSON.stringify(entries, null, 2) + ';',
    '',
    `export default ${exportName};`,
    '',
  ].join('\n');

  fs.writeFileSync(outPath, out, 'utf8');
  console.log(`${exportName}: ${entries.length} mục, ${new Set(entries.map((e) => e.section)).size} nhóm -> ${outRel}`);
  return entries;
}

buildOne({ srcName: 'CRABOR_FAQ_Nguoi_Dung.docx', outRel: 'customer-app/shared/faq.js', exportName: 'USER_FAQ' });
buildOne({ srcName: 'CRABOR_FAQ_Shipper.docx', outRel: 'shipper-app/shared/faq.js', exportName: 'SHIPPER_FAQ' });
buildOne({ srcName: 'CRABOR_FAQ_Doi_Tac.docx', outRel: 'partner-app/shared/faq.js', exportName: 'PARTNER_FAQ' });
