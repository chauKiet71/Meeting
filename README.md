# Song Ngữ Meet

Website họp trực tuyến tối đa 1000 người, có quyền chủ phòng và (giai đoạn 3) AI phiên dịch giọng nói.

## Cấu trúc

```
apps/
  web/            Next.js 16 – giao diện (đăng nhập, trang chủ, phòng họp)
  api/            NestJS 11 + Prisma 7 (Neon) – tài khoản, phòng, quyền, chat, cấp LiveKit token
  agent/          LiveKit Agents (Node) – AI phiên dịch: DeepInfra + Google TTS
packages/
  ui-web/         Component giao diện dùng chung (Button, MediaToggle, TileFrame, ...)
  meeting-core/   Hooks logic họp, không có giao diện (useMediaControl, useChat, ...)
  api-client/     Client gọi api, dùng chung web và mobile sau này
  shared/         Types, zod schema, hằng số dùng chung web ↔ api
  design-tokens/  Màu, font, bo góc (Tailwind v4 @theme)
  config/         tsconfig dùng chung
mockup/           Mockup HTML đã duyệt
```

Quy tắc phụ thuộc: `apps` → `ui-web` → `meeting-core` → `api-client` → `shared`. Lớp dưới không import lớp trên.

## Chạy lần đầu

Cần: Node 20+, pnpm 10, Docker Desktop, một database Neon.

1. Cài thư viện

   ```powershell
   pnpm install
   ```

2. Tạo file môi trường

   ```powershell
   Copy-Item apps/api/.env.example apps/api/.env
   ```

   ```powershell
   Copy-Item apps/web/.env.example apps/web/.env.local
   ```

   Mở `apps/api/.env` và điền:
   - `DATABASE_URL`: chuỗi kết nối **Pooled** của Neon (host có `-pooler`)
   - `DIRECT_URL`: chuỗi kết nối **Direct** của Neon (host không có `-pooler`)
   - `JWT_SECRET`: chuỗi ngẫu nhiên ít nhất 32 ký tự

3. Chạy LiveKit (và Redis) bằng Docker

   ```powershell
   pnpm infra:up
   ```

4. Tạo bảng trong Neon

   ```powershell
   pnpm db:migrate
   ```

5. Chạy web + api

   ```powershell
   pnpm dev
   ```

   - Web: http://localhost:3000
   - API: http://localhost:4000/api (kiểm tra: http://localhost:4000/api/health)

### Tài khoản thử (chỉ có trên database dev)

Đã tạo khi chạy thử lần đầu, dùng để test hai vai trò. Mật khẩu chung: `DevTest-2026!`

| Email | Vai trò trong phòng `aij-swud-opu` |
| --- | --- |
| `host.test@example.com` | Chủ phòng |
| `member.test@example.com` | Thành viên |

Muốn thử hai người cùng lúc: mở một tài khoản ở cửa sổ thường và tài khoản kia ở cửa sổ ẩn danh.

## AI phiên dịch (`apps/agent`)

```
Chủ phòng bật phiên dịch, chọn cặp ngôn ngữ
  → api tạo TranslationSession, ghi cấu hình vào metadata phòng, gọi agent "interpreter" vào phòng
Agent nghe từng người (VAD Silero: im 0,6 giây = nói xong)
  → Google Speech-to-Text theo luồng: gửi âm thanh liên tục ngay khi đang nói, tự nhận 1 trong 2 ngôn ngữ của cặp
    (lỗi thì tự chuyển sang DeepInfra Whisper)
  → DeepInfra LLM: dịch sang ngôn ngữ còn lại
  → phụ đề song ngữ cho cả phòng (data channel, topic "translation")
  → đọc to: tiếng Việt bằng Google TTS, Trung/Anh/Nhật bằng DeepInfra TTS (đọc lần lượt, không chồng nhau)
  (không lưu nội dung phiên dịch vào database)
```

Cấu hình trong `apps/agent/.env` (mẫu: `apps/agent/.env.example`):

| Biến | Ý nghĩa |
| --- | --- |
| `DEEPINFRA_API_KEY` | Key DeepInfra |
| `STT_PROVIDER` | `google` (mặc định khi có service account) hoặc `whisper`. Service account cần bật **Cloud Speech-to-Text API** |
| `GOOGLE_STT_MODEL` | Mô hình Google, mặc định `latest_long` |
| `GOOGLE_STT_PHRASES` | Từ khoá dùng chung mọi phòng, cách nhau bằng dấu phẩy (vd. tên công ty) |
| `DEEPINFRA_STT_MODEL`, `DEEPINFRA_LLM_MODEL`, `DEEPINFRA_TTS_MODEL`, `DEEPINFRA_TTS_VOICE` | Đổi mô hình mà không sửa code |
| `GOOGLE_APPLICATION_CREDENTIALS` | Đường dẫn file service account JSON của Google Cloud (để **ngoài** thư mục dự án, dùng dấu `/`) |
| `GOOGLE_TTS_API_KEY` | Hoặc dùng API key thay cho service account |
| `GOOGLE_TTS_VOICE_VI` | Giọng tiếng Việt: `vi-VN-Neural2-A` (nữ), `vi-VN-Neural2-D` (nam), `vi-VN-Chirp3-HD-Aoede` (nữ, tự nhiên hơn), `vi-VN-Chirp3-HD-Puck` (nam) |

