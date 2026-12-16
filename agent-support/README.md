# CRABOR Support Agent

Backend tự động xử lý khiếu nại của khách cho nền tảng CRABOR.

**Ai quyết định:** chính Superagent (Claude) đọc hồ sơ rồi quyết định, dựa trực tiếp
trên Thỏa thuận hợp tác Đối tác và Chính sách nền tảng trong repo. Backend chỉ làm ba
việc: dựng hồ sơ kèm điều khoản, kẹp quyết định lại theo trần tiền và luật, rồi thi
hành (hoàn tiền, khấu trừ đối tác, ghi vi phạm, push app đối tác).

**Coco AI / Groq không tham gia xử lý khiếu nại.** Coco chỉ còn là chatbot. Luồng cũ
`POST /api/support/order` trước đây để Coco phán quyết và tự cảnh cáo tài khoản, nay
đã chuyển hẳn sang Support Agent.

Căn cứ pháp lý được lấy trực tiếp từ hai file có sẵn, không chép tay lại:

| Nguồn | Nội dung dùng |
|---|---|
| `public/agreements.js` (`window.CRABOR_AGREEMENTS.partner`) | Thỏa thuận hợp tác Đối tác: Điều 1, 3, 6, 7, 9, 11 |
| `public/legal-policy.js` (`window.CRABOR_LEGAL`) | Chính sách nền tảng: Phần VII (khiếu nại), VIII (hoàn tiền), IX (vi phạm), Giặt là, Giúp việc |

## 1. Cài đặt (một dòng)

Trong `server.js`, ngay sau khối `require('./server-coco-patch')`:

```js
require('./agent-support')(app, io, {
  mongoose,
  models: {
    Order, LaundryOrder, CleaningOrder, User, Shipper,
    FoodPartner, GiatLa, GiupViec, ChinaShop, SupportTicket,
  },
  notifyUser, walletCredit, walletDebit,
});
```

Repo này đã gắn sẵn dòng trên. Không cần sửa gì khác trong `server.js`.

Thêm biến môi trường (xem `.env.example`):

```
# Bộ quyết định: agent (Claude) là mặc định
SUPPORT_DECIDER=agent
SUPERAGENT_API_URL=https://api.base44.com/api/agents/<agent_id>
SUPERAGENT_API_KEY=<khóa API trong mục Developer / API Docs của agent>
SUPERAGENT_CONVERSATION_ID=default
SUPERAGENT_TIMEOUT_MS=45000
SUPPORT_AGENT_FALLBACK=1

# Khóa cho cron/agent nội bộ gọi /api/agent/support/*
AGENT_API_KEY=<khóa riêng, dùng chung với /api/csa/*>
SUPPORT_TICK_MINUTES=10
```

Muốn chạy hoàn toàn offline (test, demo) thì đặt `SUPPORT_DECIDER=engine`: bộ luật nội
bộ quyết định, vẫn trích dẫn đúng điều khoản.

Xem agent quyết định gì trong 4 tình huống mẫu (không cần cài gì thêm):

```bash
node agent-support/demo.js
```

Chạy test (không cần MongoDB):

```bash
node --test agent-support/tests/     # 55 test
npm run test:agent
```

Test tích hợp với MongoDB thật cần thêm `npm i -D mongodb-memory-server` (tự tải
binary lần đầu); thiếu gói này thì nhóm test đó tự bỏ qua.

## 2. Luồng xử lý

```
Khách gửi khiếu nại (app: POST /api/support/cases)
        |
        v
[1] Tra đơn  ->  kiểm tra chủ đơn, hạn 3 ngày làm việc, chống trùng
        |
        v
[2] Phân loại (classify.js): 18 loại khiếu nại theo 3 dịch vụ
        |   bắt cờ leo thang: ngộ độc, mất tài sản, đe dọa, pháp lý, dị ứng
        v
[3] Agent quyết định (agent-bridge.js -> Superagent/Claude):
        |   hồ sơ gồm khiếu nại, dữ liệu đơn, nguyên văn điều khoản, trần tiền
        |   agent trả JSON: bên chịu trách nhiệm, số tiền, mức vi phạm, trích dẫn
        v
[3b] Chốt an toàn (validate-decision.js): kẹp tiền theo trần và giá trị đơn,
        |   loại điều khoản không tồn tại, hạ mức tạm ngưng nếu thiếu bằng chứng,
        |   chỉ cho tự thi hành khi đủ điều kiện. Agent lỗi thì bộ luật nội bộ
        |   (engine.js) tiếp quản, hồ sơ không bị mất.
        v
[4] Lưu case + ghi event (audit) + tạo SupportTicket để admin thấy ở màn hình cũ
        |
        v
[5] Push tới app đối tác (notifyUser -> Expo push + socket + Notification)
        |
        +--> Đủ căn cứ  -> áp dụng ngay: hoàn khách, khấu trừ đối tác, xử lý vi phạm
        |
        +--> Thiếu dữ kiện -> mở cửa sổ 24h cho đối tác gửi bằng chứng (Điều 6.4)
        |        - đối tác phản hồi -> chuyển admin
        |        - hết 24h im lặng -> quyết định có hiệu lực
        |
        +--> Vượt ngưỡng tiền / ngoài hạn / chưa rõ bên lỗi -> chờ admin duyệt
```

