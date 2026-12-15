// Sinh tu <register.html> bang sandbox/extract-inline-scripts.js.
// File nay vo hinh keo ra ngoai HTML de CSP khong can 'unsafe-inline' cho script.
// Cac handler onclick/oninput trong HTML da doi thanh data-act; xem csp-handlers.js


// <!--
// ══════════════════════════════════════
//  CONFIG MODULE
// ══════════════════════════════════════
const MODULES = {
  gl: {
    type: 'partner',
    name: 'Giặt Là', emoji: '🫧',
    badge: 'Đối tác Giặt Là · Hà Nội',
    title: 'Đăng ký đối tác<br><em>Giặt Là</em> ',
    sub: 'Kết nối tiệm giặt của bạn với hàng nghìn khách qua app CRABOR',
    info: 'Bạn đang đăng ký làm <strong>đối tác Giặt Là</strong>. Hoa hồng <strong>30%/đơn</strong>. Shipper CRABOR sẽ lấy và trả đồ tận nơi cho bạn.',
    infoClass: 'info-gl', headClass: 'head-gl', logoClass: 'logo-gl',
    progClass: 'prog-gl', btnClass: 'btn-gl',
    feeAmt: '30%', feeNote: 'Mỗi đơn thành công · Miễn phí đăng ký',
    feeBadge: 'Đăng ký<br>Miễn phí<br>100%', feeClass: 'fee-gl',
    steps: ['Liên hệ', 'OTP', 'Cơ sở', 'Dịch vụ', 'Giấy tờ', 'Xác nhận'],
    successIcon: '🧺', successClass: 'success-title-gl',
    nextSteps: 'Chờ cuộc gọi xác nhận từ CRABOR<br>Ký hợp đồng đối tác<br>Nhận tài khoản đăng nhập app quản lý<br>Bắt đầu nhận đơn từ khách hàng',
    showUniform: false,
    step3Extra: `<div class="field"><label>Năm thành lập tiệm</label><div class="input-wrap"><span class="icon"></span><input type="number" id="bizYear" placeholder="2020" min="1990" max="2025"></div></div>`,
    step4Title: 'Chi tiết dịch vụ giặt là',
    step4Sub: 'Cho chúng mình biết tiệm bạn cung cấp những dịch vụ gì',
    step4Content: `
      <div class="field">
        <label>Dịch vụ cung cấp <span class="req">*</span> <small style="color:#999;font-weight:600;text-transform:none;letter-spacing:0">(chọn nhiều)</small></label>
        <div class="chip-group" id="serviceChips">
          <div class="chip" data-act="toggle" data-class="on-gl">Giặt thường</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Giặt ủi</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Giặt khô</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Chăn màn</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Rèm cửa</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Veston/Áo vest</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Áo dài</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Giày dép</div>
        </div>
        <div class="err-msg" id="servicesErr">Vui lòng chọn ít nhất 1 dịch vụ</div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Giá giặt cơ bản (kg) <span class="req">*</span></label>
          <div class="input-wrap"><span class="icon"></span><input type="number" id="pricePerKg" placeholder="20000" min="5000"></div>
          <div class="err-msg" id="priceErr">Vui lòng nhập giá</div>
        </div>
        <div class="field">
          <label>Sức chứa (kg/ngày)</label>
          <div class="input-wrap"><span class="icon"></span><input type="number" id="capacity" placeholder="50" min="5"></div>
        </div>
      </div>
      <div class="field">
        <label>Thời gian hoàn thành đơn <span class="req">*</span></label>
        <div class="radio-group">
          <div class="radio-card"><input type="radio" name="turnaround" id="t1" value="same-day"><label for="t1"><span class="r-icon"></span>Trong ngày</label></div>
          <div class="radio-card"><input type="radio" name="turnaround" id="t2" value="24h"><label for="t2"><span class="r-icon"></span>24 giờ</label></div>
          <div class="radio-card"><input type="radio" name="turnaround" id="t3" value="48h"><label for="t3"><span class="r-icon"></span>2 ngày</label></div>
          <div class="radio-card"><input type="radio" name="turnaround" id="t4" value="express"><label for="t4"><span class="r-icon"></span>Express</label></div>
        </div>
        <div class="err-msg" id="turnaroundErr">Vui lòng chọn thời gian</div>
      </div>
      <div class="field">
        <label>Giờ hoạt động</label>
        <div class="grid-2">
          <div class="input-wrap"><span class="icon"></span><input type="text" id="openTime" placeholder="07:00"></div>
          <div class="input-wrap"><span class="icon"></span><input type="text" id="closeTime" placeholder="21:00"></div>
        </div>
      </div>`,
    step5Content: `
      <div class="field"><label>CCCD mặt trước <span class="req">*</span></label><div class="upload-zone" id="z1"><input type="file" accept="image/*" capture="environment" data-cccd="cccdFront" data-prev="p1"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt trước</strong> bằng camera</p><img class="preview-img" id="p1"></div><div class="err-msg" id="cccdFrontErr">Vui lòng chụp ảnh CCCD mặt trước</div></div>
      <div class="field"><label>CCCD mặt sau <span class="req">*</span></label><div class="upload-zone" id="z2"><input type="file" accept="image/*" capture="environment" data-cccd="cccdBack" data-prev="p2"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt sau</strong> bằng camera</p><img class="preview-img" id="p2"></div><div class="err-msg" id="cccdBackErr">Vui lòng chụp ảnh CCCD mặt sau</div></div>
      <div class="field"><label>Ảnh mặt tiền tiệm <span class="req">*</span></label><div class="upload-zone" id="z3"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p3","shopFront"]'><div class="upload-icon"></div><p>Ảnh <strong>mặt tiền tiệm</strong> rõ bảng hiệu</p><img class="preview-img" id="p3"></div><div class="err-msg" id="shopFrontErr">Vui lòng tải ảnh mặt tiền tiệm</div></div>
      <div class="field"><label>Ảnh bên trong tiệm <span class="req">*</span></label><div class="upload-zone" id="z4"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p4","shopInside"]'><div class="upload-icon"></div><p>Ảnh <strong>bên trong tiệm</strong> / máy giặt</p><img class="preview-img" id="p4"></div><div class="err-msg" id="shopInsideErr">Vui lòng tải ảnh bên trong tiệm</div></div>`
  },

  gv: {
    type: 'partner',
    name: 'Giúp Việc', emoji: '✨',
    badge: 'Đối tác Giúp Việc · Hà Nội',
    title: 'Đăng ký làm<br><em>Người Giúp Việc</em> ',
    sub: 'Tự chọn lịch — nhận tiền ngay — khách hàng đã xác minh 100%',
    info: 'Bạn đang đăng ký làm <strong>người giúp việc CRABOR</strong>. Thu nhập <strong>200k–350k/ca</strong>. Phí nền tảng <strong>30%</strong>. Miễn phí đăng ký.',
    infoClass: 'info-gv', headClass: 'head-gv', logoClass: 'logo-gv',
    progClass: 'prog-gv', btnClass: 'btn-gv',
    feeAmt: '30%', feeNote: 'Phí nền tảng · Giữ lại 70% · Nhận tiền ngay',
    feeBadge: 'Đăng ký<br>Miễn Phí<br>Hoàn Toàn', feeClass: 'fee-gv',
    steps: ['Liên hệ', 'OTP', 'Bản thân', 'Kỹ năng', 'Giấy tờ', 'Xác nhận'],
    successIcon: '🧹', successClass: 'success-title-gv',
    nextSteps: 'Chờ cuộc gọi xác nhận từ CRABOR<br>Hoàn thành khóa định hướng online (30 phút)<br>Tải app CRABOR để nhận ca<br>Bắt đầu làm và nhận tiền ngay sau ca đầu',
    showUniform: false,
    step3Extra: `
      <div class="field"><label>Ngày sinh <span class="req">*</span></label><div class="input-wrap"><span class="icon"></span><input type="text" id="dob" placeholder="DD/MM/YYYY" maxlength="10"></div><div class="err-msg" id="dobErr">Bạn phải từ 18 tuổi trở lên</div></div>
      <div class="field">
        <label>Kinh nghiệm <span class="req">*</span></label>
        <div class="radio-group">
          <div class="radio-card"><input type="radio" name="exp" id="e1" value="no-exp"><label for="e1"><span class="r-icon"></span>Chưa có</label></div>
          <div class="radio-card"><input type="radio" name="exp" id="e2" value="1y"><label for="e2"><span class="r-icon"></span>1–2 năm</label></div>
          <div class="radio-card"><input type="radio" name="exp" id="e3" value="3y"><label for="e3"><span class="r-icon"></span>3–5 năm</label></div>
          <div class="radio-card"><input type="radio" name="exp" id="e4" value="5y+"><label for="e4"><span class="r-icon"></span>Trên 5 năm</label></div>
        </div>
        <div class="err-msg" id="expErr">Vui lòng chọn kinh nghiệm</div>
      </div>`,
    step4Title: 'Kỹ năng & lịch làm việc',
    step4Sub: 'Cho chúng mình biết bạn có thể làm gì và khi nào',
    step4Content: `
      <div class="field">
        <label>Kỹ năng <span class="req">*</span> <small style="color:#999;font-weight:600;text-transform:none;letter-spacing:0">(chọn nhiều)</small></label>
        <div class="chip-group" id="serviceChips">
          <div class="chip" data-act="toggle" data-class="on-gv">Quét dọn cơ bản</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Dọn nhà tắm</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Dọn bếp</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Lau kính</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Hút bụi sofa</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Giặt ủi</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Rửa bát</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Dọn chuồng thú cưng</div>
        </div>
        <div class="err-msg" id="servicesErr">Vui lòng chọn ít nhất 1 kỹ năng</div>
      </div>
      <div class="field">
        <label>Ca làm <span class="req">*</span> <small style="color:#999;font-weight:600;text-transform:none;letter-spacing:0">(chọn nhiều)</small></label>
        <div class="chip-group" id="shiftChips">
          <div class="chip" data-act="toggle" data-class="on-gv">Sáng (7–11h)</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Trưa (11–14h)</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Chiều (14–18h)</div>
          <div class="chip" data-act="toggle" data-class="on-gv">Tối (18–21h)</div>
        </div>
        <div class="err-msg" id="shiftsErr">Vui lòng chọn ít nhất 1 ca</div>
      </div>
      <div class="field">
        <label>Số ca tối đa / tuần</label>
        <input type="range" id="maxShifts" min="1" max="14" value="7" data-act="setText" data-target="shiftVal" data-suffix=" ca/tuần">
        <div class="range-row"><span>1 ca</span><span id="shiftVal" style="color:#c22822;font-weight:900;">7 ca/tuần</span><span>14 ca</span></div>
      </div>
      <div class="field">
        <label>Phương tiện</label>
        <div class="radio-group">
          <div class="radio-card"><input type="radio" name="transport" id="tr1" value="motorbike"><label for="tr1"><span class="r-icon"></span>Xe máy</label></div>
          <div class="radio-card"><input type="radio" name="transport" id="tr2" value="bicycle"><label for="tr2"><span class="r-icon"></span>Xe đạp/đi bộ</label></div>
        </div>
      </div>`,
    step5Content: `
      <div class="field"><label>CCCD mặt trước <span class="req">*</span></label><div class="upload-zone" id="z1"><input type="file" accept="image/*" capture="environment" data-cccd="cccdFront" data-prev="p1"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt trước</strong> bằng camera</p><img class="preview-img" id="p1"></div><div class="err-msg" id="cccdFrontErr">Vui lòng chụp ảnh CCCD mặt trước</div></div>
      <div class="field"><label>CCCD mặt sau <span class="req">*</span></label><div class="upload-zone" id="z2"><input type="file" accept="image/*" capture="environment" data-cccd="cccdBack" data-prev="p2"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt sau</strong> bằng camera</p><img class="preview-img" id="p2"></div><div class="err-msg" id="cccdBackErr">Vui lòng chụp ảnh CCCD mặt sau</div></div>
      <div class="field"><label>Ảnh selfie <span class="req">*</span></label><div class="upload-zone" id="z3"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p3","selfie"]'><div class="upload-icon"></div><p><strong>Selfie</strong> rõ nét, không đeo kính/mũ</p><img class="preview-img" id="p3"></div><div class="err-msg" id="selfieErr">Vui lòng tải ảnh selfie</div></div>
      <div class="info-box info-gv" style="margin-top:4px;"><div>Ảnh chỉ dùng xác minh danh tính và hiển thị cho khách khi nhận ca. CRABOR cam kết bảo mật.</div></div>`
  },

  cs: {
    type: 'partner',
    name: 'China Shop', emoji: '🛍️',
    badge: 'Đối tác China Shop · Hà Nội',
    title: 'Đăng ký đối tác<br><em>China Shop</em> ',
    sub: 'Nhập hàng nội địa Trung chính hãng — bán qua app CRABOR — giao tận nơi',
    info: 'Bạn đang đăng ký làm <strong>đối tác China Shop</strong>. Hoa hồng <strong>20%/đơn</strong>. Phí đăng ký gian hàng <strong>500k/năm</strong>.',
    infoClass: 'info-cs', headClass: 'head-cs', logoClass: 'logo-cs',
    progClass: 'prog-cs', btnClass: 'btn-cs',
    feeAmt: '20%', feeNote: 'Hoa hồng mỗi đơn thành công · Phí gian hàng 500k/năm',
    feeBadge: 'Phí<br>500k/năm<br>Gian hàng', feeClass: 'fee-cs',
    steps: ['Liên hệ', 'OTP', 'Cơ sở', 'Sản phẩm', 'Giấy tờ', 'Xác nhận'],
    successIcon: '🛍', successClass: 'success-title-cs',
    nextSteps: 'Chờ cuộc gọi xác nhận từ CRABOR<br>Gửi mẫu sản phẩm để kiểm định chất lượng<br>Ký hợp đồng đối tác nhập hàng<br>Nhận tài khoản quản lý gian hàng trên app',
    showUniform: false,
    step3Extra: `
      <div class="field">
        <label>Nguồn hàng chính <span class="req">*</span></label>
        <div class="radio-group">
          <div class="radio-card"><input type="radio" name="source" id="s1" value="1688"><label for="s1"><span class="r-icon"></span>1688.com</label></div>
          <div class="radio-card"><input type="radio" name="source" id="s2" value="taobao"><label for="s2"><span class="r-icon"></span>Taobao</label></div>
          <div class="radio-card"><input type="radio" name="source" id="s3" value="direct"><label for="s3"><span class="r-icon"></span>Trực tiếp xưởng</label></div>
          <div class="radio-card"><input type="radio" name="source" id="s4" value="other"><label for="s4"><span class="r-icon"></span>Nguồn khác</label></div>
        </div>
        <div class="err-msg" id="sourceErr">Vui lòng chọn nguồn hàng</div>
      </div>`,
    step4Title: 'Thông tin sản phẩm',
    step4Sub: 'Mô tả danh mục hàng bạn muốn bán trên CRABOR China Shop',
    step4Content: `
      <div class="field">
        <label>Danh mục <span class="req">*</span> <small style="color:#999;font-weight:600;text-transform:none;letter-spacing:0">(chọn nhiều)</small></label>
        <div class="chip-group" id="serviceChips">
          <div class="chip" data-act="toggle" data-class="on-cs">Đồ gia dụng</div>
          <div class="chip" data-act="toggle" data-class="on-cs">Mỹ phẩm</div>
          <div class="chip" data-act="toggle" data-class="on-cs">Thời trang</div>
          <div class="chip" data-act="toggle" data-class="on-cs">Phụ kiện công nghệ</div>
          <div class="chip" data-act="toggle" data-class="on-cs">Thực phẩm</div>
          <div class="chip" data-act="toggle" data-class="on-cs">Đồ chơi / quà tặng</div>
          <div class="chip" data-act="toggle" data-class="on-cs">Dụng cụ thể thao</div>
          <div class="chip" data-act="toggle" data-class="on-cs">Sức khỏe</div>
        </div>
        <div class="err-msg" id="servicesErr">Vui lòng chọn ít nhất 1 danh mục</div>
      </div>
      <div class="grid-2">
        <div class="field"><label>Số SKU hiện có</label><div class="input-wrap"><span class="icon"></span><input type="number" id="skuCount" placeholder="50" min="1"></div></div>
        <div class="field"><label>Giá trị đơn TB (VNĐ)</label><div class="input-wrap"><span class="icon"></span><input type="number" id="avgOrder" placeholder="300000" min="0"></div></div>
      </div>
      <div class="field">
        <label>Thời gian ship về VN (ngày)</label>
        <input type="range" id="shippingDays" min="5" max="30" value="10" data-act="setText" data-target="shipVal" data-suffix=" ngày">
        <div class="range-row"><span>5 ngày</span><span id="shipVal" style="color:#B33630;font-weight:900;">10 ngày</span><span>30 ngày</span></div>
      </div>
      <div class="field"><label>Mô tả sản phẩm</label><textarea id="bizDesc" placeholder="Ví dụ: Chuyên mỹ phẩm nội địa Trung..."></textarea></div>`,
    step5Content: `
      <div class="field"><label>CCCD mặt trước <span class="req">*</span></label><div class="upload-zone" id="z1"><input type="file" accept="image/*" capture="environment" data-cccd="cccdFront" data-prev="p1"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt trước</strong> bằng camera</p><img class="preview-img" id="p1"></div><div class="err-msg" id="cccdFrontErr">Vui lòng chụp CCCD mặt trước</div></div>
      <div class="field"><label>CCCD mặt sau <span class="req">*</span></label><div class="upload-zone" id="z2"><input type="file" accept="image/*" capture="environment" data-cccd="cccdBack" data-prev="p2"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt sau</strong> bằng camera</p><img class="preview-img" id="p2"></div><div class="err-msg" id="cccdBackErr">Vui lòng chụp CCCD mặt sau</div></div>
      <div class="field"><label>Ảnh sản phẩm mẫu <span class="req">*</span></label><div class="upload-zone" id="z3"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p3","productSample"]'><div class="upload-icon"></div><p>Ảnh <strong>sản phẩm mẫu</strong> có nhãn hiệu rõ</p><img class="preview-img" id="p3"></div><div class="err-msg" id="productSampleErr">Vui lòng tải ảnh sản phẩm mẫu</div></div>
      <div class="field"><label>Giấy tờ nhập hàng <span class="req">*</span></label><div class="upload-zone" id="z4"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p4","importDoc"]'><div class="upload-icon"></div><p>Ảnh hóa đơn hoặc <strong>giấy tờ nguồn gốc</strong> (chỉ nhận ảnh JPG/PNG/WebP)</p><img class="preview-img" id="p4"></div><div class="err-msg" id="importDocErr">Vui lòng tải giấy tờ nhập hàng</div></div>
      <div class="info-box info-cs" style="margin-top:4px;"><div>CRABOR sẽ yêu cầu gửi sản phẩm mẫu để kiểm định trước khi duyệt. Chỉ hàng chính hãng mới được duyệt.</div></div>`
  },

  sp: {
    type: 'shipper',
    name: 'Shipper', emoji: '🛵',
    badge: 'App giao đồ ăn mới · Hà Nội',
    title: 'Đăng ký <em>Shipper</em><br>Phí hồ sơ 200.000đ',
    sub: 'Phí hồ sơ 200.000đ · Một lần, trọn đời · Không phí khác',
    info: 'Bạn đang đăng ký làm <strong>Shipper CRABOR</strong>. Thu nhập <strong>20k–50k/đơn</strong>. <strong>Phí hồ sơ 200.000đ</strong> — nộp một lần, trọn đời, gồm thẩm định hồ sơ, đối chiếu giấy tờ, xác thực danh tính, tạo và kích hoạt tài khoản. Không phải ký quỹ, không gồm đồng phục/túi/thùng đựng đồ.',
    infoClass: 'info-sp', headClass: 'head-sp', logoClass: 'logo-sp',
    progClass: 'prog-sp', btnClass: 'btn-sp',
    feeAmt: '200.000đ', feeNote: 'Phí hồ sơ · Một lần, trọn đời · Không phí khác',
    feeBadge: 'Phí hồ sơ<br>200.000đ<br>Trọn đời', feeClass: 'fee-sp',
    steps: ['Liên hệ', 'OTP', 'Thông tin', 'Giấy tờ', 'Xác nhận'],
    successIcon: '🛵', successClass: 'success-title-sp',
    nextSteps: 'Chờ hồ sơ được duyệt<br>Nộp phí hồ sơ 200.000đ (một lần, trọn đời) để kích hoạt tài khoản<br>Tải app CRABOR Shipper để sẵn sàng<br>Bắt đầu nhận đơn và kiếm tiền',
    showUniform: true, // ← Hiện thông báo đồng phục
    step3Extra: `
      <div class="field"><label>Ngày sinh <span class="req">*</span></label><div class="input-wrap"><span class="icon"></span><input type="text" id="dob" placeholder="DD/MM/YYYY" maxlength="10"></div><div class="err-msg" id="dobErr">Bạn phải từ 18 tuổi trở lên</div></div>
      <div class="field">
        <label>Phương tiện <span class="req">*</span></label>
        <div class="radio-group">
          <div class="radio-card"><input type="radio" name="vehicle" id="v1" value="motorbike"><label for="v1"><span class="r-icon"></span>Xe máy</label></div>
          <div class="radio-card"><input type="radio" name="vehicle" id="v2" value="car"><label for="v2"><span class="r-icon"></span>Ô tô</label></div>
        </div>
        <div class="err-msg" id="vehicleErr">Vui lòng chọn phương tiện</div>
      </div>
      <div class="field">
        <label class="checkbox-row" style="display:flex;align-items:flex-start;gap:10px;cursor:pointer;font-weight:600">
          <input type="checkbox" id="cleaningRegister" style="width:20px;height:20px;margin-top:2px">
          <span>Mở khoá thêm dịch vụ <b>Dọn nhà / Giúp việc</b> — thu nhập thêm 200k–350k/ca (tùy chọn)</span>
        </label>
      </div>`,
    step4Title: 'Tải lên giấy tờ',
    step4Sub: 'Ảnh chụp rõ nét, không bị mờ. Chấp nhận JPG, PNG (tối đa 5MB)',
    step4Content: `
      <div class="field"><label>CCCD mặt trước <span class="req">*</span></label><div class="upload-zone" id="z1"><input type="file" accept="image/*" capture="environment" data-cccd="cccdFront" data-prev="p1"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt trước</strong> bằng camera</p><img class="preview-img" id="p1"></div><div class="err-msg" id="cccdFrontErr">Vui lòng chụp CCCD mặt trước</div></div>
      <div class="field"><label>CCCD mặt sau <span class="req">*</span></label><div class="upload-zone" id="z2"><input type="file" accept="image/*" capture="environment" data-cccd="cccdBack" data-prev="p2"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt sau</strong> bằng camera</p><img class="preview-img" id="p2"></div><div class="err-msg" id="cccdBackErr">Vui lòng chụp CCCD mặt sau</div></div>
      <div class="field"><label>Ảnh selfie <span class="req">*</span></label><div class="upload-zone" id="z3"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p3","selfie"]'><div class="upload-icon"></div><p><strong>Selfie</strong> rõ nét, không đeo kính/mũ</p><img class="preview-img" id="p3"></div><div class="err-msg" id="selfieErr">Vui lòng tải ảnh selfie</div></div>
      <div class="field"><label>Ảnh phương tiện (biển số rõ) <span class="req">*</span></label><div class="upload-zone" id="z4"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p4","vehicleImg"]'><div class="upload-icon"></div><p>Ảnh <strong>phương tiện</strong> rõ biển số</p><img class="preview-img" id="p4"></div><div class="err-msg" id="vehicleImgErr">Vui lòng tải ảnh phương tiện</div></div>`,
    step5Content: ''
  },

  fd: {
    type: 'partner',
    name: 'Nhà hàng / Quán ăn', emoji: '🍜',
    badge: 'Đối tác Giao Đồ Ăn · Hà Nội',
    title: 'Đăng ký đối tác<br><em>Nhà hàng & Quán ăn</em> ',
    sub: 'Đưa thực đơn của bạn lên CRABOR — tiếp cận hàng nghìn khách hàng mỗi ngày',
    info: 'Bạn đang đăng ký làm <strong>đối tác nhà hàng/quán ăn</strong>. Hoa hồng <strong>20%/đơn</strong>. Shipper CRABOR giao tận nơi. Miễn phí đăng ký.',
    infoClass: 'info-gl', headClass: 'head-gl', logoClass: 'logo-gl',
    progClass: 'prog-gl', btnClass: 'btn-gl',
    feeAmt: '20%', feeNote: 'Hoa hồng/đơn · Miễn phí đăng ký · Không ẩn phí',
    feeBadge: 'Đăng ký<br>Miễn phí<br>100%', feeClass: 'fee-gl',
    steps: ['Liên hệ', 'OTP', 'Quán ăn', 'Thực đơn', 'Giấy tờ', 'Xác nhận'],
    successIcon: '🍜', successClass: 'success-title-gl',
    nextSteps: 'Chờ cuộc gọi xác nhận từ CRABOR<br>Chụp ảnh thực đơn & upload lên hệ thống<br>Nhận tài khoản đăng nhập app quản lý đơn<br>Shipper CRABOR giao hàng cho quán của bạn',
    showUniform: false,
    step3Extra: `
      <div class="field"><label>Năm mở quán</label><div class="input-wrap"><span class="icon"></span><input type="number" id="bizYear" placeholder="2020" min="1990" max="2025"></div></div>
      <div class="field"><label>Mô tả quán <span class="req">*</span></label><textarea id="description" class="inp-full" rows="3" placeholder="Quán chuyên cơm tấm, bún bò, đồ uống... Phục vụ cả ngày..."></textarea></div>`,
    step4Title: 'Danh mục thực đơn',
    step4Sub: 'Chọn các loại món ăn mà quán bạn phục vụ',
    step4Content: `
      <div class="field">
        <label>Danh mục món ăn <span class="req">*</span> <small style="color:#999;font-weight:600;text-transform:none;letter-spacing:0">(chọn nhiều)</small></label>
        <div class="chip-group" id="serviceChips">
          <div class="chip" data-act="toggle" data-class="on-gl">Cơm</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Bún/Phở</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Bánh mì</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Đồ uống</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Nướng/BBQ</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Healthy</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Sushi</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Fast food</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Lẩu</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Bánh/Tráng miệng</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Ăn vặt</div>
          <div class="chip" data-act="toggle" data-class="on-gl">Cơm hộp văn phòng</div>
        </div>
        <div class="err-msg" id="servicesErr">Vui lòng chọn ít nhất 1 danh mục</div>
      </div>
      <div class="grid-2">
        <div class="field">
          <label>Giờ mở cửa</label>
          <div class="input-wrap"><span class="icon"></span><input type="text" id="openTime" placeholder="07:00"></div>
        </div>
        <div class="field">
          <label>Giờ đóng cửa</label>
          <div class="input-wrap"><span class="icon"></span><input type="text" id="closeTime" placeholder="22:00"></div>
        </div>
      </div>
      <div class="field">
        <label>Giá đơn trung bình</label>
        <div class="radio-group">
          <div class="radio-card"><input type="radio" name="priceRange" id="pr1" value="under50k"><label for="pr1"><span class="r-icon"></span>Dưới 50k</label></div>
          <div class="radio-card"><input type="radio" name="priceRange" id="pr2" value="50-100k"><label for="pr2"><span class="r-icon"></span>50–100k</label></div>
          <div class="radio-card"><input type="radio" name="priceRange" id="pr3" value="100-200k"><label for="pr3"><span class="r-icon"></span>100–200k</label></div>
          <div class="radio-card"><input type="radio" name="priceRange" id="pr4" value="over200k"><label for="pr4"><span class="r-icon"></span>Trên 200k</label></div>
        </div>
      </div>`,
    step5Content: `
      <div class="field"><label>CCCD mặt trước <span class="req">*</span></label><div class="upload-zone" id="z1"><input type="file" accept="image/*" capture="environment" data-cccd="cccdFront" data-prev="p1"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt trước</strong> bằng camera</p><img class="preview-img" id="p1"></div><div class="err-msg" id="cccdFrontErr">Vui lòng chụp ảnh CCCD</div></div>
      <div class="field"><label>CCCD mặt sau <span class="req">*</span></label><div class="upload-zone" id="z2"><input type="file" accept="image/*" capture="environment" data-cccd="cccdBack" data-prev="p2"><div class="upload-icon"></div><p>Chụp <strong>CCCD mặt sau</strong> bằng camera</p><img class="preview-img" id="p2"></div><div class="err-msg" id="cccdBackErr">Vui lòng chụp ảnh CCCD</div></div>
      <div class="field"><label>Ảnh mặt tiền quán <span class="req">*</span></label><div class="upload-zone" id="z3"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p3","shopFront"]'><div class="upload-icon"></div><p>Ảnh <strong>mặt tiền quán</strong> rõ bảng hiệu</p><img class="preview-img" id="p3"></div><div class="err-msg" id="shopFrontErr">Vui lòng tải ảnh mặt tiền</div></div>
      <div class="field"><label>Ảnh thực đơn / bên trong quán <span class="req">*</span></label><div class="upload-zone" id="z4"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p4","shopInside"]'><div class="upload-icon"></div><p>Ảnh <strong>thực đơn hoặc không gian</strong> quán</p><img class="preview-img" id="p4"></div><div class="err-msg" id="shopInsideErr">Vui lòng tải ảnh thực đơn</div></div>`
  },

};

