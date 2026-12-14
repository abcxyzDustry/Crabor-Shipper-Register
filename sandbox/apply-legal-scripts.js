// Nap bo dieu khoan (legal-policy.js + legal-render.js) vao cac trang.
// legal-render.js phai nam TRUOC landing.js / register.js de no dung san
// window.CRABOR_RENDER. Khong dung nonce hay inline nen CSP kh doi.
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");

const VER = "v20261009a";
const TAG = '<script src="/legal-render.js?' + VER + '"></script>\n';

// host script -> file can nạp ngay TRUOC host
const PAGES = {
  "index.html":      { before: "/landing.js",   tag: TAG },
  "user.html":       { before: "/landing.js",   tag: TAG },
  "shipper.html":    { before: "/landing.js",   tag: TAG },
  "partner.html":    { before: "/landing.js",   tag: TAG },
  "vi-tra-sau.html": { before: "/landing.js",   tag: TAG },
  "register.html":   { before: "/register.js",  tag: TAG },
};
const ROLE_ATTR = { "vi-tra-sau.html": "finance" };

let changed = 0;
for (const [name, cfg] of Object.entries(PAGES)) {
  const file = path.join(ROOT, "public", name);
  let s = fs.readFileSync(file, "utf8");
  const before = s;

  if (!s.includes("legal-render.js")) {
    const re = new RegExp("([ \\t]*)<script src=\"" + cfg.before);
    if (!re.test(s)) {
      console.error("  " + name + ": khong tim thay " + cfg.before);
      process.exit(1);
    }
    s = s.replace(re, (m, ind) => ind + cfg.tag + m);
  }

  const role = ROLE_ATTR[name];
  if (role && !/data-legal-role=/.test(s)) {
    s = s.replace(/<body([^>]*)>/, (m, a) =>
      "<body" + a.replace(/\s*data-legal-role="[^"]*"/, "") + ' data-legal-role="' + role + '">');
  }

  if (s !== before) { fs.writeFileSync(file, s, "utf8"); changed++; }

  const order = (s.match(/legal-policy\.js|legal-render\.js|landing\.js|register\.js/g) || []).join(" -> ");
  const ok = order.indexOf("legal-render.js") < order.indexOf(cfg.before.slice(1)) ||
             order.indexOf("legal-render.js") === -1;
  console.log("  " + (ok ? "OK  " : "SAI ") + name.padEnd(16) + order);
}
console.log("\n  " + changed + "/" + Object.keys(PAGES).length + " trang da doi.");