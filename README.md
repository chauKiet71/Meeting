# Go Meet – mail server (Netlify)

Netlify Function gửi mã quên mật khẩu qua SMTP. Api của Go Meet gọi vào đây thay vì tự gửi mail.

## Endpoint

`POST /api/send-reset-code`

```
Authorization: Bearer <MAIL_API_KEY>
Content-Type: application/json

{ "to": "ban@congty.vn", "code": "123456", "ttlMinutes": 10 }
```

| Mã | Ý nghĩa |
|----|---------|
| 200 | `{ "sent": true }` |
| 400 | Dữ liệu không hợp lệ |
| 401 | Sai / thiếu `MAIL_API_KEY` |
| 502 | SMTP lỗi |

## Deploy lên Netlify

1. Add new site → Import from Git → chọn repo, **Branch to deploy: `mail-server`**.
2. Build command: để trống. Publish directory: `public` (đã có trong `netlify.toml`).
3. Site configuration → Environment variables: thêm các biến trong `.env.example`.
4. Deploy. Endpoint sẽ là `https://<tên-site>.netlify.app/api/send-reset-code`.

## Cấu hình bên api (`@gg-meet/api`)

```
MAIL_SERVER_URL=https://<tên-site>.netlify.app/api/send-reset-code
MAIL_SERVER_KEY=<giống MAIL_API_KEY ở trên>
```