// ── Bổ sung theo Thỏa thuận hợp tác (DOCX) ────────────────────────────────
// Shipper Điều 2.1: CCCD + Giấy đăng ký xe + Giấy phép lái xe (bản sao công chứng)
// Đối tác Điều 2.1: giấy tờ tùy thân hoặc ĐKKD + giấy phép/chứng nhận bắt buộc
// theo loại dịch vụ (vd: Giấy chứng nhận ATTP cho nhà hàng).
const DOC_CHECKLIST = {
  sp: ['CCCD mặt trước & mặt sau (bản sao)', 'Ảnh selfie để xác thực eKYC',
       'Giấy phép lái xe (bản sao)', 'Giấy đăng ký xe (bản sao)', 'Ảnh phương tiện, rõ biển số'],
  gl: ['CCCD mặt trước & mặt sau (bản sao)', 'Giấy đăng ký kinh doanh hoặc giấy tờ tương đương (nếu có)',
       'Ảnh mặt tiền & bên trong tiệm'],
  gv: ['CCCD mặt trước & mặt sau (bản sao)', 'Ảnh selfie để xác thực eKYC',
       'Giấy đăng ký kinh doanh / giấy tờ tùy thân (nếu có)'],
  cs: ['CCCD mặt trước & mặt sau (bản sao)', 'Giấy tờ nhập hàng / hóa đơn nguồn hàng',
       'Ảnh sản phẩm mẫu'],
  fd: ['CCCD mặt trước & mặt sau (bản sao)', 'Giấy đăng ký kinh doanh (nếu có)',
       'Giấy chứng nhận đủ điều kiện an toàn thực phẩm', 'Ảnh mặt tiền & thực đơn quán'],
};
function docChecklistHtml(m) {
  const items = DOC_CHECKLIST[m] || [];
  return '<div class="info-box" style="margin:0 0 16px;background:#fff8e1;border:1px solid #f0d080;border-radius:12px;padding:12px 14px">' +
    '<div style="font-weight:900;font-size:.85rem;color:#8a6d1f;margin-bottom:6px">📋 Giấy tờ cần chuẩn bị theo Thỏa thuận hợp tác</div>' +
    '<ul style="margin:0;padding-left:18px;font-size:.78rem;color:#6b5b1f;line-height:1.7">' +
    items.map(x => '<li>' + x + '</li>').join('') +
    '</ul></div>';
}

