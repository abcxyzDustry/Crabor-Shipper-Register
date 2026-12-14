'use strict';
// ============================================================================
//  PINNED POLICY — văn bản chính sách pháp lý + thỏa thuận hợp tác đã ghim
//  cho Coco. Nguồn DUY NHẤT: public/legal-policy.js (sinh từ DOCX bộ chính
//  sách) và public/agreements.js (thỏa thuận shipper/đối tác).
//
//  Cách dùng trong server.js: câu hỏi về chính sách/điều khoản/hợp đồng/phí
//  được trả lời TRỰC TIẾP từ văn bản này (chế độ bot, backend='policy_bot'),
//  KHÔNG qua LLM. Câu hỏi cần suy luận mới dùng brain (Groq).
// ============================================================================
const fs = require('fs');
const path = require('path');
const vm = require('vm');

function loadWindowObj(file, key) {
  const code = fs.readFileSync(file, 'utf8');
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox, { timeout: 5000 });
  return sandbox.window[key];
}

let _docs = null;
function getDocs() {
  if (_docs) return _docs;
  let legal = null, agr = null;
  try { legal = loadWindowObj(path.join(__dirname, '..', 'public', 'legal-policy.js'), 'CRABOR_LEGAL'); }
  catch (e) { console.error('[CocoPolicy] load legal-policy lỗi:', e.message); }
  try { agr = loadWindowObj(path.join(__dirname, '..', 'public', 'agreements.js'), 'CRABOR_AGREEMENTS'); }
  catch (e) { console.error('[CocoPolicy] load agreements lỗi:', e.message); }
  _docs = { legal, agr };
  return _docs;
}

const fold = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();

const STOP = new Set(['la', 'cua', 'va', 'cac', 'cho', 'voi', 'khong', 'co', 'se', 'duoc', 'nay', 'kia', 'trong', 'khi', 'nao', 'tai', 'sao', 'the', 'xin', 'hoi', 'em', 'anh', 'chi', 'ban', 'toi', 'minh', 'do', 'ra', 'mat', 'sang', 'dau', 'thang', 'vao', 'len', 'mot', 'mot', 'nhung', 'neu', 'thi', 'da', 'dang', 'cang', 'lam', 'sao']);

function terms(q) {
  return [...new Set(fold(q).split(/[^a-z0-9]+/).filter(w => w.length >= 2 && !STOP.has(w)))];
}

function rowsToText(rows) {
  return (rows || []).map(r => Array.isArray(r) ? ((r[0] === 'li' ? '• ' : '') + String(r[1] || '')) : String(r || '')).join('\n');
}

function buildSections() {
  const { legal, agr } = getDocs();
  const secs = [];
  if (legal && Array.isArray(legal.parts)) {
    const roleOf = {};
    if (legal.roles) {
      for (const [rk, rv] of Object.entries(legal.roles)) {
        (rv.romans || []).forEach(rm => { (roleOf[rm] = roleOf[rm] || new Set()).add(rk); });
      }
    }
    for (const p of legal.parts) {
      const roles = [...(roleOf[p.roman] || ['customer'])];
      const head = rowsToText(p.body);
      if (head.trim()) secs.push({ title: `Phần ${p.roman} · ${p.title}`, text: head, roles });
      for (const s of p.sections || []) {
        secs.push({ title: `Phần ${p.roman} · ${s.title}`, text: rowsToText(s.body), roles });
      }
    }
  }
  const pushAgr = (obj, role, label) => {
    if (!obj) return;
    const head = (obj.head || []).map(r => String(r[1] || '')).join('\n');
    if (head.trim()) secs.push({ title: `${label} — Các bên`, text: head, roles: [role] });
    for (const s of obj.sections || []) {
      secs.push({ title: `${label} — ${s.title}`, text: rowsToText(s.body), roles: [role] });
    }
  };
  if (agr) {
    pushAgr(agr.shipper, 'shipper', 'Thỏa thuận Shipper');
    pushAgr(agr.partner, 'partner', 'Thỏa thuận Đối tác');
  }
  return secs;
}

let _sections = null;
function sections() {
  if (!_sections) _sections = buildSections();
  return _sections;
}

// Nhận diện câu hỏi thuộc diện chính sách cần trả bằng văn bản ghim (không qua LLM).
const POLICY_RE = /dieu khoan|chinh sach|thoa thuan|hop dong|phap ly|bao mat|du lieu ca nhan|hoan tien|phi ho so|hoa hong|chiet khau|ky ket|ky hop dong|quy dinh|dieu le|phi dich vu|phi bao nhieu|bao nhieu tien|phi ship|phi giao/i;
function isPolicyQuery(text) {
  return POLICY_RE.test(fold(text));
}

function answerPolicy(text, role) {
  const scope = role === 'shipper' ? 'shipper' : role === 'partner' ? 'partner' : role === 'admin' ? 'admin' : 'customer';
  const secs = sections().filter(s => scope === 'admin' || s.roles.includes(scope));
  const qs = terms(text);
  if (!qs.length || !secs.length) return '';
  const scored = secs.map(s => {
    const ft = fold(s.title), fb = fold(s.text);
    let sc = 0;
    for (const w of qs) {
      if (ft.includes(w)) sc += 3;
      let n = 0, idx = 0;
      while ((idx = fb.indexOf(w, idx)) >= 0 && n < 3) { sc += 1; n++; idx += w.length; }
    }
    return { s, sc };
  }).filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc);
  if (!scored.length) return '';
  const top = scored[0].s;
  let body = String(top.text || '').replace(/\s+\n/g, '\n').trim();
  if (body.length > 1200) body = body.slice(0, 1200).trim() + '…';
  return `📜 Theo ${top.title} trong Bộ Chính sách/Thỏa thuận của CRABOR:\n\n${body}\n\nAnh/chị xem đầy đủ trong app tại mục Điều khoản & Chính sách. Cần em giải thích thêm phần nào cứ hỏi tiếp nhé!`;
}

module.exports = { isPolicyQuery, answerPolicy, _internal: { sections, terms, getDocs } };
