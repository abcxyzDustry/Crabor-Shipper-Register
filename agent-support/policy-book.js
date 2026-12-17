'use strict';
/**
 * POLICY BOOK - Căn cứ pháp lý + bộ luật quyết định của Support Agent.
 *
 * Nguồn (không sửa tay, sinh lại từ DOCX):
 *   public/agreements.js  -> window.CRABOR_AGREEMENTS.partner  (Thỏa thuận hợp tác Đối tác)
 *   public/legal-policy.js -> window.CRABOR_LEGAL               (Chính sách nền tảng)
 *
 * Nguyên tắc: mọi quyết định tự động đều phải trích dẫn được điều khoản.
 * Nếu không tìm được căn cứ, agent KHÔNG tự quyết, chuyển admin (escalate).
 */

// ─────────────────────────────────────────────────────────────
// 1. TRÍCH ĐIỀU KHOẢN (nguyên văn, dùng để in vào thông báo)
// ─────────────────────────────────────────────────────────────
const CLAUSES = {
  // Thỏa thuận hợp tác Đối tác
  'DT-1.1': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 1.1',
    text: 'Bên A là chủ quản nền tảng thương mại điện tử trung gian, cung cấp công nghệ để kết nối Người dùng với Đối tác. Bên A không trực tiếp bán hàng, chế biến thực phẩm, giặt là hay thực hiện dịch vụ dọn nhà, và không giữ hay sở hữu hàng hóa, đồ dùng của Người dùng.',
  },
  'DT-1.2': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 1.2',
    text: 'Bên B là bên độc lập, tự chịu trách nhiệm kinh doanh, tự quyết định giá bán, thời gian cung ứng và cách thức thực hiện dịch vụ của mình trong khuôn khổ Thỏa thuận này và pháp luật.',
  },
  'DT-3.1': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 3.1',
    text: 'Cung cấp thông tin hàng hóa, dịch vụ đầy đủ, chính xác, trung thực trên nền tảng: mô tả, giá (đã gồm thuế nếu có), thời gian hoàn thành, điều kiện đổi trả, loại đồ hoặc dịch vụ không nhận.',
  },
  'DT-3.2': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 3.2',
    text: 'Chịu trách nhiệm chính về chất lượng, an toàn và tính hợp pháp của hàng hóa, dịch vụ mình cung cấp, kể cả các thiệt hại phát sinh do lỗi của Bên B hoặc người làm việc cho Bên B.',
  },
  'DT-3.3': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 3.3',
    text: 'Thực hiện đơn đã xác nhận đúng mô tả; thông báo kịp thời cho Người dùng và Bên A khi không thể thực hiện.',
  },
  'DT-3.4': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 3.4',
    text: 'Hợp tác xử lý khiếu nại của Người dùng, cung cấp thông tin, hình ảnh, chứng từ cần thiết cho Bên A trong thời hạn Bên A yêu cầu hợp lý (không quá 03 ngày làm việc, trừ trường hợp phức tạp).',
  },
  'DT-6.1': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 6.1',
    text: 'Việc hủy đơn, hoàn tiền thực hiện theo Chính sách nền tảng. Khoản hoàn tiền cho Người dùng được hoàn về đúng phương thức thanh toán ban đầu (không hoàn vào số dư hay điểm trong ứng dụng).',
  },
  'DT-6.2': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 6.2',
    text: 'Khi đơn bị hủy hoặc hoàn tiền do lỗi của Bên B (đơn không thực hiện, sai mô tả, chất lượng kém, hư hỏng, thất lạc), Bên B không được nhận phần doanh thu tương ứng và chịu chi phí hoàn tiền liên quan.',
  },
  'DT-6.3': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 6.3',
    text: 'Khiếu nại của Người dùng được tiếp nhận trong vòng 03 ngày làm việc kể từ khi sự việc phát sinh hoặc kể từ khi Người dùng biết hoặc phải biết. Bên A xác nhận trong 24 giờ và xử lý trong 3 đến 7 ngày làm việc, thông báo gia hạn nếu phức tạp.',
  },
  'DT-6.4': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 6.4',
    text: 'Bên A đối chiếu bằng chứng (ảnh xác minh, lịch sử đơn, trao đổi trong ứng dụng) và ra quyết định điều phối. Bên B có quyền phản hồi, cung cấp bằng chứng trước khi quyết định có hiệu lực, trừ trường hợp cần xử lý ngay để bảo vệ Người dùng.',
  },
  'DT-7.1': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 7.1',
    text: 'Bên B chịu trách nhiệm bồi thường cho Người dùng đối với thiệt hại do lỗi của Bên B hoặc người làm việc cho Bên B gây ra. Bên A không chịu trách nhiệm đối với các thiệt hại này, trừ trường hợp có lỗi của Bên A hoặc pháp luật quy định.',
  },
  'DT-7.2': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 7.2',
    text: 'Trường hợp Bên A đã hoàn tiền, bồi thường hoặc thực hiện nghĩa vụ trước Người dùng, cơ quan có thẩm quyền do lỗi của Bên B, Bên B bồi hoàn cho Bên A toàn bộ khoản đã chi, các chi phí hợp lý có chứng từ, trong thời hạn 10 ngày làm việc kể từ khi nhận bảng kê kèm bằng chứng.',
  },
  'DT-7.3': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 7.3',
    text: 'Bên A có quyền khấu trừ khoản bồi hoàn nêu trên và khoản phạt vi phạm theo Điều 6.5 vào khoản tiền chưa chi trả cho Bên B, sau khi đã đối soát, gửi bảng kê và thông báo cho Bên B. Phần chưa khấu trừ hết, Bên B thanh toán bổ sung.',
  },
  'DT-9.1': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 9.1',
    text: 'Ăn uống, thực phẩm: Bên B duy trì giấy chứng nhận đủ điều kiện an toàn thực phẩm, chế biến, bảo quản, đóng gói và niêm phong đồ ăn bảo đảm vệ sinh; chịu trách nhiệm về chất lượng, an toàn của đồ ăn tại thời điểm giao cho Đối tác Giao hàng.',
  },
  'DT-9.2': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 9.2',
    text: 'Giặt là: Bên B kiểm đếm, phân loại, gắn nhãn đồ theo từng đơn; đối chiếu số lượng và tình trạng với ảnh Đối tác Giao hàng chụp khi lấy đồ; chịu trách nhiệm về đồ trong thời gian đồ ở tiệm, bao gồm mất, hư hỏng, nhầm lẫn do lỗi của Bên B. Đối tác Giao hàng chỉ chịu trách nhiệm trong thời gian vận chuyển theo Chính sách nền tảng.',
  },
  'DT-9.3': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 9.3',
    text: 'Dọn dẹp nhà cửa, giúp việc: Bên B thực hiện đúng gói, đúng lịch và đúng phạm vi mô tả mà Người dùng đã chọn; báo ngay sự cố cho Bên A; không giữ, sử dụng hay mang đi tài sản của Người dùng.',
  },
  'DT-11.1': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 11.1',
    text: 'Bên A có quyền cảnh báo, hạn chế tính năng, tạm ngưng hoặc khóa tài khoản theo mức độ vi phạm, thông báo lý do cho Bên B.',
  },
  'DT-6.5': {
    doc: 'Thỏa thuận hợp tác Đối tác',
    ref: 'Điều 6.5',
    text: 'Gian dối khi giải quyết khiếu nại: Bên B cố ý cung cấp ảnh, chứng từ, tin nhắn hoặc đánh giá giả hoặc đã chỉnh sửa, khai sai sự thật về việc đã thực hiện đơn, về tình trạng hàng hóa/dịch vụ, hoặc che giấu, xóa bỏ bằng chứng liên quan đến khiếu nại. Sau khi được thông báo kèm lý do, bằng chứng và có 03 ngày làm việc để phản hồi, nếu vẫn xác định có gian dối thì Bên B chịu khoản phạt vi phạm bằng 8% giá trị đơn hàng bị khiếu nại (gồm tiền hàng và phí giao hàng) cho mỗi lần vi phạm; Bên A được khấu trừ theo Điều 7.3. Đây là khoản phạt vi phạm hợp đồng do hai bên thỏa thuận, không phải xử phạt vi phạm hành chính; khoản phạt này không loại trừ quyền yêu cầu bồi hoàn theo Điều 7.2 và các biện pháp tại Điều 11.',
  },
  'DT-7.4': {
    doc: 'Thỏa thuận hợp tác Đối tác giao hàng (Shipper)',
    ref: 'Điều 7.4',
    text: 'Gian dối khi giải quyết khiếu nại: Bên B cố ý cung cấp bằng chứng giả hoặc đã chỉnh sửa (ảnh, tin nhắn, dữ liệu định vị, xác nhận giao hàng), báo cáo sai sự thật về việc đã giao, đã liên hệ Người dùng hoặc tình trạng đơn hàng, hoặc che giấu, xóa bỏ bằng chứng liên quan đến khiếu nại. Sau khi được thông báo kèm lý do, bằng chứng và có 03 ngày làm việc để phản hồi, nếu vẫn xác định có gian dối thì Bên B chịu khoản phạt vi phạm bằng 8% giá trị đơn hàng bị khiếu nại (gồm tiền hàng và phí giao hàng) cho mỗi lần vi phạm; Bên A được khấu trừ vào thu nhập chưa quyết toán theo Điều 4.4, phần chưa khấu trừ hết Bên B thanh toán bổ sung. Đây là khoản phạt vi phạm hợp đồng do hai bên thỏa thuận, không phải xử phạt vi phạm hành chính; khoản phạt này không loại trừ quyền yêu cầu bồi hoàn theo Điều 6.3 và các biện pháp tại Điều 7.1, Điều 8.2.',
  },
  'PL-IX-3': {
    doc: 'Chính sách nền tảng, Phần IX',
    ref: 'Xử lý vi phạm, gian dối khi giải quyết khiếu nại (Đối tác/shipper)',
    text: 'Đối tác Giao hàng và Đối tác bị xác định cố ý cung cấp bằng chứng giả hoặc đã chỉnh sửa, báo cáo sai sự thật hoặc che giấu, xóa bằng chứng liên quan đến khiếu nại thì, sau khi được thông báo lý do, bằng chứng và có 03 ngày làm việc để phản hồi, bị phạt vi phạm hợp đồng bằng 8% giá trị đơn hàng bị khiếu nại (gồm tiền hàng và phí giao hàng) cho mỗi lần vi phạm. Khoản phạt được khấu trừ vào thu nhập hoặc tiền chưa chi trả, áp dụng trong phạm vi pháp luật cho phép, không phải xử phạt vi phạm hành chính và không loại trừ các biện pháp xử lý khác tại Phần này. Đối tác có quyền khiếu nại quyết định theo Phần VII.',
  },
  'PL-IX-4': {
    doc: 'Chính sách nền tảng, Phần IX',
    ref: 'Xử lý vi phạm, gian dối khi giải quyết khiếu nại (Người dùng)',
    text: 'Người dùng khiếu nại sai sự thật, cung cấp bằng chứng giả hoặc đã chỉnh sửa, hoặc khai không nhận được hàng/dịch vụ trong khi đã nhận bị xác định có bằng chứng thì sau khi được thông báo và có 03 ngày làm việc giải trình, CRABOR khóa tính năng thanh toán tiền mặt (COD) của Người dùng trong thời hạn tương xứng với mức độ vi phạm, được thông báo cụ thể cho Người dùng. CRABOR vẫn tiếp nhận, xử lý khiếu nại và bảo đảm quyền lợi của Người dùng theo quy định pháp luật; Người dùng có quyền khiếu nại quyết định theo Phần VII.',
  },
  // Chính sách nền tảng
  'PL-VII-1': {
    doc: 'Chính sách nền tảng, Phần VII',
    ref: 'Giải quyết khiếu nại, Quy trình',
    text: 'Khiếu nại gửi trong vòng 03 ngày làm việc kể từ khi phát sinh sự việc, kèm bằng chứng (hình ảnh, lịch sử đơn, trao đổi trong ứng dụng); khiếu nại gửi sau thời hạn này vẫn được tiếp nhận xem xét nếu có lý do chính đáng. CRABOR xác nhận tiếp nhận trong 24 giờ và xử lý trong 3 đến 7 ngày làm việc.',
  },
  'PL-VIII-1': {
    doc: 'Chính sách nền tảng, Phần VIII',
    ref: 'Chính sách hoàn tiền, Trường hợp được hoàn tiền',
    text: 'Đơn bị hủy do lỗi hệ thống CRABOR; Đối tác xác nhận không thể cung cấp dịch vụ; Đối tác Giao hàng không thể hoàn thành đơn và không có người thay thế trong thời gian hợp lý; Hàng hóa/dịch vụ không đúng mô tả, thiếu, sai, hư hỏng hoặc không bảo đảm chất lượng, an toàn có bằng chứng.',
  },
  'PL-VIII-2': {
    doc: 'Chính sách nền tảng, Phần VIII',
    ref: 'Chính sách hoàn tiền, Trường hợp không hoàn tiền',
    text: 'Đối tác Giao hàng đã hoàn tất giao hàng thành công và hàng hóa/dịch vụ đúng mô tả, đúng chất lượng.',
  },
  'PL-VIII-3': {
    doc: 'Chính sách nền tảng, Phần VIII',
    ref: 'Chính sách hoàn tiền, Hình thức và thời gian',
    text: 'Hoàn về đúng phương thức thanh toán ban đầu của Người dùng, tức là về Ví MoMo thông qua chức năng hoàn tiền của MoMo, không hoàn vào số dư hoặc điểm lưu trong ứng dụng; xử lý trong 5 đến 10 ngày làm việc tùy đơn vị thanh toán. Đơn hàng thanh toán tiền mặt (COD) chưa phát sinh thanh toán trực tuyến nên không có khoản hoàn tiền.',
  },
  'PL-IX-1': {
    doc: 'Chính sách nền tảng, Phần IX',
    ref: 'Xử lý vi phạm và khóa tài khoản',
    text: 'Áp dụng nguyên tắc: thông báo lý do, cho phép giải trình (trừ trường hợp khẩn cấp/gian lận rõ ràng có bằng chứng), áp dụng biện pháp tương xứng mức độ vi phạm (cảnh cáo, hạn chế chức năng, tạm khóa, khóa vĩnh viễn).',
  },
  'PL-IX-2': {
    doc: 'Chính sách nền tảng, Phần IX',
    ref: 'Xử lý vi phạm, nguyên tắc mức độ',
    text: 'Áp dụng nguyên tắc xử lý theo mức độ: nhắc nhở, cảnh cáo bằng văn bản, tạm ngưng có thời hạn, chấm dứt hợp tác. Đối với vi phạm nghiêm trọng (gian lận, vi phạm an toàn thực phẩm gây hậu quả), CRABOR có thể tạm ngưng ngay để bảo vệ người dùng, đồng thời thông báo lý do bằng văn bản cho Đối tác trong vòng 03 ngày làm việc.',
  },
  'PL-CLEAN-1': {
    doc: 'Chính sách nền tảng, Đối tác Giúp việc',
    ref: 'Đặt lịch, hủy lịch và không có mặt (no-show)',
    text: 'Trường hợp Đối tác Giúp việc không thể đến đúng hẹn, CRABOR hỗ trợ tìm Đối tác thay thế hoặc xử lý hoàn tiền theo Phần VIII.',
  },
  'PL-CLEAN-2': {
    doc: 'Chính sách nền tảng, Đối tác Giúp việc',
    ref: 'Bồi thường thiệt hại tài sản',
    text: 'Trường hợp có thiệt hại tài sản của Người dùng phát sinh do lỗi trực tiếp, có bằng chứng cụ thể (hình ảnh trước/sau, ghi nhận qua ứng dụng) của Đối tác Giúp việc trong quá trình thực hiện dịch vụ, CRABOR tiếp nhận khiếu nại và phối hợp xác minh theo quy trình tại Phần VII để xem xét mức bồi thường phù hợp.',
  },
  'PL-LAUNDRY-1': {
    doc: 'Chính sách nền tảng, Dịch vụ Giặt là',
    ref: 'Trách nhiệm và bồi thường',
    text: 'Đối tác Tiệm giặt là chịu trách nhiệm chính về chất lượng giặt, về việc mất, hư hỏng hoặc nhầm lẫn đồ do lỗi của tiệm trong thời gian đồ ở tiệm; Đối tác Giao hàng chịu trách nhiệm đối với thiệt hại phát sinh do lỗi trực tiếp có bằng chứng trong thời gian vận chuyển; trường hợp thiệt hại có căn cứ, mức bồi thường được xem xét theo giá trị thực tế hợp lý của đồ.',
  },
  'PL-LAUNDRY-2': {
    doc: 'Chính sách nền tảng, Dịch vụ Giặt là',
    ref: 'Khiếu nại',
    text: 'Người dùng khiếu nại trong vòng 03 ngày làm việc kể từ khi nhận lại đồ, hoặc kể từ khi biết hoặc phải biết về thiệt hại, kèm ảnh/bằng chứng; CRABOR tiếp nhận, đối chiếu ảnh xác minh ở từng công đoạn và điều phối giữa các bên theo Phần VII.',
  },
};