// Thông tin bắt buộc để tự điền vào hợp đồng (không phải nhập lại khi ký trên app)
const SHIPPER_EXTRA_FIELDS = `
  <div class="grid-2">
    <div class="field"><label>Số CCCD <span class="req">*</span></label><div class="input-wrap"><span class="icon"></span><input type="text" id="idNumber" placeholder="012345678912" maxlength="12"></div><div class="err-msg" id="idNumberErr">Vui lòng nhập số CCCD</div></div>
    <div class="field"><label>Biển số xe <span class="req">*</span></label><div class="input-wrap"><span class="icon"></span><input type="text" id="plate" placeholder="29A-12345"></div><div class="err-msg" id="plateErr">Vui lòng nhập biển số xe</div></div>
  </div>
  <div class="field"><label>Tài khoản ngân hàng nhận thu nhập <span class="req">*</span></label>
    <input class="inp-full" type="text" id="bankName" placeholder="Tên ngân hàng (VD: Vietcombank)" style="margin-bottom:8px">
    <div class="grid-2">
      <input type="text" id="bankAccountNo" placeholder="Số tài khoản">
      <input type="text" id="bankAccountName" placeholder="Tên chủ tài khoản">
    </div>
    <div class="err-msg" id="bankErr">Vui lòng nhập đầy đủ thông tin tài khoản</div>
  </div>`;

const PARTNER_EXTRA_FIELDS = `
  <div class="grid-2">
    <div class="field"><label>Mã số thuế / Số định danh</label><div class="input-wrap"><span class="icon"></span><input type="text" id="taxCode" placeholder="MST hộ kinh doanh / CCCD chủ cơ sở"></div></div>
    <div class="field"><label>Người đại diện</label><div class="input-wrap"><span class="icon"></span><input type="text" id="representative" placeholder="Họ tên người đại diện (nếu có)"></div></div>
  </div>
  <div class="field"><label>Tài khoản ngân hàng nhận thanh toán</label>
    <input class="inp-full" type="text" id="bankName" placeholder="Tên ngân hàng" style="margin-bottom:8px">
    <div class="grid-2">
      <input type="text" id="bankAccountNo" placeholder="Số tài khoản">
      <input type="text" id="bankAccountName" placeholder="Tên chủ tài khoản">
    </div>
    <small style="color:#999;font-weight:600;text-transform:none;letter-spacing:0">Dùng để tự điền vào Thỏa thuận hợp tác khi ký trên app.</small>
  </div>`;

const SHIPPER_EXTRA_DOCS = `
  <div class="field"><label>Giấy phép lái xe <span class="req">*</span></label><div class="upload-zone" id="z5"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p5","driverLicense"]'><div class="upload-icon"></div><p><strong>Giấy phép lái xe</strong> (bản sao công chứng)</p><img class="preview-img" id="p5"></div><div class="err-msg" id="driverLicenseErr">Vui lòng tải Giấy phép lái xe</div></div>
  <div class="field"><label>Giấy đăng ký xe <span class="req">*</span></label><div class="upload-zone" id="z6"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p6","vehicleReg"]'><div class="upload-icon"></div><p><strong>Giấy đăng ký xe</strong> (bản sao công chứng)</p><img class="preview-img" id="p6"></div><div class="err-msg" id="vehicleRegErr">Vui lòng tải Giấy đăng ký xe</div></div>`;

const PARTNER_EXTRA_DOCS = `
  <div class="field"><label>Giấy đăng ký kinh doanh (nếu có)</label><div class="upload-zone" id="z5"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p5","businessLicense"]'><div class="upload-icon"></div><p><strong>Giấy ĐKKD</strong> hoặc giấy tờ hợp pháp tương đương</p><img class="preview-img" id="p5"></div></div>
  <div id="foodCertField" style="display:none"><div class="field"><label>Giấy chứng nhận an toàn thực phẩm <span class="req">*</span></label><div class="upload-zone" id="z6"><input type="file" accept="image/*" data-act="callOnChange" data-fn="prevFile" data-args='["@this","p6","foodSafetyCert"]'><div class="upload-icon"></div><p><strong>Giấy chứng nhận đủ điều kiện ATTP</strong> (bản sao công chứng)</p><img class="preview-img" id="p6"></div><div class="err-msg" id="foodSafetyCertErr">Vui lòng tải Giấy chứng nhận ATTP</div></div></div>`;

// ══════════════════════════════════════
//  STATE
// ══════════════════════════════════════
let mod = 'gl';
let currentStep = 1;
let phoneVerified = false;

let phone = '';
let uploads = {};
let otpTimer = null;
let state = { phone:'', verified:false, firstName:'', lastName:'', email:'', dob:'', district:'', vehicle:'', files:{}, registerId:'' };

// ── Xác thực 2 lớp: OTP email + mật khẩu ──
// OTP dùng scope='signup' (đăng ký web) — khác 'register' (tự đăng ký trong app)
// ở chỗ hồ sơ chưa có trong DB nên server không tra được email, phải lấy
// email người dùng nhập. verifyRegOTP() sinh preAuthToken gắn với SĐT này,
// các endpoint đăng ký phía sau BẮT BUỘC kèm token — không có là bị chặn.
let regRole = 'shipper';    // shipper | partner (cả 5 dịch vụ đều thuộc nhóm partner)
let regEmail = '';
let regPreAuthToken = '';

function modToType(m){
  const map={sp:'shipper',gl:'giat_la',gv:'giup_viec',cs:'china_shop',fd:'food_partner',rx:'ride_driver'};
  return map[m]||m;
}

// ══════════════════════════════════════
//  WELCOME → START
// ══════════════════════════════════════
// ── pickService: bấm card dịch vụ → switchModule → step2 SĐT ──
function pickService(m) {
  if (!MODULES[m]) return;
  switchModule(m);
  phone = ''; phoneVerified = true;
  document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('show'));
  document.getElementById('step2').classList.add('show');
  currentStep = 2;
  renderSteps(MODULES[m].steps, 1);
  window.scrollTo({top:0, behavior:'smooth'});
}

