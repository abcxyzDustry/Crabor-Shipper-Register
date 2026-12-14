# DEPLOY NOTE — Tối ưu băng thông + Web App khách hàng (chờ Render reset)

> ⚠️ **KHÔNG push lên `main` cho tới khi Render reset băng thông.**
> Render service `srv-d6ohmidm5p6s73db7890` đang **suspend do hết băng thông** — dự kiến reset sau ~26h kể từ 2026-09-29 (ngày mai).
> Push lúc này sẽ trigger auto-deploy webhook nhưng deploy fail/treo khi service suspend.

## Commit cần push (đã commit LOCAL, chưa push)

| Repo | Commit | Nội dung |
|---|---|---|
| `Crabor-Shipper-Register` | **`d146740`** (HEAD, chuỗi: `0e938ea` → `781cd57` → `d146740`) | ① Gzip compression + cache static 1d + socket websocket-first + nén ảnh `public/` 45MB → 12MB + bỏ video 2.6MB ② **Customer Web App** (Vite+React PC-first) tại `customer-web/`, build ra `public/customer-web/` |
| `customer-app` | **`5cee197`** | Giảm poll: OrderTracking 10s→20s, HomeScreen live check 10s→15s |

## Khi Render đã reset băng thông (thao tác thủ công / xác nhận của user)

```bash
# 1. Backend → auto-deploy qua webhook GitHub→Render
cd /c/Users/Admin/Downloads/gg/Crabor-Shipper-Register
git push origin main          # đẩy chuỗi d146740 (gồm 3 commit)

# 2. Verify deploy live
render deploys list srv-d6ohmidm5p6s73db7890   # commit d146740 status live
curl -sI -H "Accept-Encoding: gzip" https://crabor-shipper-register.onrender.com/api/health
# → kỳ vọng: Content-Encoding: gzip, HTTP 200
# Web app: https://crabor-shipper-register.onrender.com/customer-web/#/

# 3. Customer app
cd /c/Users/Admin/Downloads/gg/customer-app
git push origin main          # commit 5cee197
```

## Web App khách hàng (mới)

- **URL**: `/customer-web/` (hash router `#/` — không cần fallback server)
- **Màn hình**: Home (banner/dịch vụ/quán nổi bật) · Đồ ăn (list + menu + giỏ) · Checkout · Giặt là · Dọn nhà (chọn giờ) · Xe (estimate/book) · Đơn của tôi (merge 3 loại, poll 20s) · Ví (số dư/topup QR/voucher/loyalty/BNPL) · Đăng nhập (email/SĐT/OTP) · Hồ sơ + địa chỉ
- **Auth**: server trả cookie `connect.sid` trong **body JSON** (không qua Set-Cookie header) → `src/api.js` tự lưu `document.cookie` sau mỗi response có `cookie` field.
- **Bảo trì**: source ở `customer-web/` (`npm run build` đổ vào `public/customer-web/`); bản build đã commit để Render không cần build command.
- **Đã verify local**: build sạch (220KB JS, gzip 68KB), SPA serve 200, API `/api/food-partners`, `/api/banners?app=customer`, auth register→login→me→đặt đơn→orders/my→wallet qua curl.

## Backup / Rollback

- Ảnh gốc trước nén: `public_backup_20260929_235824/` (ngoài git, .gitignore đã chặn).
- Script nén: `scripts/compress-assets.js`.
- Nếu production lỗi sau deploy: `git revert d146740` rồi push (sau khi reset) hoặc dùng Render CLI deploy lại commit cũ `889a9c5`.

## Kết quả đo lường (local, trước khi push)

- `public/`: 45MB → **12MB** (trước web app); + `public/customer-web/` ~220KB
- `GET /` với gzip: **27KB** (từ 115KB, giảm ~76%)
- Ảnh `cleaning-card.webp`: **150KB** (từ 1.4MB), `food-card.webp`: **205KB** (từ 1.8MB)
- Cache header: `Cache-Control: public, max-age=86400`
- `/api/health` local: 200 OK
