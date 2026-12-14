// Sua lai bang mau: thay mau NAU DO bang do CRABOR that.
//
// VAN DE LAN TRUOC:
// Toi doi 21 sac xanh sang do bang cach GIU NGUYEN DO SANG va chi doi hue.
// Voi xanh TOI (#1a3c2b, L=17%) thi ket qua la #3b1c1b — mot mau nau do
// sam. Doc ra la NAU chu khong phai do, va no duoc dung lam mau thuong hieu
// cho nut bam va tieu de (56 cho qua bien --forest) nen ca trang bien nau.
//
// GIAI PHAP: mau thuong hieu lay theo logo that, khong suy dien tu do sang.
//   logo           #E0524E
//   --forest       #B33630  do kem dam — do ro rang la do, tuong phan tot
//                             voi nen kem, va van phan biet voi --coral
//                             (#FF8C69) dang dùng lam mau nhan
//   --forest-deep  #8E2A24  do rat am cho hover / nen toi
//
// THEM: --forest-deep truoc day VAN CON XANH (#12291D, G=41) vi bo do co
// nguong "g < 45" bo qua mau toi. Bay gia da doi ca hai file.
const fs = require("fs");
const path = require("path");

const PUB = path.join(__dirname, "..", "public");

// Moi tap: [goc, dich]
const BRAND = {
  "--forest":      ["#3b1c1b", "#B33630"],  // nau -> do kem dam
  "--green":       ["#3b1c1b", "#B33630"],  // payment.css dat ten bien la "green"
  "--forest-deep": ["#12291D", "#8E2A24"],  // CON XANH -> do rat am
  "--green2":      ["#12291D", "#8E2A24"],  // payment.css
};

const FILES = ["landing.css", "payment.css", "register.css"];
let total = 0;

for (const f of FILES) {
  const full = path.join(PUB, f);
  let src = fs.readFileSync(full, "utf8");
  let n = 0;

  for (const [varName, [from, to]] of Object.entries(BRAND)) {
    // Chi doi trong khai bao bien: --ten: #mau;
    const re = new RegExp(`(${varName}\\s*:\\s*)${from.replace('#', '#')}`, 'gi');
    if (re.test(src)) {
      src = src.replace(re, `$1${to}`);
      n++;
      console.log(`  ${f}: ${varName} ${from} -> ${to}`);
    }
  }

  // doi truc tiep cho cho ghi cuong chung (khong qua bien)
  const DIRECT = [
    ["#12291D", "#8E2A24"],  // mau xanh toi con sot
  ];
  for (const [from, to] of DIRECT) {
    const cnt = (src.match(new RegExp(from.replace('#', '#'), 'gi')) || []).length;
    if (cnt) {
      src = src.replace(new RegExp(from.replace('#', '#'), 'gi'), to);
      n += cnt;
      console.log(`  ${f}: truc tiep ${from} -> ${to} (${cnt} cho)`);
    }
  }

  // hair-forest: rgba nhan ban mau cu
  src = src.replace(/rgba\(59,\s*28,\s*27\s*,\s*\.20\)/g, "rgba(179, 54, 48, .20)");

  if (n) { fs.writeFileSync(full, src, "utf8"); total += n; }
}

console.log(`\n  Tong: ${total} cho sua.`);