// ── step2Next: validate SĐT → step3 ──
function step2Next() {
  const val = (document.getElementById('phone')?.value || '').replace(/\D/g,'');
  const err = document.getElementById('phoneErr');
  const em  = (document.getElementById('regEmail')?.value || '').trim();
  const emErr = document.getElementById('regEmailErr');

  if (!/^0[0-9]{9}$/.test(val)) {
    if(err) err.classList.add('show');
    return;
  }
  if(err) err.classList.remove('show');

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) {
    if (emErr) emErr.classList.add('show');
    return;
  }
  if (emErr) emErr.classList.remove('show');

  phone = val;
  regEmail = em.toLowerCase();
  // Shipper và cả 5 dịch vụ đều là nhóm partner về phía server
  regRole = (mod === 'sp') ? 'shipper' : 'partner';
  sendRegOTP(false);
}

// ── Gửi OTP về email (scope=signup) ──
async function sendRegOTP(resend) {
  const btn = document.getElementById('btnOtp');
  const next = document.getElementById('btn2Next');
  if (next) next.disabled = true;
  try {
    const resp = await fetch('/api/auth/preauth/send', {
      method: 'POST', headers: {'Content-Type':'application/json'},
      body: JSON.stringify({ role: regRole, scope: 'signup', phone, email: regEmail })
    });
    const d = await resp.json();
    if (!resp.ok || !d.success) {
      showToast('' + (d.message || 'Không gửi được mã xác thực'));
      if (next) next.disabled = false;
      return;
    }
    const sub = document.getElementById('otpSub');
    if (sub) sub.innerHTML = 'Nhập 6 chữ số đã gửi tới <b>' + (d.maskedEmail || regEmail) + '</b>';
    showToast('Đã gửi mã xác thực tới email');
  } catch(e) {
    showToast('Không thể kết nối server. Vui lòng thử lại.');
    if (next) next.disabled = false;
    return;
  }

  if (!resend) {
    // Panel OTP nằm GIỮA bước SĐT và bước Thông tin. Số panel giữ nguyên
    // (step2 = liên hệ, step3 = thông tin...), chỉ đổi panel đang hiện.
    // Thanh progress: label thứ 2 là 'OTP' → active = 2.
    document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('show'));
    document.getElementById('stepOtp').classList.add('show');
    currentStep = 2;
    renderSteps(MODULES[mod].steps, 2);
    window.scrollTo({top:0, behavior:'smooth'});
    const f = document.getElementById('o0'); if (f) f.focus();
  }
  startCountdown(btn);
}

function startCountdown(btn) {
  let s = 60;
  const cd = document.getElementById('otpCd');
  if (!btn || !cd) return;
  btn.disabled = true;
  cd.textContent = s;
  if (otpTimer) clearInterval(otpTimer);
  otpTimer = setInterval(() => {
    s--; cd.textContent = s;
    if (s <= 0) { clearInterval(otpTimer); btn.disabled = false; }
  }, 1000);
}

function otpIn(el, idx) {
  el.value = el.value.replace(/\D/,'');
  if (el.value) { el.classList.add('filled'); const nx=document.getElementById('o'+(idx+1)); if(nx) nx.focus(); }
  else el.classList.remove('filled');
}

document.addEventListener('keydown', e=>{
  if (e.key==='Backspace') {
    const ids=['o0','o1','o2','o3','o4','o5'];
    const idx=ids.indexOf(document.activeElement?.id);
    if (idx>0 && !document.activeElement.value) document.getElementById(ids[idx-1]).focus();
  }
});

// ── Xác minh OTP → nhận preAuthToken → sang bước thông tin ──
async function verifyRegOTP() {
  const code = [0,1,2,3,4,5].map(i=>document.getElementById('o'+i).value).join('');
  const errEl = document.getElementById('otpErr');
  const btn = document.getElementById('btnOtpNext');
  if (code.length !== 6) {
    if (errEl) { errEl.classList.add('show'); errEl.textContent = 'Vui lòng nhập đủ 6 số'; }
    return;
  }
  if (btn) btn.disabled = true;
  try {
    const resp = await fetch('/api/auth/preauth/verify', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify({ role: regRole, scope:'signup', phone, code, email: regEmail })
    });
    const d = await resp.json();
    if (resp.ok && d.success) {
      regPreAuthToken = d.preAuthToken;
      phoneVerified = true; state.verified = true;
      // Chèn email đã xác minh vào form thông tin
      const emEl = document.getElementById('email');
      if (emEl && !emEl.value) emEl.value = regEmail;
      document.querySelectorAll('.otp-box').forEach(b => { b.value=''; b.classList.remove('filled'); });
      if (errEl) errEl.classList.remove('show');
      showToast('Xác thực thành công!');
      // Vào step3 = form Thông tin (có ô Tên cơ sở / Địa chỉ). Phải qua bước
      // này thì mới tới giấy tờ — gọi nhầm goStep(4) sẽ bỏ qua form và server
      // trả "bizName is required" ở bước cuối.
      goStep(3);
    } else {
      if (errEl) { errEl.classList.add('show'); errEl.textContent = d.message || 'Mã không đúng. Thử lại hoặc nhấn Gửi lại.'; }
      document.querySelectorAll('.otp-box').forEach(b => { b.value=''; b.classList.remove('filled'); });
      const f = document.getElementById('o0'); if (f) f.focus();
    }
  } catch(e) {
    if (errEl) { errEl.classList.add('show'); errEl.textContent = 'Không thể kết nối server. Vui lòng thử lại.'; }
  } finally {
    if (btn) btn.disabled = false;
  }
}

// ── startRegistration (giữ tương thích với welcomeScreen cũ) ──
function startRegistration(module) {
  const hashMap = {
    laundry:'gl', giat_la:'gl', cleaning:'gv', giup_viec:'gv',
    shop:'cs', china_shop:'cs', food:'fd', food_partner:'fd',
    partner:'fd', shipper:'sp', ride_driver:'sp', rider:'sp', rx:'sp',
    gl:'gl', gv:'gv', cs:'cs', fd:'fd', sp:'sp',
  };
  const m = hashMap[module] || module;
  if (MODULES[m]) {
    document.getElementById('welcomeScreen').classList.add('hide');
    document.getElementById('card').classList.remove('hide');
    pickService(m);
  }
}

// ══════════════════════════════════════
//  SWITCH MODULE
// ══════════════════════════════════════
function switchModule(m) {
  mod = m;
  // Đổi vai trò thì popup pháp lý đổi theo (thỏa thuận shipper / đối tác / chính sách cs)
  legalDocReady = false;
  updateTermsLabel();
  const cfg = MODULES[m];

  document.getElementById('cardHead').className = 'card-head ' + cfg.headClass;
  document.getElementById('headBadge').innerHTML = cfg.badge;
  document.getElementById('headTitle').innerHTML = cfg.title;
  document.getElementById('headSub').textContent = cfg.sub;
  document.getElementById('logoSm').className = 'logo-sm ' + cfg.logoClass;
  document.getElementById('progWrap').className = 'progress-wrap ' + cfg.progClass;

  // Avatar dich vu: dung ANH THAT cua tung module, dung bo anh voi nut o
  // man hinh chao. Truoc day khoi nay ve SVG tay (may giat, choi, tui, mu bao
  // hiem) va an <img id="logoImg"> di, nen khach dang ky thay mo tao chung
  // chung thay vi hinh anh cua dung dich vu.
  const sv = document.getElementById('logoSvg');
  const lgImg = document.getElementById('logoImg');
  const svcImg = { gl:'/laundry-card.webp', gv:'/cleaning-card.webp', cs:'/china-card.webp',
                   sp:'/shipper-card.webp', fd:'/partner-card.webp?v=20261023a' };
  const svcAlt = { gl:'Gi?t La', gv:'Giup Viec', cs:'China Shop', sp:'Shipper', fd:'Nha hang / Quan an' };
  if (svcImg[m]) {
    lgImg.src = svcImg[m];
    lgImg.alt = svcAlt[m];
    lgImg.style.display = 'block';
    if (sv) sv.style.display = 'none';
  } else {
    // rx (Taxi cong nghe) khong co anh rieng — giu SVG ve tay cho khi nao
    // module nay duoc bat len man hinh chao.
    lgImg.style.display = 'none';
    if (sv) sv.style.display = '';
  }

  document.querySelectorAll('.btn-next').forEach(b => b.className = 'btn-next ' + cfg.btnClass);
  document.getElementById('moduleInfoBox').className = 'info-box ' + cfg.infoClass;
  document.getElementById('moduleInfoBox').innerHTML = '<div>' + cfg.info + '</div>';

  const fb = document.getElementById('feeBox');
  fb.className = 'fee-box ' + cfg.feeClass;
  document.getElementById('feeAmt').textContent = cfg.feeAmt;
  document.getElementById('feeNote').textContent = cfg.feeNote;
  document.getElementById('feeBadge').innerHTML = cfg.feeBadge;

  // Step labels
  if (m==='sp'||m==='gv') {
    document.getElementById('step3Title').textContent = 'Thông tin cá nhân';
    document.getElementById('step3Sub').textContent = 'Điền đầy đủ thông tin cá nhân của bạn';
    document.getElementById('bizNameLabel').innerHTML = 'Tên hiển thị <span class="req">*</span>';
    document.getElementById('bizName').placeholder = 'Nguyễn Văn A';
    document.getElementById('addressLabel').textContent = 'Địa chỉ thường trú';
    document.getElementById('districtLabel').textContent = 'Khu vực hoạt động';
  } else {
    document.getElementById('step3Title').textContent = 'Thông tin cơ sở';
    document.getElementById('step3Sub').textContent = 'Điền thông tin chính xác về cơ sở kinh doanh';
    document.getElementById('bizNameLabel').innerHTML = 'Tên cơ sở / thương hiệu <span class="req">*</span>';
    document.getElementById('bizName').placeholder = 'Tiệm giặt Minh Tú';
    document.getElementById('addressLabel').textContent = 'Địa chỉ cơ sở';
    document.getElementById('districtLabel').textContent = 'Quận / Huyện';
  }
  document.getElementById('lastNameLabel').innerHTML = m==='cs' ? 'Họ chủ cơ sở <span class="req">*</span>' : 'Họ <span class="req">*</span>';
  document.getElementById('firstNameLabel').innerHTML = m==='cs' ? 'Tên chủ cơ sở <span class="req">*</span>' : 'Tên <span class="req">*</span>';

  // Thông tin dùng để tự điền vào hợp đồng + danh mục giấy tờ theo Thỏa thuận
  document.getElementById('step3Extra').innerHTML =
    (cfg.step3Extra || '') + (m === 'sp' ? SHIPPER_EXTRA_FIELDS : PARTNER_EXTRA_FIELDS);

  if (m==='sp') {
    document.getElementById('step4Title').textContent = 'Tải lên giấy tờ';
    document.getElementById('step4Sub').textContent = 'Ảnh chụp rõ nét, không bị mờ. Chấp nhận JPG, PNG (tối đa 5MB)';
    document.getElementById('step4Content').innerHTML =
      docChecklistHtml(m) + cfg.step4Content + SHIPPER_EXTRA_DOCS;
    document.getElementById('step5Content').innerHTML = '';
  } else {
    document.getElementById('step4Title').textContent = cfg.step4Title;
    document.getElementById('step4Sub').textContent = cfg.step4Sub;
    document.getElementById('step4Content').innerHTML = cfg.step4Content;
    document.getElementById('step5Content').innerHTML =
      docChecklistHtml(m) + cfg.step5Content + PARTNER_EXTRA_DOCS;
    // Chỉ ngành thực phẩm mới bắt Giấy chứng nhận ATTP
    const fc = document.getElementById('foodCertField');
    if (fc) fc.style.display = m === 'fd' ? 'block' : 'none';
  }

  document.getElementById('successIcon').textContent = cfg.successIcon;
  document.getElementById('successTitle').className = 'success-title ' + cfg.successClass;
  document.getElementById('nextStepsContent').innerHTML = cfg.nextSteps;
  document.getElementById('btnRestart').className = 'btn-next ' + cfg.btnClass;

  uploads = {}; phoneVerified = false;
  resetFormFields();
  // goStep(1) removed - welcome-screen la picker duy nhat, khong hien svc-list xau
}

