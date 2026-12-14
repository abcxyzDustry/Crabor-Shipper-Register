// =============================================================================
//  Sinh nội dung 2 Thỏa thuận hợp tác từ DOCX thành 3 file:
//    public/agreements.js              -> window.CRABOR_AGREEMENTS (register)
//    ..\shipper-app\shared\agreements.js -> export SHIPPER_AGREEMENT (ESM)
//    ..\partner-app\shared\agreements.js -> export PARTNER_AGREEMENT (ESM)
//
//  Chạy: node sandbox/build-agreements.js
//  Nguồn: CRABOR_Thoa_Thuan_Shipper.docx / CRABOR_Thoa_Thuan_Doi_Tac.docx
//  Không sửa tay các file sinh ra.
// =============================================================================
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const WORKSPACE = path.join(ROOT, '..');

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
    const csize = buf.readUInt32LE(off + 20);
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
    const h = body.match(/<w:pStyle\s+w:val="Heading(\d)"/);
    paras.push({
      level: h ? Number(h[1]) : 0,
      isList: /<w:numPr>/.test(body),
      text: unescapeXml(text).replace(/\s+/g, ' ').trim(),
    });
  }
  return paras;
}

// Đổi placeholder trong docx thành token {{key}} để app tự điền từ hồ sơ
function tokenize(text, named, blanks, state) {
  let out = text;
  named.forEach(([from, to]) => { out = out.split(from).join(to); });
  out = out.replace(/\[ \]/g, () =>
    (state.i < blanks.length ? blanks[state.i++] : '[ ]'));
  return out;
}

function structure(paras, named, blanks) {
  const doc = { title: '', head: [], sections: [] };
  const state = { i: 0 }; // đếm [ ] theo TOÀN BỘ văn bản, không reset từng đoạn
  let cur = null;
  for (const p of paras) {
    if (!p.text) continue;
    const text = tokenize(p.text, named, blanks, state);
    // Lưu ý: dòng người đại diện CHỈ bị bỏ ở phần chính sách pháp lý hiển thị
    // (legal-policy/mobile terms), còn trong bản thỏa thuận ký kết thì giữ
    // nguyên để mục Các bên đầy đủ thông tin như bản DOCX gốc.
    // Bỏ dòng mô tả mẫu ở đầu thỏa thuận ("Mẫu dành cho ...") — bản ký kết
    // là văn bản chính thức, không còn ghi chữ "Mẫu" ở đầu hợp đồng.
    if (/^Mẫu dành cho\b/.test(p.text.trim())) continue;
    if (p.level === 1 && !doc.title) { doc.title = text; continue; }
    if (p.level === 2) {
      cur = { title: text, body: [] };
      doc.sections.push(cur);
      continue;
    }
    const row = [p.isList ? 'li' : 'p', text];
    if (cur) cur.body.push(row); else doc.head.push(row);
  }
  return doc;
}

function readDoc(file) {
  const p = path.join(WORKSPACE, file);
  const xml = zipRead(fs.readFileSync(p), 'word/document.xml').toString('utf8');
  return xml;
}

const shipper = structure(
  parseDoc(readDoc('CRABOR_Thoa_Thuan_Shipper.docx')),
  [
    ['[số thỏa thuận]', '{{registerId}}'],
    ['[ngày/tháng/năm]', '{{signedDate}}'],
    ['[họ và tên]', '{{fullName}}'],
    ['[loại xe]', '{{vehicle}}'],
    ['[số tài khoản, ngân hàng]', '{{bankAccount}}'],
  ],
  ['{{idNumber}}', '{{phone}}', '{{email}}', '{{address}}', '{{plate}}']
);

const partner = structure(
  parseDoc(readDoc('CRABOR_Thoa_Thuan_Doi_Tac.docx')),
  [
    ['[số thỏa thuận]', '{{registerId}}'],
    ['[ngày/tháng/năm]', '{{signedDate}}'],
    ['[tên cá nhân/hộ kinh doanh/doanh nghiệp]', '{{bizName}}'],
    ['[nhà hàng / tiệm giặt là / giúp việc, dọn nhà]', '{{serviceType}}'],
    ['[số tài khoản, ngân hàng]', '{{bankAccount}}'],
  ],
  ['{{taxCode}}', '{{address}}', '{{representative}}', '[ ]', '[ ]', '[ ]', '[ ]']
);

const out = {
  version: 'v1',
  generatedFrom: ['CRABOR_Thoa_Thuan_Shipper.docx', 'CRABOR_Thoa_Thuan_Doi_Tac.docx'],
  shipper,
  partner,
};
const j = JSON.stringify(out, null, 2);

const banner = (extra) =>
  '/* SINH TU DONG — do sandbox/build-agreements.js tao ra tu 2 file DOCX thoa thuan.\n' +
  '   Sua DOCX roi chay: node sandbox/build-agreements.js. Khong sua tay. */\n' + extra;

fs.writeFileSync(
  path.join(ROOT, 'public', 'agreements.js'),
  banner('window.CRABOR_AGREEMENTS = ' + j + ';\n'), 'utf8');
fs.writeFileSync(
  path.join(WORKSPACE, 'shipper-app', 'shared', 'agreements.js'),
  banner('export const SHIPPER_AGREEMENT = ' + JSON.stringify(shipper, null, 2) + ';\n'), 'utf8');
fs.writeFileSync(
  path.join(WORKSPACE, 'partner-app', 'shared', 'agreements.js'),
  banner('export const PARTNER_AGREEMENT = ' + JSON.stringify(partner, null, 2) + ';\n'), 'utf8');

console.log('  shipper: ' + shipper.sections.length + ' dieu, ' + shipper.head.length + ' dong dau');
console.log('  partner: ' + partner.sections.length + ' dieu, ' + partner.head.length + ' dong dau');
console.log('  Da ghi: public/agreements.js, shipper-app/shared/agreements.js, partner-app/shared/agreements.js');
