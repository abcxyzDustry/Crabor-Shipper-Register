# Nhận email `support@crabor.asia` và chuyển tiếp về hộp admin

## Trạng thái hiện tại (đã làm trên server / Resend)
- Domain `crabor.asia` đã verified trên Resend, **capabilities.receiving = enabled**.
- Webhook Resend đã tạo:
  - Endpoint: `https://crabor.asia/api/webhooks/resend-inbound`
  - Event: `email.received`
  - Trạng thái: `enabled`
  - Signing secret lưu trong `.env` (`RESEND_INBOUND_WEBHOOK_SECRET`, không commit).
- Server có route `POST /api/webhooks/resend-inbound`: nhận sự kiện, gọi Resend API lấy nội dung thật, gửi tiếp về `SUPPORT_FORWARD_TO` (mặc định `djthewolf9@gmail.com`) với `reply_to` là người gửi.

## VIỆC CÒN LẠI: thêm bản ghi MX trong Cloudflare DNS
Vào Cloudflare → Domain `crabor.asia` → DNS → Add record:

| Trường | Giá trị |
|---|---|
| Type | `MX` |
| Name | `@` (root domain) |
| Mail server | `receive-apne1.forge.rmta.net` |
| Priority | `10` |
| TTL | Auto |

Sau khi lưu, quay lại Resend Dashboard → Domains → `crabor.asia` → Receiving → bấm **"I've added the record"** và đợi bản ghi MX chuyển sang `verified`.

⚠️ Không thêm MX cho `crabor.vn` — domain đó không dùng để nhận thư. Nếu vẫn thấy `support@crabor.vn` ở landing/admin, đổi sang `support@crabor.asia`.

## Kiểm tra sau khi MX verified
```powershell
Resolve-DnsName -Name crabor.asia -Type MX -Server 8.8.8.8
# kỳ vọng: receive-apne1.forge.rmta.net, preference 10
```
Gửi thử một email tới `support@crabor.asia` → thư phải xuất hiện trong hộp `djthewolf9@gmail.com` với tiêu đề `[Support@crabor.asia] ...`.

## Luồng xử lý
```
Người dùng reply về support@crabor.asia
   ↓ (MX trỏ tới Resend)
Resend nhận thư → POST /api/webhooks/resend-inbound
   ↓
Server gọi GET https://api.resend.com/emails/receiving/{email_id} → lấy text/html
   ↓
Server gửi tiếp qua Resend → djthewolf9@gmail.com (reply_to = người gửi)
```