function resetFormFields() {
  ['phone','lastName','firstName','bizName','email','address','district','dob'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.querySelectorAll('input[type=radio]').forEach(r => r.checked = false);
  document.querySelectorAll('.chip').forEach(c => c.className = 'chip');
  document.querySelectorAll('.preview-img').forEach(img => { img.style.display='none'; img.src=''; });
  document.querySelectorAll('.err-msg').forEach(err => err.classList.remove('show'));
  ['chkTerms','chkInfo','chkService'].forEach(id => { const el=document.getElementById(id); if(el) el.checked=false; });
}

function renderSteps(labels, active) {
  let html = '';
  labels.forEach((lbl, i) => {
    const n=i+1, cls = n<active?'done':n===active?'active':'';
    html += `<div class="step-col"><div class="step-circle ${cls}">${n<active?'':n}</div><div class="step-label ${cls}">${lbl}</div></div>`;
    if (i<labels.length-1) html += `<div class="step-line ${n<active?'done':''}"></div>`;
  });
  document.getElementById('stepsBar').innerHTML = html;
}

// ══════════════════════════════════════
//  NAVIGATION
// ══════════════════════════════════════
/* Số thứ tự bước trên thanh tiến trình KHÁC số id của panel ở hai panel đầu:
     progress 1 "Liên hệ" -> #step2,   progress 2 "OTP" -> #stepOtp
   Từ #step3 trở đi thì số panel trùng với số progress.
   pickService và các nhánh OTP đã dùng đúng số; riêng goStep cần bảng này
   để quay lại bước "Liên hệ" không làm thanh tiến trình nhảy sang "OTP". */
const PROGRESS_OF_STEP = { 2: 1 };

function goStep(n) {
  /* data-args='["1"]' trong HTML là CHUỖI, không phải số. Nếu không ép kiểu
     ở đây thì mọi so sánh n===1 / n===2 / n===4 / n===6 đều sai, dẫn tới:
       - nút quay lại ở step2 không quay được về màn chào mừng (rơi tới nhánh
         tìm #step1 — panel này không tồn tại, nên console báo "step not found");
       - bộ chắn OTP (n===4 && !regPreAuthToken) bị bỏ qua, cho qua bước xác
         minh mà không cần mã;
       - thanh tiến trình không sáng bước nào vì renderSteps so sánh n===active. */
  n = Number(n);
  if (!Number.isInteger(n) || n < 1 || n > 7) {
    console.warn('goStep: so buoc khong hop le:', n);
    return;
  }
  if (n===1) { document.getElementById('card').classList.add('hide'); document.getElementById('welcomeScreen').classList.remove('hide'); window.scrollTo({top:0,behavior:'smooth'}); return; }
  if (n===2 && !validateStep1()) return;
  // Bước 3 là panel OTP (id=stepOtp, không theo quy ước step+n) và phải
  // đã verify OTP mới qua được. Điều hướng tay trong sendRegOTP/verifyRegOTP
  // nên nhánh này chỉ để an toàn.
  if (n===4 && !regPreAuthToken) {
    showToast('Vui lòng xác minh mã OTP trước.');
    sendRegOTP(false);
    return;
  }
  if (n===6) buildSummary();
  // Ẩn tất cả step, chỉ hiện step n
  document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('show'));
  const el = document.getElementById('step'+n);
  if (el) { el.classList.add('show'); } else { console.warn('step not found:', n); }
  currentStep = n;
  renderSteps(MODULES[mod].steps, PROGRESS_OF_STEP[n] || n);
  window.scrollTo({top:0,behavior:'smooth'});
}

// ══════════════════════════════════════
//  STEP 1 — SĐT
// ══════════════════════════════════════
function validateStep1() {
  const val = document.getElementById('phone').value.trim();
  if (!/^0[0-9]{9}$/.test(val)) {
    document.getElementById('phoneErr').classList.add('show'); return false;
  }
  document.getElementById('phoneErr').classList.remove('show');
  phone = val; state.phone = val; return true;
}

// ══════════════════════════════════════
//  STEP 3
// ══════════════════════════════════════
function validateStep3() {
  let ok=true;
  const checks=[
    ['lastName','lastNameErr',v=>v.length>0],
    ['firstName','firstNameErr',v=>v.length>0],
    ['email','emailErr',v=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)],
    ['district','districtErr',v=>v!=='']
  ];
  if (mod!=='sp') { checks.push(['bizName','bizNameErr',v=>v.length>0]); checks.push(['address','addressErr',v=>v.length>3]); }
  checks.forEach(([id,errId,fn])=>{
    const el=document.getElementById(id); if(!el) return;
    const v=el.value.trim(), err=document.getElementById(errId);
    if(!fn(v)){err.classList.add('show');el.classList.add('err');ok=false;}
    else{err.classList.remove('show');el.classList.remove('err');}
  });
  if (mod==='gv'||mod==='sp') {
    const dob=document.getElementById('dob');
    if (dob) {
      const v=dob.value.trim(), dobErr=document.getElementById('dobErr');
      const valid=/\d{2}\/\d{2}\/\d{4}/.test(v);
      let age18=false;
      if(valid){const[d,m2,y]=v.split('/');age18=(new Date()-new Date(y,m2-1,d))/(365.25*24*3600e3)>=18;}
      if(!valid||!age18){dobErr.classList.add('show');dob.classList.add('err');ok=false;}
      else{dobErr.classList.remove('show');dob.classList.remove('err');state.dob=v;}
    }
  }
  if (mod==='gv'){const exp=document.querySelector('input[name=exp]:checked');const err=document.getElementById('expErr');if(err){if(!exp){err.classList.add('show');ok=false;}else err.classList.remove('show');}}
  if (mod==='cs'){const src=document.querySelector('input[name=source]:checked');const err=document.getElementById('sourceErr');if(err){if(!src){err.classList.add('show');ok=false;}else err.classList.remove('show');}}
  if (mod==='sp'){
    const v=document.querySelector('input[name=vehicle]:checked');const err=document.getElementById('vehicleErr');
    if(err){if(!v){err.classList.add('show');ok=false;}else{err.classList.remove('show');state.vehicle=v.value;}}
    // Thông tin bắt buộc để ký hợp đồng sau này (không nhập lại trên app)
    [['idNumber','idNumberErr'],['plate','plateErr']].forEach(([id,eid])=>{
      const el=document.getElementById(id), er=document.getElementById(eid);
      if(el&&er){ if(!el.value.trim()){er.classList.add('show');ok=false;}else er.classList.remove('show'); }
    });
    const bName=document.getElementById('bankName'), bNo=document.getElementById('bankAccountNo'),
          bAcc=document.getElementById('bankAccountName'), bErr=document.getElementById('bankErr');
    if(bErr){ if(!bName?.value.trim()||!bNo?.value.trim()||!bAcc?.value.trim()){bErr.classList.add('show');ok=false;}else bErr.classList.remove('show'); }
  }
  if (ok) {
    state.lastName=document.getElementById('lastName').value.trim();
    state.firstName=document.getElementById('firstName').value.trim();
    state.email=document.getElementById('email').value.trim();
    state.district=document.getElementById('district').value;
    if(mod!=='sp'){state.bizName=document.getElementById('bizName').value.trim();state.address=document.getElementById('address').value.trim();}
    goStep(4);
  }
}

// ══════════════════════════════════════
//  STEP 4
// ══════════════════════════════════════
function toggleChip(el, cls) { el.classList.toggle(cls); }

function validateStep4() {
  if (mod==='sp') { validateStep5(); return; }
  let ok=true;
  const chips=document.querySelectorAll('#serviceChips .chip.on-gl,#serviceChips .chip.on-gv,#serviceChips .chip.on-cs');
  const servErr=document.getElementById('servicesErr');
  if(servErr){if(chips.length===0){servErr.classList.add('show');ok=false;}else servErr.classList.remove('show');}
  if(mod==='gl'){
    const price=document.getElementById('pricePerKg');const pErr=document.getElementById('priceErr');
    if(price&&(!price.value||price.value<1000)){pErr.classList.add('show');price.classList.add('err');ok=false;}else if(price){pErr.classList.remove('show');price.classList.remove('err');}
    const ta=document.querySelector('input[name=turnaround]:checked');const taErr=document.getElementById('turnaroundErr');
    if(taErr){if(!ta){taErr.classList.add('show');ok=false;}else taErr.classList.remove('show');}
  }
  if(mod==='gv'){
    const sc=document.querySelectorAll('#shiftChips .chip.on-gv');const shErr=document.getElementById('shiftsErr');
    if(shErr){if(sc.length===0){shErr.classList.add('show');ok=false;}else shErr.classList.remove('show');}
  }
  if(ok) goStep(5);
}

