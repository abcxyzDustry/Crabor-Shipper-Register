// sua thu tu nap script cua register.html
//
// VAN DE: extract-inline-scripts.js thay TUNG khoi inline bang mot the
// <script src="/register.js">, nhung no gop ca 4 khoi code vao MOT file
// register.js. Nen HTML cuoi cung co 4 the tro cung mot file -> file do bi
// NAP 4 LAN, moi IIFE chay 4 lan (bang chay trang 4 lan, theme apply 4 lan).
//
// SUA: giu MOT the cho register.js, dat tai vi tri cua khoi dau tien. Cac khoi
// deu khong truy cap DOM o top-level (da kiem o inspect-register-scripts.js)
// nen gom ve mot cho khong lam hong gi.
const fs = require("fs");
const path = require("path");

const f = path.join(__dirname, "..", "public", "register.html");
let html = fs.readFileSync(f, "utf8");

const DISP = '<script src="/csp-handlers.js?v20261008a"></script>';
const REG  = '<script src="/register.js?v20261008a"></script>';
const BOTH = DISP + "\n" + REG;

// Xoa het cac the trung lap
const re = new RegExp('<script src="/csp-handlers\\.js[^"]*"></script>\\s*<script src="/register\\.js[^"]*"></script>', 'g');
const found = (html.match(re) || []).length;
html = html.replace(re, '@@REG@@');

// Chen mot lan tai cho dau tien
html = html.replace('@@REG@@', BOTH);
html = html.replace(/@@REG@@/g, '');

fs.writeFileSync(f, html, "utf8");

const disp = (html.match(/csp-handlers\.js/g) || []).length;
const reg  = (html.match(/register\.js/g) || []).length;
const inlineScript = (html.match(/<script(?![^>]*\bsrc=)[^>]*>/g) || []).filter(s => !/ld\+json/.test(s)).length;
const inlineH = (html.match(/\son[a-z]+\s*=\s*"/g) || []).length;

console.log(`  da gop ${found} the trung -> 1`);
console.log(`  csp-handlers.js : ${disp} the`);
console.log(`  register.js     : ${reg} the`);
console.log(`  script inline   : ${inlineScript}`);
console.log(`  handler inline  : ${inlineH}`);
console.log("");
console.log("  Thu tu nap script:");
html.split(/\r?\n/).forEach((l, i) => {
  const m = l.match(/<script src="\/([^"]+)"/);
  if (m) console.log(`    d${i + 1}: ${m[1]}`);
});