// ─────────────────────────────────────────────────────────────
// 2. LOẠI KHIẾU NẠI THEO TỪNG DỊCH VỤ
//    severity: low | medium | high | critical
//    base: cơ sở tính tiền hoàn ("goods" = giá món/dịch vụ, "order" = tổng đã trả)
// ─────────────────────────────────────────────────────────────
const ISSUES = {
  // ── Đồ ăn ──
  food_safety: {
    module: 'food', severity: 'critical', base: 'order', refundPercent: 100,
    liable: 'partner', penalty: 'suspend_review', autoApply: true,
    citations: ['DT-3.2', 'DT-9.1', 'DT-6.2', 'PL-VIII-1', 'PL-IX-2'],
    customer: 'CRABOR xin lỗi vì trải nghiệm này. Đơn của bạn được hoàn toàn bộ vì sản phẩm không bảo đảm an toàn, đúng theo Điều 3.2 và Điều 9.1 Thỏa thuận hợp tác Đối tác cùng Chính sách hoàn tiền (Phần VIII). Bộ phận an toàn thực phẩm của CRABOR sẽ làm việc với quán và tạm ngưng nhận đơn của quán trong thời gian xác minh.',
    partner: 'CRABOR ghi nhận khiếu nại an toàn thực phẩm trên đơn {orderId}. Theo Điều 3.2 và Điều 9.1, quán chịu trách nhiệm về chất lượng và an toàn đồ ăn tại thời điểm giao cho shipper. CRABOR đã hoàn tiền cho khách và tạm ngưng nhận đơn của quán để xác minh theo Phần IX Chính sách nền tảng.',
  },
  food_missing_item: {
    module: 'food', severity: 'high', base: 'goods', refundPercent: 100,
    liable: 'partner', penalty: 'warning', autoApply: true, needEvidence: true,
    citations: ['DT-3.1', 'DT-3.3', 'DT-6.2', 'PL-VIII-1'],
    customer: 'CRABOR đã xác minh đơn thiếu món và hoàn lại đúng giá trị phần món bị thiếu. Căn cứ Điều 3.3 và Điều 6.2 Thỏa thuận hợp tác Đối tác cùng Chính sách hoàn tiền (Phần VIII).',
    partner: 'Đơn {orderId} bị khách phản ánh thiếu món. Theo Điều 3.3 (thực hiện đơn đúng mô tả) và Điều 6.2, quán chịu phần doanh thu tương ứng của món thiếu. Số tiền {amount} sẽ được khấu trừ theo Điều 7.3.',
  },
  food_wrong_item: {
    module: 'food', severity: 'high', base: 'goods', refundPercent: 100,
    liable: 'partner', penalty: 'warning', autoApply: true, needEvidence: true,
    citations: ['DT-3.1', 'DT-3.3', 'DT-6.2', 'PL-VIII-1'],
    customer: 'CRABOR đã xác minh đơn giao sai món và hoàn lại giá trị phần món sai. Căn cứ Điều 3.3 và Điều 6.2 Thỏa thuận hợp tác Đối tác.',
    partner: 'Đơn {orderId} giao sai món so với mô tả trên ứng dụng. Theo Điều 3.1 và Điều 3.3, quán chịu phần doanh thu tương ứng. Số tiền {amount} được khấu trừ theo Điều 7.3.',
  },
  food_damaged: {
    module: 'food', severity: 'high', base: 'goods', refundPercent: 100,
    liable: 'undetermined', penalty: 'warning', autoApply: false,
    needEvidence: true,
    citations: ['DT-3.2', 'DT-6.2', 'DT-6.4', 'PL-VIII-1'],
    customer: 'CRABOR đã tiếp nhận ảnh hư hỏng và đang đối chiếu với ảnh đóng gói của quán cùng ảnh giao hàng của shipper theo Điều 6.4. Bạn sẽ nhận kết quả trong tối đa 24 giờ.',
    partner: 'Đơn {orderId} bị phản ánh hư hỏng/đổ vỡ. CRABOR đang đối chiếu ảnh đóng gói và ảnh giao hàng. Theo Điều 6.4, quán có 24 giờ để gửi bằng chứng trước khi quyết định có hiệu lực.',
  },
  food_cold: {
    module: 'food', severity: 'medium', base: 'goods', refundPercent: 40,
    liable: 'undetermined', penalty: 'reminder', autoApply: false, needEvidence: true,
    citations: ['DT-3.2', 'DT-6.2', 'PL-VIII-1'],
    customer: 'CRABOR ghi nhận đồ ăn không còn nóng khi tới. Đơn của bạn được hỗ trợ 40% giá trị món theo Điều 6.2 (chất lượng không bảo đảm) và Chính sách hoàn tiền Phần VIII.',
    partner: 'Đơn {orderId} bị phản ánh đồ nguội khi tới. CRABOR đang xác định mốc thời gian chuẩn bị và giao hàng để quy trách nhiệm theo Điều 6.4.',
  },
  food_late: {
    module: 'food', severity: 'medium', base: 'none', refundPercent: 0,
    liable: 'undetermined', penalty: 'reminder', autoApply: false,
    citations: ['DT-1.2', 'DT-6.4', 'PL-VIII-2'],
    customer: 'CRABOR đã ghi nhận đơn giao muộn và xin lỗi bạn. Chính sách nền tảng chưa quy định hoàn tiền riêng cho việc giao muộn, nên CRABOR ghi nhận cảnh báo với bên gây chậm và theo dõi đền bù phù hợp nếu đồ ăn cũng bị ảnh hưởng chất lượng.',
    partner: 'Đơn {orderId} giao muộn hơn cam kết. CRABOR đang đối chiếu mốc thời gian xác nhận đơn và thời điểm shipper lấy hàng để xác định bên gây chậm theo Điều 1.2 và Điều 6.4.',
  },
  food_not_received: {
    module: 'food', severity: 'critical', base: 'order', refundPercent: 100,
    liable: 'undetermined', penalty: 'warning', autoApply: true,
    citations: ['PL-VIII-1', 'DT-6.2', 'DT-7.1'],
    customer: 'CRABOR xác nhận đơn chưa được giao tới bạn và hoàn toàn bộ giá trị đơn theo Chính sách hoàn tiền Phần VIII. CRABOR đang xác minh trách nhiệm giữa quán và shipper.',
    partner: 'Đơn {orderId} được ghi nhận là chưa giao tới khách. CRABOR đang đối chiếu ảnh giao hàng và định vị shipper; quán được giữ nguyên doanh thu cho tới khi có kết luận theo Điều 6.4.',
  },
  food_partner_cannot_fulfill: {
    module: 'food', severity: 'high', base: 'order', refundPercent: 100,
    liable: 'partner', penalty: 'reminder', autoApply: true,
    citations: ['DT-3.3', 'PL-VIII-1'],
    customer: 'Quán không thể thực hiện đơn của bạn. CRABOR đã hoàn toàn bộ giá trị đơn theo Chính sách hoàn tiền Phần VIII.',
    partner: 'CRABOR ghi nhận quán không thể thực hiện đơn {orderId}. Theo Điều 3.3, quán cần thông báo kịp thời để CRABOR điều phối; đơn được hoàn cho khách và không ghi nhận doanh thu.',
  },
  shipper_attitude: {
    module: 'food', severity: 'high', base: 'none', refundPercent: 0,
    liable: 'shipper', penalty: 'warning', autoApply: false,
    citations: ['PL-IX-1', 'PL-IX-2', 'DT-6.4'],
    customer: 'CRABOR xin lỗi về trải nghiệm với shipper và đã ghi nhận cảnh cáo theo Phần IX Chính sách nền tảng. Bạn không phải trả thêm khoản nào cho sự việc này.',
    partner: 'CRABOR ghi nhận phản ánh liên quan shipper trên đơn {orderId}. Quán không bị ảnh hưởng trong trường hợp này.',
  },
  shipper_late: {
    module: 'food', severity: 'medium', base: 'none', refundPercent: 0,
    liable: 'shipper', penalty: 'reminder', autoApply: true,
    citations: ['PL-IX-1', 'DT-6.4'],
    customer: 'CRABOR đã ghi nhận shipper giao chậm và nhắc nhở tài khoản này theo Phần IX Chính sách nền tảng. Cảm ơn bạn đã báo.',
    partner: 'CRABOR xác định đơn {orderId} chậm ở khâu giao hàng, không phải khâu chuẩn bị của quán. Quán không bị trừ doanh thu.',
  },
  // ── Giặt là ──
  laundry_lost_at_shop: {
    module: 'laundry', severity: 'high', base: 'compensation', refundPercent: 100,
    liable: 'partner', penalty: 'warning', autoApply: false,
    needEvidence: true, needItemValue: true,
    citations: ['DT-9.2', 'PL-LAUNDRY-1', 'DT-7.1'],
    customer: 'CRABOR đã ghi nhận việc mất đồ tại tiệm. Theo Điều 9.2 Thỏa thuận hợp tác Đối tác và chính sách Giặt là, tiệm chịu trách nhiệm với đồ trong thời gian đồ ở tiệm. CRABOR đang xác định giá trị thực tế hợp lý của món đồ để bồi thường.',
    partner: 'Đơn {orderId}: khách báo mất đồ trong thời gian đồ ở tiệm. Theo Điều 9.2, tiệm chịu trách nhiệm về mất, hư hỏng, nhầm lẫn do lỗi của tiệm. Vui lòng gửi ảnh kiểm đếm và biên bản nhận đồ trong 24 giờ theo Điều 6.4.',
  },
  laundry_lost_in_transit: {
    module: 'laundry', severity: 'high', base: 'compensation', refundPercent: 100,
    liable: 'shipper', penalty: 'warning', autoApply: false,
    needEvidence: true, needItemValue: true,
    citations: ['DT-9.2', 'PL-LAUNDRY-1'],
    customer: 'CRABOR đã ghi nhận việc mất đồ trong lúc vận chuyển. Theo chính sách Giặt là, shipper chịu trách nhiệm với thiệt hại có bằng chứng trong thời gian vận chuyển. CRABOR đang xác minh ảnh giao nhận để bồi thường cho bạn.',
    partner: 'Đơn {orderId}: khách báo mất đồ trong lúc vận chuyển, không phải trong thời gian đồ ở tiệm. Theo Điều 9.2, tiệm không chịu phần này.',
  },
  laundry_damaged: {
    module: 'laundry', severity: 'high', base: 'compensation', refundPercent: 100,
    liable: 'partner', penalty: 'warning', autoApply: false,
    needEvidence: true, needItemValue: true,
    citations: ['DT-9.2', 'PL-LAUNDRY-1', 'PL-LAUNDRY-2'],
    customer: 'CRABOR đã ghi nhận đồ bị hư hỏng sau giặt. Theo Điều 9.2 và chính sách Giặt là, mức bồi thường được xem xét theo giá trị thực tế hợp lý của đồ. CRABOR đang đối chiếu ảnh trước và sau giặt.',
    partner: 'Đơn {orderId}: khách báo đồ hư hỏng sau giặt. Theo Điều 9.2, tiệm chịu trách nhiệm trong thời gian đồ ở tiệm. Vui lòng gửi ảnh đối chiếu trong 24 giờ theo Điều 6.4.',
  },
  laundry_wrong_items: {
    module: 'laundry', severity: 'high', base: 'goods', refundPercent: 100,
    liable: 'partner', penalty: 'warning', autoApply: true,
    citations: ['DT-9.2', 'DT-6.2'],
    customer: 'CRABOR đã ghi nhận việc nhầm lẫn đồ giữa các đơn. Tiệm có trách nhiệm kiểm đếm và gắn nhãn theo Điều 9.2; CRABOR đang điều phối trả lại đồ và hoàn phần phí tương ứng.',
    partner: 'Đơn {orderId} bị nhầm đồ. Theo Điều 9.2, tiệm có trách nhiệm kiểm đếm, phân loại, gắn nhãn theo từng đơn. Vui lòng phối hợp trả đồ trong 24 giờ.',
  },
  laundry_late: {
    module: 'laundry', severity: 'medium', base: 'goods', refundPercent: 30,
    liable: 'partner', penalty: 'reminder', autoApply: false,
    citations: ['DT-1.2', 'DT-6.2', 'PL-LAUNDRY-2'],
    customer: 'CRABOR ghi nhận đơn giặt trả muộn hơn thời gian công bố. Bạn được hỗ trợ 30% phí dịch vụ theo Điều 6.2 (chất lượng dịch vụ không đúng cam kết).',
    partner: 'Đơn {orderId} trả muộn hơn thời gian hoàn thành đã công bố. CRABOR đang đối chiếu mốc thời gian nhận đồ và trả đồ theo Điều 6.4.',
  },
  // ── Dọn nhà / giúp việc ──
  cleaning_noshow: {
    module: 'cleaning', severity: 'high', base: 'order', refundPercent: 100,
    liable: 'shipper', penalty: 'warning', autoApply: true,
    citations: ['PL-CLEAN-1', 'PL-VIII-1', 'PL-IX-1'],
    customer: 'Người làm không thể đến đúng hẹn. Theo chính sách dịch vụ Giúp việc, CRABOR ưu tiên tìm người thay thế hoặc hoàn toàn bộ phí buổi này cho bạn.',
    partner: 'Buổi dọn {orderId}: khách báo bạn không có mặt đúng hẹn. Theo chính sách Giúp việc, CRABOR đã hoàn phí cho khách và ghi nhận cảnh cáo theo Phần IX. Vui lòng phản hồi trong 24 giờ nếu có bằng chứng khác.',
  },
  cleaning_incomplete: {
    module: 'cleaning', severity: 'medium', base: 'goods', refundPercent: 40,
    liable: 'shipper', penalty: 'warning', autoApply: false, needEvidence: true,
    citations: ['DT-9.3', 'DT-6.2', 'PL-VIII-1'],
    customer: 'CRABOR ghi nhận buổi dọn chưa đúng phạm vi gói bạn đã chọn. Bạn được hỗ trợ 40% phí buổi dọn theo Điều 9.3 và Điều 6.2.',
    partner: 'Buổi dọn {orderId}: khách phản ánh chưa đúng phạm vi gói. Theo Điều 9.3, bạn thực hiện đúng gói và đúng phạm vi đã chọn. Vui lòng gửi phản hồi trong 24 giờ theo Điều 6.4.',
  },
  cleaning_property_damage: {
    module: 'cleaning', severity: 'critical', base: 'compensation', refundPercent: 0,
    liable: 'shipper', penalty: 'suspend_review', autoApply: false,
    needEvidence: true, needItemValue: true,
    citations: ['PL-CLEAN-2', 'DT-7.1', 'PL-IX-2'],
    customer: 'CRABOR đã tiếp nhận phản ánh thiệt hại tài sản và đang phối hợp xác minh theo Phần VII, đối chiếu ảnh trước và sau buổi dọn để xem xét mức bồi thường phù hợp.',
    partner: 'Buổi dọn {orderId}: khách báo thiệt hại tài sản. Theo chính sách Giúp việc, CRABOR phối hợp xác minh bằng chứng trước khi kết luận. Bạn có 24 giờ để gửi giải trình theo Điều 6.4.',
  },
  cleaning_theft: {
    module: 'cleaning', severity: 'critical', base: 'none', refundPercent: 0,
    liable: 'shipper', penalty: 'suspend_review', autoApply: false,
    escalateAlways: true, needEvidence: true,
    citations: ['DT-9.3', 'PL-IX-2', 'PL-CLEAN-2'],
    customer: 'CRABOR đã tiếp nhận phản ánh rất nghiêm trọng và chuyển ngay cho bộ phận an toàn. Theo Điều 9.3, người làm không được giữ hoặc mang đi tài sản của khách. CRABOR sẽ liên hệ bạn trong thời gian sớm nhất.',
    partner: 'Buổi dọn {orderId}: khách báo mất tài sản. Tài khoản của bạn bị tạm ngưng nhận đơn trong thời gian xác minh theo Phần IX. Vui lòng gửi giải trình trong 24 giờ.',
  },
};