// ══════════════════════════════════════
//  STEP 5 — UPLOAD
// ══════════════════════════════════════
// Nén ảnh xuống ~1MB bằng Canvas → trả base64 JPEG
function compressImage(file, maxSizeKB, callback) {
  const reader = new FileReader();
  reader.onload = function(e) {
    const img = new Image();
    img.onload = function() {
      let canvas = document.createElement('canvas');
      let ctx = canvas.getContext('2d');
      // Giữ aspect ratio, giảm kích thước tối đa 1280px cạnh dài
      let maxDim = 1280;
      let w = img.width, h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) { h = Math.round(h * maxDim / w); w = maxDim; }
        else { w = Math.round(w * maxDim / h); h = maxDim; }
      }
      canvas.width = w; canvas.height = h;
      ctx.drawImage(img, 0, 0, w, h);
      // Nén JPEG với chất lượng giảm dần cho đến khi < maxSizeKB
      let quality = 0.8;
      let b64 = canvas.toDataURL('image/jpeg', quality);
      while (b64.length / 1024 > maxSizeKB && quality > 0.2) {
        quality -= 0.1;
        b64 = canvas.toDataURL('image/jpeg', quality);
      }
      // Nếu vẫn quá lớn, giảm kích thước thêm
      while (b64.length / 1024 > maxSizeKB && w > 400) {
        w = Math.round(w * 0.8); h = Math.round(h * 0.8);
        canvas.width = w; canvas.height = h;
        ctx.drawImage(img, 0, 0, w, h);
        b64 = canvas.toDataURL('image/jpeg', 0.5);
      }
      callback(b64);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function prevFile(input, prevId, key) {
  const file=input.files[0]; if(!file) return;
  const zone = input.closest('.upload-zone');
  if(zone) zone.style.opacity='0.5';
  // Nén ảnh xuống ~1MB rồi lưu base64
  compressImage(file, 1024, function(b64) {
    // Hiện preview
    const img=document.getElementById(prevId);
    if(img){img.src=b64;img.style.display='block';}
    state.files[key] = b64; // lưu base64 đã nén
    uploads[key]=true;
    if(zone){ zone.style.opacity='1'; zone.style.outline='2px solid #b82621'; }
  });
}

// ── Chụp CCCD bằng camera trực tiếp ──────────────────────────────────────────
// Riêng CCCD (2 mặt) CHỈ cho chụp bằng camera, không cho tải ảnh có sẵn từ tệp
// vì ảnh tệp có thể làm giả. Bấm vào ô CCCD là mở camera chụp — hộp chọn tệp
// không bao giờ hiện. Các file khác (selfie, phương tiện...) giữ nguyên tải tệp.
let _cccdStream = null;
let _cccdTarget = null; // {key, prevId}
function _ensureCccdModal() {
  let m = document.getElementById('cccdCamModal');
  if (m) return m;
  m = document.createElement('div');
  m.id = 'cccdCamModal';
  m.innerHTML =
    '<div style="position:fixed;inset:0;background:rgba(0,0,0,.9);z-index:9999;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:16px">' +
      '<div id="cccdCamTitle" style="color:#fff;font-weight:900;font-size:17px;margin-bottom:12px;text-align:center"></div>' +
      '<video id="cccdCamVideo" autoplay playsinline muted style="width:100%;max-width:560px;max-height:60vh;border-radius:12px;background:#111"></video>' +
      '<button type="button" id="cccdCamShot" style="margin-top:18px;background:#b82621;color:#fff;border:0;border-radius:12px;padding:14px 34px;font-size:16px;font-weight:900;cursor:pointer">📸 Chụp ảnh</button>' +
      '<button type="button" id="cccdCamCancel" style="margin-top:10px;background:transparent;color:#fff;border:1px solid rgba(255,255,255,.6);border-radius:12px;padding:11px 26px;font-size:14px;font-weight:700;cursor:pointer">Huỷ — đóng camera</button>' +
      '<p style="color:rgba(255,255,255,.75);font-size:12.5px;margin-top:12px;text-align:center;max-width:480px">Đưa CCCD vào khung hình, giữ máy yên và đủ sáng. Ảnh phải chụp trực tiếp bằng camera.</p>' +
    '</div>';
  document.body.appendChild(m);
  m.querySelector('#cccdCamShot').addEventListener('click', captureCccdPhoto);
  m.querySelector('#cccdCamCancel').addEventListener('click', closeCccdCamera);
  m.style.display = 'none';
  return m;
}
function _stopCccdStream() {
  if (_cccdStream) { _cccdStream.getTracks().forEach(function (t) { t.stop(); }); _cccdStream = null; }
}
async function openCccdCamera(key, prevId) {
  _cccdTarget = { key: key, prevId: prevId };
  const modal = _ensureCccdModal();
  modal.style.display = 'block';
  document.body.style.overflow = 'hidden';
  document.getElementById('cccdCamTitle').textContent = 'Chụp ' + (key === 'cccdBack' ? 'CCCD mặt sau' : 'CCCD mặt trước');
  const video = document.getElementById('cccdCamVideo');
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('no-camera-api');
    _cccdStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1600 } }, audio: false });
    video.srcObject = _cccdStream;
    await video.play().catch(function () {});
  } catch (e) {
    closeCccdCamera();
    alert('Không mở được camera. Để chụp CCCD, vui lòng dùng thiết bị có camera, cho phép trình duyệt dùng camera và mở trang qua https://crabor.asia');
  }
}
function closeCccdCamera() {
  _stopCccdStream();
  const m = document.getElementById('cccdCamModal');
  if (m) m.style.display = 'none';
  document.body.style.overflow = '';
}
function captureCccdPhoto() {
  const video = document.getElementById('cccdCamVideo');
  if (!video || !video.videoWidth || !_cccdTarget) return;
  const scale = Math.min(1, 1024 / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
  const b64 = canvas.toDataURL('image/jpeg', 0.85);
  const key = _cccdTarget.key;
  const img = document.getElementById(_cccdTarget.prevId);
  if (img) { img.src = b64; img.style.display = 'block'; }
  state.files[key] = b64;
  uploads[key] = true;
  const zone = img ? img.closest('.upload-zone') : null;
  if (zone) zone.style.outline = '2px solid #b82621';
  closeCccdCamera();
}
// Chặn mở hộp chọn tệp ở các ô CCCD (capture phase, trước mọi handler khác):
// bấm vào ô là mở camera chụp trực tiếp, hộp chọn tệp không bao giờ hiện.
document.addEventListener('click', function (e) {
  const t = e.target.closest ? e.target.closest('[data-cccd]') : null;
  if (!t) return;
  e.preventDefault();
  e.stopPropagation();
  openCccdCamera(t.getAttribute('data-cccd'), t.getAttribute('data-prev'));
}, true);

function validateStep5() {
  let ok=true;
  const required={gl:['cccdFront','cccdBack','shopFront','shopInside'],gv:['cccdFront','cccdBack','selfie'],cs:['cccdFront','cccdBack','productSample','importDoc'],sp:['cccdFront','cccdBack','selfie','vehicleImg','driverLicense','vehicleReg'],fd:['cccdFront','cccdBack','shopFront','shopInside','foodSafetyCert'],rx:['cccdFront','cccdBack','driverLicense','vehicleReg']};
  const errIds={cccdFront:'cccdFrontErr',cccdBack:'cccdBackErr',shopFront:'shopFrontErr',shopInside:'shopInsideErr',selfie:'selfieErr',productSample:'productSampleErr',importDoc:'importDocErr',vehicleImg:'vehicleImgErr',driverLicense:'driverLicenseErr',vehicleReg:'vehicleRegErr',foodSafetyCert:'foodSafetyCertErr'};
  (required[mod]||[]).forEach(key=>{const errEl=document.getElementById(errIds[key]);if(errEl){if(!uploads[key]){errEl.classList.add('show');ok=false;}else errEl.classList.remove('show');}});
  if(ok){buildSummary();goStep(6);}
}

// ══════════════════════════════════════
//  STEP 6 — SUMMARY
// ══════════════════════════════════════
function buildSummary() {
  const cfg=MODULES[mod];
  const rows=[
    ['Module',cfg.name+' '+cfg.emoji],
    ['Họ tên',(document.getElementById('lastName')?.value||'')+' '+(document.getElementById('firstName')?.value||'')],
    ['Số điện thoại',phone],
    ['Email',document.getElementById('email')?.value||'']
  ];
  if(mod!=='sp'){rows.push(['Tên cơ sở',document.getElementById('bizName')?.value||'']);rows.push(['Địa chỉ',document.getElementById('address')?.value||'']);}
  rows.push(['Quận/Huyện',document.getElementById('district')?.value||'']);
  if(mod==='sp') rows.push(['Phương tiện',state.vehicle||'']);
  rows.push([mod!=='sp'?'Hoa hồng CRABOR':'Phí hồ sơ (một lần, trọn đời)',cfg.feeAmt]);
  document.getElementById('summaryBox').innerHTML=rows.map(([k,v])=>`<div class="summary-row"><span class="key">${k}</span><span class="val">${v}</span></div>`).join('');
}

function getSelectedChips(selector) {
  return Array.from(document.querySelectorAll(selector+' .chip.on-gl,'+selector+' .chip.on-gv,'+selector+' .chip.on-cs')).map(c=>c.textContent.trim());
}

// ══════════════════════════════════════
//  SUBMIT
// ══════════════════════════════════════
// ══════════════════════════════════════
//  LEGAL POPUP + QR PAYMENT
// ══════════════════════════════════════
/* Popup pháp lý trên trang đăng ký:
   - Shipper (sp)      -> Thỏa thuận hợp tác Đối tác Giao hàng (DOCX riêng)
   - Đối tác fd/gl/gv  -> Thỏa thuận hợp tác cung cấp dịch vụ (DOCX riêng)
   - China Shop (cs)   -> giữ nguyên Bộ chính sách pháp lý v21 (chưa có thỏa thuận riêng)
   Nội dung lấy từ /agreements.js và /legal-policy.js, đều sinh từ DOCX. */
var legalDocReady = false;

var AGREEMENT_PLACEHOLDER = {
  registerId: '[số thỏa thuận]', signedDate: '[ngày/tháng/năm]',
  fullName: '[họ và tên]', idNumber: '[số định danh]', phone: '[điện thoại]',
  email: '[email]', address: '[địa chỉ]', vehicle: '[loại xe]', plate: '[biển số]',
  bankAccount: '[số tài khoản, ngân hàng]', bizName: '[tên đối tác]',
  serviceType: '[loại hình]', taxCode: '[mã số thuế]', representative: '[người đại diện]'
};

function escA(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}
function fillA(s) {
  return escA(String(s).replace(/\{\{(\w+)\}\}/g, function (_, k) {
    return AGREEMENT_PLACEHOLDER[k] || '[...]';
  }));
}
function agreementBodyHtml(rows) {
  var out = '', open = false;
  (rows || []).forEach(function (r) {
    if (r[0] === 'li') {
      if (!open) { out += '<ul class="legal-ul">'; open = true; }
      out += '<li>' + fillA(r[1]) + '</li>';
    } else {
      if (open) { out += '</ul>'; open = false; }
      out += '<p>' + fillA(r[1]) + '</p>';
    }
  });
  return out + (open ? '</ul>' : '');
}
function renderAgreementHtml(A) {
  var h = '<div class="legal-meta"><b>' + escA(A.title) + '</b></div>';
  (A.head || []).forEach(function (r) { h += '<p>' + fillA(r[1]) + '</p>'; });
  (A.sections || []).forEach(function (s) {
    h += '<h4>' + escA(s.title) + '</h4>' + agreementBodyHtml(s.body);
  });
  return h;
}
function agreementForModule() {
  var A = window.CRABOR_AGREEMENTS;
  if (!A) return null;
  if (mod === 'sp') return A.shipper || null;
  if (mod === 'fd' || mod === 'gl' || mod === 'gv') return A.partner || null;
  return null; // cs: dùng chính sách pháp lý v21
}
function updateTermsLabel() {
  var btn = document.getElementById('termsLabelBtn');
  if (!btn) return;
  btn.textContent = mod === 'sp'
    ? 'Chính sách pháp lý & Thỏa thuận hợp tác dành cho Đối tác Giao hàng'
    : 'Chính sách pháp lý & Thỏa thuận hợp tác dành cho Đối tác';
}
function sectionTitle(text, sub) {
  return '<div style="margin:20px 0 12px;padding:12px 14px;background:#FFF3F2;border-left:4px solid #B33630;border-radius:8px">' +
    '<div style="font-weight:900;color:#B33630;font-size:.95rem">' + escA(text) + '</div>' +
    (sub ? '<div style="font-size:.76rem;color:#8a6d1f;margin-top:4px">' + escA(sub) + '</div>' : '') +
    '</div>';
}
function renderLegalDoc() {
  const box = document.getElementById('legalDoc');
  if (!box) return false;
  updateTermsLabel();
  if (legalDocReady) return true;

  const R = window.CRABOR_RENDER;
  if (!R || !R.ready()) {
    box.innerHTML = R ? R.missing('điều khoản đăng ký') : '';
    return false;
  }

  // Chính sách v21 đúng đối tượng: shipper hoặc đối tác (gồm cả China Shop).
  const role = mod === 'sp' ? 'shipper' : 'partner';
  let html = sectionTitle('PHẦN 1 — CHÍNH SÁCH PHÁP LÝ CRABOR v21',
    'Vui lòng đọc kỹ trước khi tiếp tục. Đây là nghĩa vụ và quyền lợi áp dụng cho mọi đối tượng hợp tác.') +
    R.headHtml(role) + R.build(role);

  // Sau chính sách mới đến thỏa thuận hợp đồng riêng của từng vai trò.
  // China Shop chưa có thỏa thuận riêng → chỉ đọc chính sách.
  const A = agreementForModule();
  if (A) {
    html += sectionTitle('PHẦN 2 — THỎA THUẬN HỢP TÁC',
      'Đọc kỹ chính sách ở trên, sau đó đọc thỏa thuận dưới đây trước khi xác nhận.') +
      renderAgreementHtml(A);
  }

  box.innerHTML = html;
  legalDocReady = true;
  return true;
}

function openLegalPopup() {
  renderLegalDoc();

  // Reset scroll
  const content = document.getElementById('legalContent');
  content.scrollTop = 0;

  // Reset button to locked state
  const btn = document.getElementById('btnAgree');
  btn.disabled = true;
  btn.style.cssText = 'width:100%;background:#ccc;color:#fff;border:none;border-radius:50px;padding:15px;font-weight:900;font-size:1rem;cursor:not-allowed;transition:all .3s';

  // Reset locked hint
  const locked = document.getElementById('legalLocked');
  if (locked) {
    locked.style.cssText = 'text-align:center;padding:8px;background:#fff8e1;border-radius:12px;margin-bottom:10px;font-size:.82rem;color:#e67e22;font-weight:700';
    locked.innerHTML = 'Kéo xuống để đọc hết điều khoản';
  }

  // Show overlay
  document.getElementById('legalOverlay').style.display = 'flex';

  // FIX: Check immediately if content is too short to scroll → auto-enable
  setTimeout(() => {
    const needsScroll = content.scrollHeight > content.clientHeight + 30;
    if (!needsScroll) {
      enableAgreeButton();
    }
  }, 100);
}

function enableAgreeButton() {
  const btn = document.getElementById('btnAgree');
  btn.disabled = false;
  btn.style.cssText = 'width:100%;background:linear-gradient(135deg,#B33630,#8E2A24);color:#fff;border:none;border-radius:50px;padding:15px;font-weight:900;font-size:1rem;cursor:pointer;transition:all .3s;box-shadow:0 4px 20px rgba(179, 54, 48, .4)';
  const locked = document.getElementById('legalLocked');
  if (locked) {
    locked.style.cssText = 'text-align:center;padding:8px;background:#f0fff4;border-radius:12px;margin-bottom:10px;font-size:.82rem;color:#27ae60;font-weight:700';
    locked.textContent = 'Đã đọc xong — nhấn nút bên dưới để tiếp tục';
  }
}

function closeLegalPopup() {
  document.getElementById('legalOverlay').style.display = 'none';
}

function checkLegalScroll(el) {
  const total = el.scrollHeight - el.clientHeight;
  if (total <= 0) { enableAgreeButton(); return; }
  const pct = Math.round((el.scrollTop / total) * 100);
  const locked = document.getElementById('legalLocked');
  if (locked && document.getElementById('btnAgree').disabled) {
    locked.textContent = 'Đang đọc... ' + pct + '%';
  }
  if (pct >= 92 && document.getElementById('btnAgree').disabled) {
    enableAgreeButton();
  }
}

function agreeTerms() {
  closeLegalPopup();
  // Auto-check all step6 checkboxes (user agreed via popup)
  ['chkTerms','chkInfo','chkService'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.checked = true;
  });
  document.getElementById('checkErr')?.classList.remove('show');

  // mod = biến thật lưu module đang chọn (set bởi switchModule)
  if (mod === 'sp') {
    // Shipper: submit form trước, sau đó redirect sang trang thanh toán
    submitForm(true); // true = will redirect to payment
  } else {
    submitForm(false);
  }
}

// ── QR Payment ─────────────────────────