## 3. Bảng ánh xạ điều khoản (rút gọn)

| Loại khiếu nại | Bên chịu | Xử lý tự động | Căn cứ |
|---|---|---|---|
| Đồ ăn thiu, ôi, dị vật, mất an toàn | Đối tác | Hoàn 100%, đề xuất tạm ngưng | Điều 3.2, 9.1, 6.2; PL VIII, IX |
| Thiếu món | Đối tác | Hoàn đúng giá món thiếu (cần ảnh nếu muốn áp dụng ngay) | Điều 3.1, 3.3, 6.2 |
| Sai món | Đối tác | Hoàn đúng giá món sai | Điều 3.1, 3.3, 6.2 |
| Hư hỏng, đổ vỡ | Chưa xác định | Chờ ảnh hai chiều, chuyển admin | Điều 6.4 |
| Đồ nguội | Chưa xác định | Hỗ trợ 40% giá trị món, chờ đối chiếu | Điều 3.2, 6.2 |
| Giao muộn | Bên gây chậm | Không hoàn tiền, cảnh báo đúng bên | Điều 1.2, 6.4; PL VIII (không hoàn) |
| Chưa nhận được hàng | Chưa xác định | Hoàn 100%, xác minh ảnh giao + GPS | PL VIII, Điều 7.1 |
| Quán không thực hiện được đơn | Đối tác | Hoàn 100% | Điều 3.3; PL VIII |
| Thái độ shipper | Shipper | Cảnh cáo, không hoàn tiền | PL IX |
| Giặt là: mất đồ tại tiệm | Đối tác | Bồi thường theo giá trị thực tế, trần 10 lần phí dịch vụ, chờ ảnh | Điều 9.2; PL Giặt là |
| Giặt là: mất đồ khi vận chuyển | Shipper | Bồi thường, tiệm không chịu | Điều 9.2 |
| Giặt là: hư, phai màu, co rút | Đối tác | Bồi thường theo giá trị, cần ảnh trước/sau | Điều 9.2; PL Giặt là |
| Giặt là: nhầm/tráo đồ | Đối tác | Hoàn phí phần tương ứng | Điều 9.2 |
| Giặt là: trả muộn | Đối tác | Hỗ trợ 30% phí dịch vụ | Điều 1.2, 6.2 |
| Dọn nhà: không đến | Người làm | Hoàn 100% buổi, cảnh cáo | PL Giúp việc (no-show), PL VIII |
| Dọn nhà: chưa đúng phạm vi | Người làm | Hỗ trợ 40% | Điều 9.3, 6.2 |
| Dọn nhà: hỏng tài sản | Người làm | Bồi thường, cần ảnh, chuyển người | PL Giúp việc (bồi thường) |
| Dọn nhà: mất tài sản | Người làm | Tạm ngưng ngay, chuyển người, không tự hoàn | Điều 9.3; PL IX |

Toàn bộ câu chữ và trích dẫn nằm ở `policy-book.js`. Muốn đổi mức hỗ trợ, sửa
`refundPercent` của loại khiếu nại tương ứng, mọi nơi khác tự theo.

## 4. Đường tiền

- **Hoàn khách**: đơn trả bằng ví CRABOR thì cộng ví ngay; đơn MoMo, PayOS, SePay,
  chuyển khoản thì tạo lệnh hoàn `SupportRefund` (trạng thái `pending_transfer`) để
  kế toán chuyển về đúng phương thức ban đầu theo Phần VIII; đơn COD chưa thu tiền
  thì không có khoản hoàn, chỉ ghi nhận trách nhiệm đối tác.
- **Khấu trừ đối tác** (Điều 6.2, 7.2, 7.3): Điều 7.2 quy định đối tác bồi hoàn sau
  khi CRABOR đã chi tiền cho khách, nên chỉ trừ ví ngay khi khoản hoàn đã vào ví khách
  hoặc khi không phát sinh khoản hoàn (COD chưa thu tiền). Trường hợp hoàn qua MoMo
  hay chuyển khoản thì tạo `PartnerDeduction` trạng thái `pending` để cấn vào bảng kê
  đối soát kế tiếp. Ví không đủ cũng đi đường `pending`.
- **Xử lý vi phạm**: nhắc nhở, cảnh cáo, tạm ngưng 24h (tự mở lại), tạm ngưng chờ
  xác minh. Đề xuất tạm ngưng chỉ được áp dụng khi có bằng chứng hoặc tái phạm từ 5
  lần trong 30 ngày; nếu thiếu bằng chứng thì tự hạ xuống cảnh cáo và chuyển admin.