**Từ khoá của buổi họp:** chủ phòng nhập ở tab AI phiên dịch (mã sản phẩm, tên người…). Từ khoá được gửi cho Google làm gợi ý
và cho mô hình dịch để viết đúng nguyên dạng. Đo được: bản dịch ghi đúng "AB-305" 3/3 lần (trước đó "ab5"/"ab05"), nhưng câu gốc
tiếng Việt Google vẫn có thể chép sai mã.

Thiếu key thì `pnpm dev` vẫn chạy web và api, chỉ tạm tắt AI phiên dịch.

Mô hình mặc định (đã đo trên DeepInfra, chọn bản nhanh mà vẫn đúng):

| Khâu | Mô hình | Ghi chú |
| --- | --- | --- |
| Nhận giọng nói | Google `latest_long` theo luồng | Chữ chốt ~0,15–0,8 giây sau khi người nói dừng, tự nhận Việt/Trung đúng. Đôi khi nghe sai mã sản phẩm ("AB-305" → "ab5") |
| Nhận giọng nói (dự phòng) | `openai/whisper-large-v3` | ~1–2 giây, đúng nhất khi so với `-turbo`, `Qwen3-ASR` (chép "tuần" thành "phần", đọc số thành chữ), `Nemotron-ASR-Streaming` (không nhanh hơn), `Voxtral` (tự dịch sang tiếng Anh). Nếu nhận nhầm ngôn ngữ ngoài cặp, agent tự chép lại theo 2 ngôn ngữ trong cặp và chọn bản tự tin hơn |
| Dịch | `deepseek-ai/DeepSeek-V4-Flash` + `reasoning_effort: none`, stream | ~0,5–0,9 giây, giữ đúng số và mã sản phẩm |
| Giọng Trung/Anh/Nhật | `inworld-ai/realtime-tts-1.5-mini` | ~1,5 giây. `Qwen/Qwen3-TTS` đúng nhưng chậm gấp đôi; `chatterbox-multilingual` đọc sai tiếng Trung |
| Giọng Việt | Google `vi-VN-Neural2-A` | ~1 giây |

Các cách giảm độ trễ đang dùng (đo bằng công cụ giả lập, từ lúc người nói dừng):

| Cách | Hiệu quả đo được |
| --- | --- |
| Nén âm thanh MP3 32 kbps trước khi gửi (nhỏ hơn WAV 8 lần) | Gửi nhận giọng nhanh hơn 3–4 lần – đường tới DeepInfra xa (~0,5 giây/vòng), file lớn tốn nhiều vòng |
| Giữ kết nối HTTPS 2 phút + làm nóng mỗi 20 giây | Dịch từ 1,5–2,9 giây xuống 0,5–0,9 giây (không phải bắt tay TLS lại giữa các câu) |
| Tắt "suy nghĩ" của mô hình dịch | Dịch ổn định ~0,6 giây |
| Phụ đề hiện dần: câu gốc ngay sau khi chép lời, bản dịch hiện theo từng đoạn | Người nghe thấy chữ sớm hơn ~0,5–1 giây |
| Đọc theo luồng: bản dịch có cụm hoàn chỉnh (dấu `,` `.` `，` `。`…) là tạo giọng ngay; giọng Trung/Anh/Nhật nhận âm thanh theo luồng (mảnh đầu ~0,5 giây) và phát liền, các cụm phát nối tiếp đúng thứ tự | Tiếng AI vang lên 0,5–1,3 giây sau khi có bản dịch (trước: chờ tạo trọn file, thêm 1,1–1,5 giây) |
| (Whisper) Chép lời từng đoạn ngay trong lúc nói: câu dài hơn 3 giây được cắt ở chỗ ngắt hơi (0,2 giây) và gửi Whisper luôn, nói xong chỉ còn đoạn cuối. Câu gốc hiện dần trên phụ đề khi người ta còn đang nói. Đoạn rỗng hoặc Whisper kém tự tin (dưới -0,5, dấu hiệu bịa chữ) thì chép lại cả câu | Câu dài: bản dịch có sau ~1–1,5 giây thay vì 3–5 giây |
| **Nhận giọng theo luồng bằng Google** (gRPC): mở luồng khi bắt đầu nói, gửi âm thanh liên tục, nói xong chỉ chờ Google chốt chữ | Nhận giọng từ 0,6–3,7 giây (Whisper) xuống 0,15–0,8 giây |
| (Whisper) Yêu cầu dự phòng: chép lời quá 1,5 giây chưa xong thì gửi thêm một yêu cầu, lấy cái về trước | Cắt các lần DeepInfra chậm đột biến (1,9–4,7 giây) |
| Chờ im lặng 0,5 giây (thay vì 0,6) | −0,1 giây |