// ══════════════════════════════════════
//  TRA CỨU TÌNH TRẠNG HỒ SƠ
// ══════════════════════════════════════

// esc(): escape HTML. PHẢI khai báo ở phạm vi toàn cục — trước đây nó nằm
// trong IIFE của welcome-banner nên chỉ dùng được bên trong IIFE đó. Các
// hàm khác (lookupProfile...) gọi esc() là ReferenceError "esc is not
// defined", lỗi bị nuốt trong catch và hiện ra thành "Lỗi kết nối" dù API
// đã trả 200 OK.
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function lookupProfile() {
  const val = document.getElementById('lookupInput').value.trim();
  const resultEl = document.getElementById('lookupResult');
  if (!val) return;

  resultEl.style.display = 'block';
  resultEl.style.background = '#f8f8f8';
  resultEl.innerHTML = '<div style="text-align:center;color:#888;padding:16px">⏳ Đang tra cứu...</div>';

  try {
    const r = await fetch('/api/register/lookup?q=' + encodeURIComponent(val));
    const d = await r.json().catch(() => ({}));
    if (!d.success || !d.data) {
      resultEl.style.background = '#FBEFEE';
      // Hiện ĐÚNG lỗi server trả về. Trước đây mọi trường hợp — kể cả bị chặn
      // vì tra cứu quá nhiều — đều hiện "Không tìm thấy hồ sơ nào", khiến người
      // dùng cứ gõ lại SĐT/mã hồ sơ trong khi server đã bị rate limit.
      const msg = d.message
        || (r.status === 429 ? 'Tra cứu quá nhiều. Vui lòng thử lại sau vài phút.'
                            : 'Không tìm thấy hồ sơ nào.');
      const hint = r.status === 429 ? '' :
        '<br><span style="font-weight:400;color:#888">Kiểm tra lại SĐT hoặc mã hồ sơ.</span>';
      resultEl.innerHTML = `<div style="color:#B33630;font-weight:700;padding:12px">${esc(msg)}${hint}</div>`;
      return;
    }
    const p = d.data;
    const isShipperType = p.module === 'shipper' || p.module === 'ride_driver';
    const feePaid = p.feeStatus === 'paid';
    const feeAmt  = '200.000đ'; // Phí hồ sơ duy nhất, một lần trọn đời
    const planLbl = 'Phí hồ sơ 200.000đ · Một lần, trọn đời';

    // Màu trạng thái: pending/approved/active là TRẠNG THÁI TỐT nên phải xanh,
// rejected/suspended là xấu nên đỏ. Trước đây đợt đổi màu thương hiệu đã vô tình
// đổi #27ae60 -> #b52520 khiến "Đã duyệt" hiện màu đỏ.
const statusColors = { pending:'#f39c12', reviewing:'#3498db', approved:'#27ae60', rejected:'#e74c3c', active:'#27ae60', suspended:'#e74c3c' };
    const statusLabels = { pending:'⏳ Chờ duyệt', reviewing:'Đang xem xét', approved:'Đã duyệt', rejected:'Không đạt', active:'Hoạt động', suspended:'Tạm khóa' };
    const moduleNames  = { giat_la:'Giặt Là', giup_viec:'Giúp Việc', china_shop:'China Shop', food_partner:'Nhà hàng', shipper:'Shipper', ride_driver:'Tài xế CN' };

    const color = statusColors[p.status] || '#888';
    const label = statusLabels[p.status] || p.status;

    // ── Build payment warning for shipper/ride_driver unpaid ──
    let paymentBlock = '';
    if (isShipperType && !feePaid) {
      const payUrl = '/payment?phone=' + encodeURIComponent(p.phone) + '&id=' + encodeURIComponent(p.registerId);
      paymentBlock = `
        <div style="margin-top:12px;padding:14px;background:linear-gradient(135deg,#fff3cd,#ffe8a0);border:1.5px solid #f0c040;border-radius:12px">
          <div style="font-weight:900;font-size:.88rem;color:#b8860b;margin-bottom:6px">Chưa nộp phí hồ sơ</div>
          <div style="font-size:.8rem;color:#8b6914;margin-bottom:10px;line-height:1.5">
            Phí hồ sơ <strong>${feeAmt}</strong> — nộp <strong>một lần, trọn đời</strong>. Bao gồm thẩm định hồ sơ, đối chiếu giấy tờ, xác thực danh tính, tạo và kích hoạt tài khoản. Không phải ký quỹ, không gồm đồng phục/túi/thùng đựng đồ. Nộp sau khi hồ sơ được duyệt.
          </div>
          <a href="${payUrl}" style="display:inline-flex;align-items:center;gap:8px;background:linear-gradient(135deg,#B33630,#8E2A24);color:#fff;text-decoration:none;border-radius:50px;padding:9px 20px;font-weight:900;font-size:.82rem">
            Thanh toán phí ngay →
          </a>
        </div>`;
    } else if (isShipperType && feePaid) {
      paymentBlock = `
        <div style="margin-top:12px;padding:12px 14px;background:#f0fff4;border:1.5px solid #b2dfdb;border-radius:12px;display:flex;align-items:center;gap:10px">
          <span style="font-size:1.3rem"></span>
          <div>
            <div style="font-weight:900;font-size:.85rem;color:#712624">Đã nộp phí hồ sơ</div>
            <div style="font-size:.75rem;color:#a8221e">${feeAmt} · Một lần, trọn đời</div>
          </div>
        </div>`;
    }

    // ── Status messages ──
    let statusMsg = '';
    if (p.status === 'pending') {
      if (isShipperType && !feePaid) {
        statusMsg = '<div style="margin-top:10px;padding:10px;background:#fff8e1;border-radius:8px;font-size:.82rem;color:#888">⏳ Hồ sơ đang chờ thanh toán phí. Sẽ tự động duyệt sau khi hoàn tất.</div>';
      } else if (isShipperType && feePaid) {
        statusMsg = '<div style="margin-top:10px;padding:10px;background:#e8f5e9;border-radius:8px;font-size:.82rem;color:#27ae60">Hồ sơ đang được bot kiểm tra. Thường duyệt trong vài phút!</div>';
      } else {
        statusMsg = '<div style="margin-top:10px;padding:10px;background:#fff8e1;border-radius:8px;font-size:.82rem;color:#888">Hồ sơ đang trong hàng đợi. Bot sẽ tự động duyệt sau 1 giờ.</div>';
      }
    } else if (p.status === 'approved') {
      statusMsg = '<div style="margin-top:10px;padding:10px;background:#f0fff4;border-radius:8px;font-size:.82rem;color:#27ae60">Hồ sơ đã được duyệt! Kiểm tra SMS để nhận hướng dẫn tiếp theo.</div>';
    } else if (p.status === 'rejected') {
      statusMsg = '<div style="margin-top:10px;padding:10px;background:#FBEFEE;border-radius:8px;font-size:.82rem;color:#e74c3c">Hồ sơ không đạt yêu cầu. Vui lòng liên hệ hotline CRABOR.</div>';
    }

    resultEl.style.background = '#fff';
    resultEl.style.border = `2px solid ${color}`;
    resultEl.innerHTML = `
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:12px">
        <div style="background:${color};color:#fff;border-radius:50px;padding:6px 14px;font-weight:900;font-size:.82rem">${label}</div>
        <div style="font-weight:900;color:${color};font-family:monospace">${p.registerId || '—'}</div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:.83rem;margin-bottom:4px">
        <div><span style="color:#aaa">Họ tên:</span> <strong>${esc(p.fullName || '—')}</strong></div>
        <div><span style="color:#aaa">SĐT:</span> <strong>${esc(p.phone)}</strong></div>
        <div><span style="color:#aaa">Loại:</span> <strong>${moduleNames[p.module] || p.module}</strong></div>
        <div><span style="color:#aaa">Ngày đăng ký:</span> <strong>${new Date(p.registeredAt || p.createdAt).toLocaleDateString('vi-VN')}</strong></div>
      </div>
      ${paymentBlock}
      ${statusMsg}
    `;
  } catch(e) {
    // Ghi ra console để lần sau thấy được nguyên nhân thật. Trước đây catch nuốt
    // im lặng nên mọi lỗi đều hiện chung thành "Lỗi kết nối", không phân biệt
    // được lỗi mạng với lỗi JS.
    console.error('[lookupProfile] LOI:', e);
    resultEl.innerHTML = '<div style="color:#888;padding:12px">Lỗi kết nối. Vui lòng thử lại.</div>';
  }
}


async function submitForm(redirectToPay = false) {
  const btn=document.getElementById('btnSubmit');
  btn.disabled=true; btn.textContent='⏳ Đang xử lý...';

  // Build documents: nếu là URL dùng URL, nếu vẫn còn base64 thì gửi kèm
  const documents = {};
  Object.entries(state.files||{}).forEach(([k,v])=>{ if(v) documents[k]=v; });

  const val = (id) => document.getElementById(id)?.value || '';
  const payload={
    phone, firstName:document.getElementById('firstName')?.value,
    lastName:document.getElementById('lastName')?.value,
    email:document.getElementById('email')?.value,
    district:document.getElementById('district')?.value,
    documents,
    // Dùng để tự điền vào Thỏa thuận hợp tác trên app (không nhập lại khi ký)
    taxCode: val('taxCode'),
    representative: val('representative'),
    bankAccount: {
      bankName: val('bankName'),
      accountNo: val('bankAccountNo'),
      accountName: val('bankAccountName'),
    },
  };
  if(mod!=='sp'){
    payload.bizName=document.getElementById('bizName')?.value;
    payload.address=document.getElementById('address')?.value;
    payload.module=mod;
    if(mod==='gl'){
      payload.services=getSelectedChips('#serviceChips');
      payload.pricePerKg=val('pricePerKg');
      payload.turnaround=document.querySelector('input[name=turnaround]:checked')?.value;
      payload.bizYear=val('bizYear');
      payload.capacity=val('capacity');
      payload.openTime=val('openTime');
      payload.closeTime=val('closeTime');
    }
    // Sửa key cho khớp server: experience / skills / availableShifts
    if(mod==='gv'){
      payload.skills=getSelectedChips('#serviceChips');
      payload.availableShifts=getSelectedChips('#shiftChips');
      payload.experience=document.querySelector('input[name=exp]:checked')?.value;
      payload.maxShiftsPerWeek=val('maxShifts');
      payload.transport=document.querySelector('input[name=transport]:checked')?.value;
      payload.dob=val('dob');
    }
    // Sửa key cho khớp server: sourceType / avgOrderValue / description
    if(mod==='cs'){
      payload.categories=getSelectedChips('#serviceChips');
      payload.sourceType=document.querySelector('input[name=source]:checked')?.value;
      payload.skuCount=val('skuCount');
      payload.avgOrderValue=val('avgOrder');
      payload.shippingDays=val('shippingDays');
      payload.description=val('bizDesc');
    }
  }
  if(mod==='sp'){
    payload.dob=val('dob');
    payload.vehicle=document.querySelector('input[name=vehicle]:checked')?.value;
    payload.cleaningRegistered=document.getElementById('cleaningRegister')?.checked===true;
    payload.address=document.getElementById('address')?.value;   // trước đây bị bỏ rơi
    payload.cccd=val('idNumber');
    payload.vehiclePlate=val('plate');
  }
  if(mod==='fd'){
    payload.description=document.getElementById('description')?.value;
    payload.categories=getSelectedChips('#serviceChips');
    payload.openTime=document.getElementById('openTime')?.value;
    payload.closeTime=document.getElementById('closeTime')?.value;
    payload.priceRange=document.querySelector('input[name=priceRange]:checked')?.value;
    payload.bizYear=val('bizYear');
  }

  try {
    const endpoint = mod==='sp' ? '/api/shipper/register' : '/api/partner/register';
    // Chưa verify OTP thì server sẽ từ chối — đây là kiểm tra phía client,
    // lớp bảo mật thật vẫn nằm ở endpoint.
    if (!regPreAuthToken) {
      showToast('Vui lòng xác minh mã OTP trước khi hoàn tất đăng ký.');
      btn.disabled=false; btn.textContent='Hoàn tất đăng ký';
      document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('show'));
      if (regEmail) {
        // Còn email trong form → đưa thẳng về bước OTP, giữ nguyên dữ liệu
        document.getElementById('stepOtp').classList.add('show');
        currentStep = 3;
        renderSteps(MODULES[mod].steps, 2);
        // Bật lại nút gửi lại nếu đang đếm ngược
        const b = document.getElementById('btnOtp');
        if (b && b.disabled) { b.disabled = false; clearInterval(otpTimer); const c=document.getElementById('otpCd'); if(c) c.textContent=''; }
        const f = document.getElementById('o0'); if (f) f.focus();
      } else {
        document.getElementById('step2').classList.add('show');
        currentStep = 2;
      }
      window.scrollTo({top:0,behavior:'smooth'});
      return;
    }
    payload.preAuthToken = regPreAuthToken;

    const resp = await fetch(endpoint, {
      method:'POST', headers:{'Content-Type':'application/json'},
      body: JSON.stringify(payload)
    });
    const d = await resp.json();
    if (d.success) {
      // Upload ảnh còn tạm base64 (nếu Cloudinary fail lúc chọn) → qua server
      state.registerId = d.registerId;
      const ridLocal = d.registerId;
      const typeLocal = modToType(mod);
      // Ảnh đã nén base64 lưu trực tiếp vào MongoDB qua register, không cần upload thêm
      if (mod === 'sp') {
        // Shipper → redirect sang trang thanh toán
        const q = new URLSearchParams({ phone, id: d.registerId }).toString();
        window.location.href = 'payment.html?' + q;
      } else {
        document.getElementById('registerId').textContent = d.registerId;
        // Hiện thông báo đồng phục
        const uniformNotice = document.getElementById('uniformNotice');
        if (MODULES[mod].showUniform) uniformNotice.style.display='flex';
        else uniformNotice.style.display='none';
        document.getElementById('step6').classList.remove('show');
        document.getElementById('step7').classList.add('show');
        showToast(''+d.message);
        window.scrollTo({top:0,behavior:'smooth'});
      }
    } else {
      // Token hết hạn / không hợp lệ → đưa về bước OTP để xác minh lại,
      // giữ nguyên toàn bộ dữ liệu đã điền.
      if (d.needsOtp) {
        regPreAuthToken = '';
        btn.disabled = false; btn.textContent = 'Hoàn tất đăng ký';
        document.querySelectorAll('.step-panel').forEach(p => p.classList.remove('show'));
        document.getElementById('stepOtp').classList.add('show');
        currentStep = 3;
        renderSteps(MODULES[mod].steps, 2);
        window.scrollTo({top:0,behavior:'smooth'});
        showToast('' + (d.message || 'Phiên xác thực đã hết hạn. Vui lòng nhận lại mã OTP — dữ liệu đã điền được giữ nguyên.'));
        const f = document.getElementById('o0'); if (f) f.focus();
        return;
      }
      showToast(''+(d.message||'Đăng ký thất bại. Vui lòng thử lại.'));
      btn.disabled=false; btn.textContent='Hoàn tất đăng ký';
    }
  } catch(e) {
    showToast('Lỗi kết nối server. Vui lòng thử lại.');
    btn.disabled=false; btn.textContent='Hoàn tất đăng ký';
  }
}