## 5. Chốt an toàn

1. Không có điều khoản tương ứng thì không tự quyết, chuyển admin.
2. Thiếu bằng chứng mà quy định yêu cầu bằng chứng thì mở cửa sổ 24h cho đối tác.
3. Số tiền vượt ngưỡng tự quyết (`SUPPORT_AUTO_MAX_*`) thì chờ admin duyệt.
4. Mỗi đơn tối đa 2 case, mỗi đơn chỉ 1 case đang mở.
5. Mọi bước ghi `SupportCaseEvent`, đối soát được từng đồng.
6. Các cụm từ nguy hiểm (ngộ độc, mất tài sản, đe dọa, pháp lý, dị ứng) luôn bị đẩy
   lên người thật, không tự trả lời.

## 6. API

Khách (cookie session):

| Method | Path | Việc |
|---|---|---|
| POST | `/api/support/cases` | Gửi khiếu nại `{ orderId, text, evidenceUrls, claimedItemValue }` |
| GET | `/api/support/cases/my` | Danh sách case của mình |

Đối tác (cookie session `partnerId`/`shipperId`):

| Method | Path | Việc |
|---|---|---|
| GET | `/api/partner/support/cases` | Hộp khiếu nại của đối tác |
| POST | `/api/partner/support/cases/:id/respond` | Gửi giải trình, ảnh bằng chứng |

Agent, cron, admin (header `x-agent-key: $AGENT_API_KEY`):

| Method | Path | Việc |
|---|---|---|
| POST | `/api/agent/support/cases` | Tạo case từ kênh khác (CSKH, email, hotline) |
| GET | `/api/agent/support/cases` | Danh sách, lọc theo `status`, `module`, `issueType`, `orderId` |
| GET | `/api/agent/support/cases/:id` | Chi tiết một case |
| POST | `/api/agent/support/cases/:id/decide` | `{ action: approve\|reject\|modify, note, refundAmount }` |
| POST | `/api/agent/support/cases/:id/respond` | Ghi nhận phản hồi đối tác |
| POST | `/api/agent/support/tick` | Quét hết hạn phản hồi, quá SLA, mở lại tạm ngưng |
| GET | `/api/agent/support/stats` | Số case đang mở, chờ đối tác, chờ duyệt, đã xử lý |

Push gửi tới app đối tác qua `notifyUser` với `type: 'support_case'`, `ref` là
`caseId`, `refModule` là `food`/`laundry`/`cleaning`. App đối tác chỉ cần bắt
`type === 'support_case'` là mở màn hình khiếu nại tương ứng.

Cron nội bộ tự chạy `tick` mỗi `SUPPORT_TICK_MINUTES` phút. Nếu chạy nhiều instance
thì đặt `SUPPORT_TICK_MINUTES=0` trên các instance phụ và để một nơi gọi
`POST /api/agent/support/tick`.

## 7. Cấu trúc file

```
agent-support/
  index.js        điểm cài đặt (app, io, deps) + cron
  policy-book.js  điều khoản gốc + bộ luật quyết định + từ khóa phân loại
  classify.js     phân loại khiếu nại, bắt cờ leo thang
  agent-bridge.js dựng hồ sơ + gọi Superagent API, bóc JSON quyết định
  validate-decision.js chốt an toàn cho quyết định của agent
  engine.js       bộ luật nội bộ: dựng khung, dự phòng, hàm thuần không I/O
  service.js      luồng nghiệp vụ: tạo case, áp dụng, phản hồi, duyệt, tick
  repos.js        cầu nối MongoDB/server.js
  routes.js       API
  models.js       SupportCase, SupportCaseEvent, SupportRefund, PartnerDeduction
  demo.js         chạy thử 4 tình huống và in quyết định, sổ ví, push
  tests/          policy, service, http, install (không cần DB) + mongo (tích hợp thật)
```

## 8. Việc còn lại (cần quyết định của chủ nền tảng)

1. **Hoàn tiền MoMo tự động**: hiện tạo lệnh hoàn chờ kế toán vì repo chưa có API
   hoàn tiền MoMo. Có API rồi thì thay nhánh `original_method` trong
   `service.applyDecision`.
2. **Giao diện app đối tác**: API đã có, cần thêm màn hình "Khiếu nại" trong
   `public/partner-app` để đối tác bấm xem và gửi ảnh.
3. **Ngưỡng tiền**: mặc định 150.000đ (đồ ăn), 200.000đ (giặt là, dọn nhà). Nên
   chỉnh theo khẩu vị rủi ro thực tế.
4. **Khóa Superagent**: cần dán `SUPERAGENT_API_URL` và `SUPERAGENT_API_KEY` vào
   `.env` của server thì agent mới quyết định thay bộ luật nội bộ. Thiếu khóa thì hệ
   thống tự chạy bằng bộ luật nội bộ và ghi rõ trong log.
