// Kiểm tra bất biến: sanitizer phải chạy SAU express.json.
//
// Bối cảnh: sanitizeRequest được định nghĩa trước express.json nhưng phải
// app.use() SAU. Nếu ai đó sau này chuyển app.use() lên trước, toàn bộ lớp bảo
// vệ NoSQL/prototype pollution lại mất hiệu lực với req.body — và sẽ KHÔNG có
// triệu chứng nào cho thấy điều đó.
//
// VÌ SAO KHÔNG THỬ BẰNG HÀNH VI:
// Tôi từng thử gửi /api/upload-doc với `data` là object và kết luận "body không
// được sanitize" vì server trả 500 "data.startsWith is not a function". Kết luận
// đó SAI. Sanitize chỉ xoá KHOÁ bắt đầu bằng $, không xoá khoá `data`, nên
// `data` vẫn là object sau khi sanitize (thành {}) và vẫn gây lỗi — y hệt
// trước khi sanitize. Phép so sánh đó không phân biệt được hai trường hợp nên
// không dùng làm bằng chứng. Thứ tự đăng ký mới là bằng chứng đúng.
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
const L = src.split(/\r?\n/);

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { console.log(`  [PASS] ${name}`); pass++; }
  else { console.log(`  [FAIL] ${name}${extra ? " — " + extra : ""}`); fail++; }
}

// Vị trí các mốc
const iJson = L.findIndex(l => /^app\.use\(express\.json\(/.test(l));
const iUrl = L.findIndex(l => /^app\.use\(express\.urlencoded\(/.test(l));
const iSan = L.findIndex(l => /^app\.use\(sanitizeRequest\)/.test(l));
const iFn = L.findIndex(l => /^function sanitizeRequest/.test(l));

console.log("  Vị trí:");
console.log(`    express.json       d${iJson + 1}`);
console.log(`    express.urlencoded d${iUrl + 1}`);
console.log(`    app.use(sanitize)  d${iSan + 1}`);
console.log(`    function định nghĩa d${iFn + 1}`);
console.log("");

check("có express.json", iJson >= 0);
check("có express.urlencoded", iUrl >= 0);
check("có app.use(sanitizeRequest)", iSan >= 0, "KHÔNG thấy đăng ký sanitizer");
check("sanitizeRequest CHẠY SAU express.json", iSan > iJson,
      iSan < iJson ? "sanitize đăng ký TRƯỚC body parser → vô hiệu với req.body" : "");
check("sanitizeRequest CHẠY SAU express.urlencoded", iSan > iUrl);

// Hàm chỉ định nghĩa thì được ở bất kỳ đâu (function declaration được hoist),
// nhưng để dễ đọc thì nên đặt cạnh chỗ đăng ký.
check("hàm sanitizeRequest được định nghĩa trước chỗ đăng ký", iFn >= 0 && iFn < iSan);

// Không được còn bản đăng ký dạng anonymous cũ sót lại
const oldStyle = (src.match(/app\.use\(\(req,res,next\)=>\{[\s\S]{0,2000}?sanitize\(req\.body\)/g) || []).length;
check("không còn bản đăng ký sanitizer cũ chạy trước body parser", oldStyle === 0,
      "còn " + oldStyle + " bản");

// Kiểm tra hàm thật sự xoá khoá nguy hiểm (chạy đúng code server đang chạy)
// Trích thân hàm bằng CÁCH ĐẾM NGOẶC. Regex `[\s\S]*?\n}` cắt cụt ở dấu
// } đầu tiên (nằm trong `if(...){ delete obj[k]; continue; }`) nên hàm bị cắt
// cụt và không gọi next() — dẫn tới 5 FAIL giả.
function extractFunction(srcText, name) {
  const start = srcText.indexOf("function " + name);
  if (start < 0) return null;
  let i = srcText.indexOf("{", start);
  let depth = 0;
  for (; i < srcText.length; i++) {
    if (srcText[i] === "{") depth++;
    else if (srcText[i] === "}") {
      depth--;
      if (depth === 0) return srcText.slice(start, i + 1);
    }
  }
  return null;
}

const m = extractFunction(src, "sanitizeRequest");
check("tìm thấy thân hàm sanitizeRequest để kiểm chức hành vi", !!m);
if (m) {
  // Hằng số nằm ngoài hàm nên phải đưa vào scope, nếu không sẽ
  // ReferenceError: BODY_MAX_DEPTH is not defined.
  const num = (re, dflt) => {
    const g = src.match(re);
    return g ? +g[1] : dflt;
  };
  const maxArray = num(/BODY_MAX_ARRAY\s*=\s*(\d+)/, 200);
  const maxDepth = num(/BODY_MAX_DEPTH\s*=\s*(\d+)/, 10);
  const badKeys = new Set(['__proto__', 'constructor', 'prototype']);

  let nextCalled = false;
  const sanitize = new Function(
    "BODY_MAX_ARRAY", "BODY_MAX_DEPTH", "BODY_BAD_KEYS",
    "return (" + m + ")"
  )(maxArray, maxDepth, badKeys);
  const req = { body: { ok: 1, $ne: 1, constructor: 1, a: { $gt: 2, b: 3 } }, query: {}, params: {} };
  // `__proto__: 1` trong object literal SỬA prototype chứ không tạo own property,
  // nên sanitize không nhìn thấy nó (Object.keys không liệt kê __proto__).
  // Muốn kiểm tra đúng phải tạo own property bằng defineProperty.
  Object.defineProperty(req.body, "__proto__", {
    value: 1, enumerable: true, writable: true, configurable: true,
  });

  sanitize(req, {}, () => { nextCalled = true; });
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

  check("middleware gọi next()", nextCalled);
  check("xoá được khoá $ne ở cấp đầu", !own(req.body, "$ne"));
  check("xoá được __proto__ (own property)", !own(req.body, "__proto__"));
  // Phải dùng hasOwnProperty: req.body.constructor luôn tồn tại qua prototype
  // chain (Object.prototype.constructor) dù own property đã bị xoá.
  check("xoá được constructor (own property)", !own(req.body, "constructor"));
  check("xoá được $gt lồng bên trong", !own(req.body.a, "$gt"));
  check("giữ lại field hợp lệ", req.body.ok === 1 && req.body.a.b === 3);
}

console.log("\n" + "=".repeat(62));
console.log(`  PASS: ${pass}    FAIL: ${fail}`);
process.exit(fail ? 1 : 0);