// ══════════════════════════════════════
//  TOAST
// ══════════════════════════════════════
function showToast(msg, duration=3500) {
  const t=document.getElementById('toast');
  t.textContent=msg; t.classList.add('show');
  clearTimeout(t._timer);
  t._timer=setTimeout(()=>t.classList.remove('show'), duration);
}

// ══════════════════════════════════════
//  INIT
// ══════════════════════════════════════
document.addEventListener('DOMContentLoaded', ()=>{
  // Mac dinh hien welcome-screen dep, an card - chi hien card khi chon dich vu
  const ws = document.getElementById('welcomeScreen');
  const card = document.getElementById('card');
  if(ws) ws.classList.remove('hide');
  if(card) card.classList.add('hide');

  // Phí Shipper: khoản duy nhất 200.000đ (phí hồ sơ + kích hoạt app)
  const spBadge = document.getElementById('spEarlyBadge');
  if (spBadge) spBadge.textContent = '🛵 Phí hồ sơ 200.000đ · Một lần, trọn đời';

  // ── Đọc hash từ URL để auto-chọn module ──
  // Ví dụ: /register#shipper → sp, /register#partner → gl, /register#food → fd, v.v.
  const hashMap = {
    'shipper': 'sp',
    'sp':      'sp',
    'partner': 'fd',   // mặc định partner → nhà hàng (module phổ biến nhất)
    'doitac':  'gl',
    'giatla':  'gl',
    'gl':      'gl',
    'giupviec':'gv',
    'gv':      'gv',
    'dondep':  'gv',
    'china':   'cs',
    'chinashop':'cs',
    'cs':      'cs',
    'food':    'fd',
    'nhahang': 'fd',
    'fd':      'fd',
    'ride': 'sp',   // tai xe da gop vao shipper
    'rx': 'sp',   // tai xe da gop vao shipper
    'taixe': 'sp',   // tai xe da gop vao shipper
    'driver': 'sp',   // tai xe da gop vao shipper
  };

  const rawHash = window.location.hash.replace('#','').toLowerCase().trim();
  if (rawHash && hashMap[rawHash]) {
    // Truy cập thẳng: ẩn welcome, mở card rồi tự bắt đầu form với module tương ứng
    document.getElementById('welcomeScreen').classList.add('hide');
    document.getElementById('card').classList.remove('hide');
    pickService(hashMap[rawHash]);
  }
});
// -->

const CS_FEATURES = {
  payment_onetap:{emoji:'💳',title:'Thanh toán 1 chạm',sub:'MoMo, ZaloPay, VNPay sẽ tích hợp sau khi đăng ký doanh nghiệp. Hiện dùng QR SePay hoặc COD nhé!'},
  otp_sms:{emoji:'📱',title:'OTP qua SMS',sub:'Gửi OTP bằng SMS đang tích hợp. Hãy dùng OTP Email hoặc đăng nhập Google!'},
};
function showCS(f){const d=CS_FEATURES[f]||{emoji:'🚀',title:'Sắp ra mắt!',sub:'Tính năng đang phát triển.'};document.getElementById('csEmoji').textContent=d.emoji;document.getElementById('csTitle').textContent=d.title;document.getElementById('csSub').textContent=d.sub;document.getElementById('csOverlay').classList.add('show');}
function closeCS(){document.getElementById('csOverlay').classList.remove('show');}


// ── GOOGLE LOGIN ──────────────────────────────────────────────
function signInWithGoogle() {
  const clientId = "%GOOGLE_CLIENT_ID%";
  if (!clientId || clientId === "%GOOGLE_CLIENT_ID%") {
    // Dev mode: chưa có Google Client ID
    showToast && showToast("Google Login chưa cấu hình — dùng Form hoặc Email OTP nhé!");
    return;
  }
  const params = new URLSearchParams({
    client_id:    clientId,
    redirect_uri: location.origin + "/auth/google/callback",
    response_type:"token id_token",
    scope:        "openid email profile",
    nonce:        Math.random().toString(36),
  });
  window._googleAuthWin = window.open(
    "https://accounts.google.com/o/oauth2/v2/auth?" + params,
    "google_auth", "width=500,height=600"
  );
}
// Receive token from popup
window.addEventListener("message", async (e) => {
  if (e.origin !== window.location.origin) return;
  if (e.data?.type !== "google_token") return;
  try {
    const r = await fetch("/api/auth/google", {
      method:"POST", headers:{"Content-Type":"application/json"},
      body: JSON.stringify({ idToken: e.data.idToken })
    });
    const d = await r.json();
    if (d.success) {
      currentUser = d.user;
      if (typeof showToast === "function") showToast("Đăng nhập thành công!");
      if (typeof openApp === "function") openApp();
      else location.reload();
    } else {
      alert("" + d.message);
    }
  } catch(err) { alert("Lỗi kết nối"); }
});




(function(){
  const ICONS = { dark:'', light:'', 'glass-dark':'', 'glass-light':'' };
  const THEMES = ['dark','light','glass-dark','glass-light'];
  let _panelOpen = false;

  function themeApply(t) {
    const html = document.documentElement;
    THEMES.forEach(th => html.classList.remove('theme-' + th));
    html.classList.add('theme-' + t);
    const _ti=document.getElementById('themeIcon'); if(_ti) _ti.textContent = ICONS[t] || '';
    document.querySelectorAll('.theme-opt').forEach(el => {
      el.classList.toggle('active', el.dataset.theme === t);
    });
    localStorage.setItem('crabor_theme', t);
  }

  window.themeSet = function(t) {
    themeApply(t);
    // Update active state on inline buttons
    document.querySelectorAll('.sth-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.theme === t);
    });
    // Close panel if open
    if (typeof _panelOpen !== 'undefined') _panelOpen = false;
    const panel = document.getElementById('themeSwitcherPanel');
    if (panel) panel.classList.remove('open');
  };

  window.themeTogglePanel = function() {
    // Panel removed - theme now in settings
  };

  // Close panel on outside click
  document.addEventListener('click', function(e) {
    if(_panelOpen && !e.target.closest('#themeSwitcherPanel')) {
      _panelOpen = false;
      document.getElementById('themeSwitcherPanel').classList.remove('open');
    }
  });

  // Init from localStorage
  const saved = localStorage.getItem('crabor_theme') || 'dark';
  themeApply(saved);
})();




// ── EMAIL OTP TOGGLE ─────────────────────────────────────────
let _otpVia = localStorage.getItem('crabor_otp_via') || 'phone';

function switchOtpTab(via, btn) {
  _otpVia = via;
  localStorage.setItem('crabor_otp_via', via);
  document.querySelectorAll('.otp-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.via === via));
  document.querySelectorAll('.email-field').forEach(el => el.classList.toggle('show', via==='email'));
  document.querySelectorAll('.phone-field').forEach(el => el.classList.toggle('hide', via==='email'));
}

// ── Init tab state on load ──
document.addEventListener('DOMContentLoaded', () => {
  setTimeout(() => {
    const savedVia = localStorage.getItem('crabor_otp_via') || 'phone';
    const btn = document.querySelector('.otp-tab-btn[data-via="'+savedVia+'"]');
    if (btn) switchOtpTab(savedVia, btn);
  }, 100);
});



(function () {
  var wrap = document.querySelector('.welcome-banner-wrap');
  var track = document.getElementById('welcomeBannerTrack');
  if (!wrap || !track) return;

  // esc() và safeUrl() dùng chung ở phạm vi toàn cục (khai báo gần lookupProfile)
  // Chỉ nhận http/https. Đường dẫn nằm trong DB do admin ghi, không tin được.
  function safeUrl(u) {
    u = String(u || '').trim();
    return /^https?:\/\//i.test(u) ? u : '';
  }

  function card(b) {
    var img = safeUrl(b.imageUrl);
    var url = safeUrl(b.ctaLink) || '/';
    var art = img
      ? '<img class="wb-card-img ' + esc(b.category || 'promo') + '" src="' + esc(img) + '" alt="' + esc(b.title || '') + '" loading="lazy">'
      : '<div class="wb-card-img ' + esc(b.category || 'promo') + '" style="display:flex;align-items:center;justify-content:center;font-size:2rem">' + esc(b.emoji || '\u{1F980}') + '</div>';
    return '<a class="wb-card" href="' + esc(url) + '" data-id="' + esc(b._id || '') + '" target="_blank" rel="noopener">'
         + art
         + '<div class="wb-card-body">'
         + '<div class="wb-card-title">' + esc(b.title || '') + '</div>'
         + (b.subtitle ? '<div class="wb-card-sub">' + esc(b.subtitle) + '</div>' : '')
         + '</div></a>';
  }

  // Trang này đăng ký ĐỐI TÁC và SHIPPER, không phải khách — nên lấy banner
  // của partner + shipper. Gọi song song rồi gộp, có khử trùng theo _id vì
  // cùng một banner có thể được nhắm cho cả hai nhóm.
  function getBanners(app) {
    return fetch('/api/banners?app=' + app + '&category=promo',
                 { headers: { 'Accept': 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : { data: [] }; })
      .catch(function () { return { data: [] }; });
  }

  Promise.all([getBanners('partner'), getBanners('shipper')])
    .then(function (res) {
      var list = [];
      var seen = {};
      res.forEach(function (j) {
        ((j && j.data) || []).forEach(function (b) {
          if (!b || b.active === false || !b.title) return;
          var id = b._id || b.title;
          if (seen[id]) return;
          seen[id] = 1;
          list.push(b);
        });
      });
      if (!list.length) { wrap.style.display = 'none'; return; }

      var html = list.map(card).join('');
      track.innerHTML = html + html;   // 2 lần để nối vòng liên tục
      wrap.style.display = '';

      track.addEventListener('click', function (e) {
        var a = e.target.closest('.wb-card');
        if (!a || !a.dataset.id) return;
        // Bộ đếm lượt bấm; thất bại thì thôi, không chặn người dùng đi tiếp
        fetch('/api/banners/' + encodeURIComponent(a.dataset.id) + '/click', { method: 'POST' })
          .catch(function () {});
      });
    })
    .catch(function () { wrap.style.display = 'none'; });   // API lỗi thì ẩn dải
})();