// ─────────────────────────────────────────────────────────────
// 3. TỪ KHÓA PHÂN LOẠI (tiếng Việt, không dấu + có dấu)
// ─────────────────────────────────────────────────────────────
const KEYWORDS = {
  food_safety: [
    'thiu', 'ôi thiu', 'ôi', 'hôi', 'thối', 'mốc', 'nấm mốc', 'ngộ độc', 'đau bụng', 'tiêu chảy',
    'dị vật', 'con gián', 'con ruồi', 'tóc', 'sạn', 'nhựa', 'kim loại', 'sống', 'chưa chín', 'tái sống',
    'không an toàn', 'mất vệ sinh', 'bi hong', 'thiu thoi', 'ngo doc', 'di vat', 'con gian', 'moc',
  ],
  food_missing_item: [
    'thiếu', 'thieu', 'không có món', 'khong co mon', 'mất món', 'mat mon', 'thiếu món', 'thieu mon',
    'không đủ', 'khong du', 'ít hơn', 'it hon', 'thiếu 1', 'thieu 1', 'không thấy món', 'khong thay mon',
  ],
  food_wrong_item: [
    'sai món', 'sai mon', 'giao sai', 'nhầm món', 'nham mon', 'không phải món', 'khong phai mon',
    'đặt món khác', 'dat mon khac', 'sai đơn', 'sai don',
  ],
  food_damaged: [
    'hỏng', 'hong', 'vỡ', 'rách', 'rach', 'móp', 'mop', 'bẹp', 'bep',
    'bị đổ', 'bi do', 'đổ nước', 'do nuoc', 'tràn', 'tran',
    'bao bì hỏng', 'bao bi hong', 'chảy nước', 'chay nuoc', 'hư hỏng', 'hu hong', 'bị vỡ', 'bi vo',
  ],
  food_cold: [
    'nguội', 'nguội lạnh', 'nguoi lanh', 'không nóng', 'khong nong', 'đá tan', 'da tan',
    'do nguoi', 'đồ nguội', 'bi lanh', 'bị lạnh',
  ],
  food_late: [
    'muộn', 'chậm', 'trễ', 'giao lâu', 'giao lau', 'đợi lâu', 'doi lau',
    'quá giờ', 'qua gio', 'giao muon', 'giao cham', 'giao tre', 'di muon', 'tre gio',
    '1 tiếng', '2 tiếng', 'mot tieng', 'hai tieng',
  ],
  food_not_received: [
    'chưa nhận', 'chua nhan', 'không nhận được', 'khong nhan duoc', 'không thấy giao', 'khong thay giao',
    'báo đã giao', 'bao da giao', 'không tới', 'khong toi', 'mất đơn', 'mat don', 'giao sai địa chỉ',
  ],
  food_partner_cannot_fulfill: [
    'quán đóng', 'quan dong', 'hết hàng', 'het hang', 'quán không nhận', 'quan khong nhan',
    'không có hàng', 'khong co hang', 'quán báo huỷ', 'quan bao huy',
  ],
  shipper_attitude: [
    'thái độ', 'thai do', 'nói khó', 'noi kho', 'chửi', 'chui', 'quát', 'quat', 'đe dọa', 'de doa',
    'xúc phạm', 'xuc pham', 'không nghe máy', 'khong nghe may', 'cộc', 'coc lố', 'hỗn', 'hon',
  ],
  shipper_late: [
    'shipper muộn', 'shipper chậm', 'tài xế chậm', 'tai xe cham', 'shipper đi lâu', 'shipper vòng vèo',
  ],
  laundry_lost_at_shop: [
    'mất đồ', 'mat do', 'thiếu đồ', 'thieu do', 'mất áo', 'mat ao', 'mất quần', 'mat quan',
    'không thấy đồ', 'khong thay do', 'thất lạc', 'that lac',
  ],
  laundry_lost_in_transit: [
    'shipper làm mất', 'shipper lam mat', 'mất trên đường', 'mat tren duong', 'rơi đồ', 'roi do',
  ],
  laundry_damaged: [
    'hư đồ', 'hu do', 'rách', 'rach', 'phai màu', 'phai mau', 'co rút', 'co rut', 'hỏng đồ', 'hong do',
    'ố vàng', 'o vay', 'bạc màu', 'bac mau', 'cháy quần áo', 'mất màu', 'mat mau',
  ],
  laundry_wrong_items: [
    'nhầm đồ', 'nham do', 'đồ người khác', 'do nguoi khac', 'tráo đồ', 'trao do', 'không phải đồ của tôi',
  ],
  laundry_late: [
    'giặt lâu', 'giat lau', 'trả muộn', 'tra muon', 'quá hạn giặt', 'qua han giat', 'chưa trả đồ', 'chua tra do',
  ],
  cleaning_noshow: [
    'không đến', 'khong den', 'không thấy ai', 'khong thay ai', 'không có mặt', 'khong co mat',
    'bùng', 'không tới dọn', 'khong toi don',
  ],
  cleaning_incomplete: [
    'dọn chưa sạch', 'don chua sach', 'chưa xong', 'chua xong', 'làm qua loa', 'lam qua loa',
    'không đúng phạm vi', 'khong dung pham vi', 'thiếu việc', 'thieu viec', 'bỏ việc', 'bo viec',
  ],
  cleaning_property_damage: [
    'làm hỏng', 'lam hong', 'làm vỡ', 'lam vo', 'làm trầy', 'lam tray', 'hỏng tài sản', 'hong tai san',
    'vỡ đồ', 'vo do', 'làm đổ', 'lam do',
  ],
  cleaning_theft: [
    'mất tài sản', 'mat tai san', 'mất tiền', 'mat tien', 'mất vàng', 'mat vang', 'mất trang sức',
    'trộm', 'trom', 'lấy đồ', 'lay do', 'mang đi', 'mang di',
  ],
};

