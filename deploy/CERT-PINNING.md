# Certificate pinning cho 3 app CRABOR

## Vì sao tài liệu này tồn tại (và vì sao CHƯA BẬT)

Yêu cầu ban đầu: "làm tính năng chống lộ API". Certificate pinning **không**
chống decompile — nó chặn việc bị **chặn giữa đường** (MITM): chủ quan, proxy
Charles/Burp có CA trong máy, WiFi độc hại. Kẻ tấn công đọc được cookie phiên
(`connect.sid`) rồi mạo danh nạn nhân.

Tài liệu này **chưa được bật** vì hai lý do kỹ thuật nghiêm trọng:

1. **Sai pin = app mất mạng hoàn toàn, mọi người dùng, vĩnh viễn** cho tới khi
   đẩy bản vá mới. Không có cách gỡ pin từ xa.
2. **Cloudflare cấp chứng thư ECDSA lẫn RSA tuỳ client.** Chứng thư đo được
   ngày 2026-10-07 là **ECDSA** (`sha256ECDSA`). Một thiết bị Android có thể
   nhận chứng thư RSA cho cùng tên miền. Nếu chỉ ghim kiểu đang có, thiết bị
   nhận kiểu kia sẽ **không kết nối được**.

Ngoài ra, repo này không có `npm` và chưa sinh thư mục `android/`, nên **không
thể build để kiểm chứng pin trước khi phát hành**. Bật pin mà chưa kiểm thử
trên máy thật là đánh cược bằng sự ổn định của app.

## Pin đã đo được

Chạy lại để lấy pin mới (bắt buộc trước mỗi lần phát hành):

```
powershell -ExecutionPolicy Bypass -File deploy\get-cert-pins.ps1
```

Kết quả 2026-10-07:

```
Subject : CN=crabor.asia
Issuer  : CN=WE1, O=Google Trust Services, C=US
Valid   : 2026-09-06 -> 2026-12-05
Algo    : sha256ECDSA
PIN     : sha256/qYTeRVAraMADKUal2TKSKYsegmP2qthI6/z8P5VoMlQ=
```

## Đặc biệt: KHÔNG điền pin dự phong bịa

`network_security_config.xml` **không yêu cầu** phải có pin dự phòng. Nhưng
nếu chỉ ghim leaf và Cloudflare đổi chứng thư thì app chết.

Nếu muốn dùng pin dự phòng cho CA, phải lấy SPKI SHA-256 **thật** của:

- Cloudflare Inc ECC CA-3 (dự phòng cho chuỗi ECDSA)
- Cloudflare Inc RSA CA-1 (dự phòng cho chuỗi RSA)

Lấy từ: <https://developers.cloudflare.com/ssl/reference/cloudflare-certificates/>

**Đừng** bỏ pin ứng cứu từ đâu đó vào. Một pin sai ở đây làm app chết ngay.

## Cách bật (chỉ làm khi đã kiểm thử trên máy thật)

Mỗi app (`customer-app`, `shipper-app`, `partner-app`):

1. Tạo `network_security_config.android.xml` ở gốc app, dán nội dung trong
   file `network-security-config.android.xml.template` cùng thư mục này.

2. Thêm vào `app.json`:

```json
{
  "expo": {
    "plugins": [
      ["expo-build-properties", {
        "android": { "networkSecurityConfig": "./network_security_config.android.xml" }
      }]
    ]
  }
}
```

`expo-build-properties` đã có sẵn trong `node_modules` của cả 3 app.

3. Build lại bằng EAS (`eas build`), **không** phải Expo Go — Expo Go bỏ qua
   cấu hình native.

4. **Bắt buộc kiểm thử trên máy thật** trước khi phát hành:
   - Mở app khi có mạng → phải tải được
   - Tắt rồi bật mạng → phải tải lại được
   - Kết nối vào proxy có CA riêng → phải **thất bại** (đó là mục tiêu)
   - Đổi SIM sang mạng khác (4G ↔ WiFi) → vẫn phải tải được

Nếu bước 4 có một mục fail: **lập tức gỡ pin** và phát hành bản vá. Đừng lần
theo xem sao lỗi.

## Đánh giá lợi ích

Ghim chứng thư chặn được MITM có proxy CA. Nó **không** chặn được kẻ tấn công
đọc code app rồi gọi API trực tiếp — và các endpoint của CRABOR vốn đã công
khai, ai dùng app cũng thấy. Vì vậy phần lớn giá trị bảo mật đã nằm ở chỗ
khác: không có secret trong app, và server tự kiểm tra quyền (đã làm xong).