Kết quả (đo bằng giọng Google bản xứ, nhận giọng bằng Google): bản dịch đầy đủ sau ~0,5–2,2 giây, nghe giọng dịch sau
~1,1–2,6 giây (lúc đầu 4–5 giây và 3–6 giây), dao động theo tải của DeepInfra.

So sánh các mô hình nhận giọng nói trên DeepInfra (tốc độ và độ đúng, giọng Việt/Trung bản xứ):

```powershell
pnpm --filter @gg-meet/agent bench:stt
```

So sánh Google Speech theo luồng với Whisper:

```powershell
pnpm --filter @gg-meet/agent bench:google-stt
```

Thử AI phiên dịch mà không cần mic (giả lập một người nói câu tiếng Việt rồi câu tiếng Trung, in ra phụ đề và độ trễ):

```powershell
pnpm --filter @gg-meet/agent simulate aij-swud-opu
```

Xem log chi tiết từng bước (thời gian nhận giọng, dịch): đặt `INTERPRETER_DEBUG=1` khi chạy agent.

## Đổi schema database

Sửa `apps/api/prisma/schema.prisma` rồi chạy `pnpm db:migrate` (Prisma hỏi tên migration). Prisma tạo file
migration trong `apps/api/prisma/migrations`, tạo bảng/cột trên Neon, rồi sinh lại Prisma Client
(Prisma 7 không tự sinh lại sau `migrate dev`). Commit thư mục `migrations`.

Khi deploy, `pnpm --filter @gg-meet/api start:prod` tự chạy `prisma migrate deploy` trước khi khởi động,
nên bảng/cột mới được tạo tự động và dữ liệu cũ không bị xoá.

## Quyền chủ phòng hoạt động thế nào

- Quyền nằm trong LiveKit token mà api cấp khi vào phòng (`canPublishSources`).
- Chủ phòng đổi quyền → api cập nhật DB, gọi LiveKit `UpdateParticipant` cho từng thành viên và tắt các track
  không còn được phép. Client không thể vượt qua vì LiveKit server chặn.
- Quyền toàn phòng được ghi vào metadata phòng LiveKit để mọi giao diện tự cập nhật.
- Chat: tin hiện ngay ở máy người gửi; api kiểm tra quyền (1 truy vấn) rồi phát cho cả phòng qua data channel,
  **3 giây sau** mới ghi xuống DB (gộp nhiều tin một lần). Api tắt thì ghi nốt các tin đang chờ.
- **Chủ phòng kết thúc cuộc họp → xoá hết dữ liệu của cuộc họp**: phòng, thành viên, tin nhắn chat, cấu hình phiên dịch.
  Mã phòng không dùng lại được.
- Giơ tay và "được phát biểu" là attribute của participant LiveKit, chỉ api ghi được
  (`canUpdateOwnMetadata: false`), nên thành viên không tự cấp quyền nói cho mình.

| Việc | Chủ phòng | Đồng chủ phòng | Thành viên |
| --- | :-: | :-: | :-: |
| Khóa quyền toàn phòng, khóa phòng, tắt mic mọi người | ✓ | ✓ | |
| Cho phát biểu / thu quyền nói | ✓ | ✓ | |
| Đặt / bỏ đồng chủ phòng | ✓ | | |
| Mời thành viên ra | ✓ | ✓ | |
| Mời đồng chủ phòng ra | ✓ | | |
| Giơ tay | | | ✓ |

Người bị mời ra không vào lại được. Phòng đã khóa thì chỉ người từng vào phòng mới vào lại được.

## Lộ trình

- [x] Giai đoạn 1: tài khoản, tạo/vào phòng, mic, camera, chia sẻ màn hình (máy tính), chat
- [x] Giai đoạn 2: khóa/mở quyền mic, camera, chia sẻ màn hình, chat; tắt mic mọi người; giơ tay;
      cho phát biểu (được nói kể cả khi phòng khóa mic); đồng chủ phòng; mời ra khỏi phòng; khóa phòng
- [x] Giai đoạn 3: AI phiên dịch – bật/tắt, cặp ngôn ngữ, phụ đề song ngữ, đọc to
- [ ] Giai đoạn 3 (sau): mỗi người chọn ngôn ngữ nghe riêng, ngắt khi có người nói chen
- [ ] Giai đoạn 4: tối ưu phòng 1000 người, load test, ghi hình, triển khai
- [ ] Giai đoạn 5: app mobile React Native