const MODULE_KEYWORDS = {
  laundry: ['giặt là', 'giat la', 'tiệm giặt', 'tiem giat', 'đồ giặt', 'do giat', 'giặt', 'giat'],
  cleaning: ['dọn nhà', 'don nha', 'giúp việc', 'giup viec', 'dọn dẹp', 'don dep', 'buổi dọn', 'buoi don', 'người làm', 'nguoi lam'],
  food: ['đồ ăn', 'do an', 'món', 'mon', 'quán', 'quan', 'ship đồ ăn', 'giao đồ ăn'],
};

// Tên tiếng Việt của từng loại khiếu nại (dùng trong thông báo cho đối tác/khách)
const ISSUE_LABELS = {
  food_safety: 'đồ ăn không bảo đảm an toàn',
  food_missing_item: 'giao thiếu món',
  food_wrong_item: 'giao sai món',
  food_damaged: 'hàng bị hư hỏng, đổ vỡ',
  food_cold: 'đồ ăn không còn nóng',
  food_late: 'giao muộn',
  food_not_received: 'chưa nhận được hàng',
  food_partner_cannot_fulfill: 'quán không thực hiện được đơn',
  shipper_attitude: 'thái độ của shipper',
  shipper_late: 'shipper giao chậm',
  laundry_lost_at_shop: 'mất đồ tại tiệm giặt là',
  laundry_lost_in_transit: 'mất đồ trong lúc vận chuyển',
  laundry_damaged: 'đồ bị hư hỏng sau giặt',
  laundry_wrong_items: 'nhầm lẫn đồ giữa các đơn',
  laundry_late: 'trả đồ muộn',
  cleaning_noshow: 'người làm không đến đúng hẹn',
  cleaning_incomplete: 'chưa hoàn thành đúng phạm vi gói',
  cleaning_property_damage: 'thiệt hại tài sản trong buổi dọn',
  cleaning_theft: 'mất tài sản trong buổi dọn',
};

module.exports = { CLAUSES, ISSUES, KEYWORDS, MODULE_KEYWORDS, ISSUE_LABELS };
