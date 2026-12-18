# Thiết kế hiện hành: phòng họp, IPTV, framegen và mật độ giao diện

**Cập nhật:** 18/12/2026. **Mốc nền:** `34cf40d`; bổ sung nguồn phân phối
model từ GitHub của dự án theo manifest `upstream.json`.

Tài liệu mô tả các thay đổi đã có trong mã nguồn, thay cho các phương án
chặn điện thoại, upscale và giới hạn FPS trong nhật ký cũ. Đây là thiết kế
hiện hành của các chức năng dưới đây; các số đo trong nhật ký trước vẫn là
kết quả tại thời điểm đo, không phải cam kết hiệu năng cho mọi thiết bị.

## 1. Phạm vi và trách nhiệm các thành phần

| Thành phần | Trách nhiệm hiện tại |
|---|---|
| Media Service | Trạng thái cuộc họp, quyền trình bày, lựa chọn kênh và metadata IPTV |
| Chat Service | Tin nhắn, liên kết trả lời, yêu cầu dung lượng và dữ liệu thảo luận |
| LiveKit | Âm thanh/video cuộc gọi, chia sẻ màn hình và sự kiện người đang nói |
| Frontend | Bố cục, khung chat, trình phát IPTV cục bộ, nội suy khung hình và mật độ UI |
| GitHub của dự án, ghim commit phân phối | Cung cấp bản sao WASM, đồ thị và trọng số model cho trình duyệt người xem |

Các thay đổi framegen và mật độ UI không thêm microservice, GPU server,
endpoint nghiệp vụ, bảng dữ liệu hoặc migration. Mỗi người xem tự xử lý
IPTV trên thiết bị của mình; lựa chọn model/hệ số không được phát chung
cho cả phòng và video IPTV không đi qua SFU.

Hạ tầng LiveKit tại nhà và cơ chế phục hồi có tài liệu riêng tại
[LiveKitHome/README.md](../LiveKitHome/README.md). Chính sách lựa chọn server
được thực thi bởi
[MeetingServerPolicy.cs](../MediaService/src/MediaService.Api/Services/MeetingServerPolicy.cs).

## 2. Bố cục phòng họp và chat

### 2.1. Responsive và giới hạn viewport

- Từ **900 CSS px trở xuống**, frontend dùng bố cục mobile, kể cả cửa sổ
  máy tính. Breakpoint phụ thuộc viewport, không phụ thuộc độ phân giải
  vật lý hoặc DPR.
- `DeviceGate` vẫn mount ứng dụng và chỉ phủ thông báo khi viewport không
  đáp ứng giới hạn: rộng tối thiểu **360**, cao tối thiểu **400 CSS px**,
  tỷ lệ trong khoảng **9:22 đến 22:9**, có sai số tỷ lệ `0.01`.
- Không còn chặn điện thoại chỉ vì UA hoặc đặc điểm thiết bị. Giới hạn
  viewport của giao diện vẫn áp dụng cho cả phòng họp.

Nguồn: [DeviceGate.tsx](../Frontend/src/components/DeviceGate.tsx),
[MeetingRoomPage.tsx](../Frontend/src/pages/meeting/MeetingRoomPage.tsx),
[meeting.css](../Frontend/src/pages/meeting/meeting.css).

### 2.2. Chat cạnh vùng trình bày

Trên desktop, nút chat mở thanh chat cạnh vùng người họp/trình bày. Header
có tìm kiếm, mở chat lớn và dấu X. Khi mở panel người tham gia, cài đặt hoặc
Mini App, thanh chat desktop được giữ mounted để giữ bản nháp và vị trí
cuộn. Chat dạng popup lớn đóng khi chuyển panel theo cơ chế popup.

Thanh phân cách giữa nội dung và chat hỗ trợ kéo bằng con trỏ và chỉnh
bằng bàn phím. Chat tối thiểu **320 CSS px**; giới hạn trên được tính theo
vùng chứa để còn ít nhất 320 px cho nội dung, cộng thanh kéo và khoảng cách.
Chiều rộng ưu tiên lưu ở `localStorage` với khóa `meeting-chat-width`; khi
cửa sổ đổi kích thước, chiều rộng thực tế được chặn lại theo khoảng hợp lệ.
Trên mobile, chat mở dưới dạng popup thay cho thanh cạnh nội dung.

Dòng chú ý được bỏ khỏi các khung chat gọn để dành chỗ cho nội dung và ô
soạn. Nút đóng popup dùng biểu tượng X và vẫn có nhãn cho công cụ hỗ trợ.

Nguồn: [MeetingChatResizeHandle.tsx](../Frontend/src/pages/meeting/MeetingChatResizeHandle.tsx)
và hàm `moPanel` trong `MeetingRoomPage.tsx`.

### 2.3. Tin nhắn cuộc họp theo luồng trả lời

Chỉ chat trong cuộc họp và thảo luận cuộc họp dùng cách hiển thị này:

1. Mọi tin nhắn cùng căn trái, có định danh người gửi và thời gian theo nhóm.
2. Tin trả lời nằm ngay dưới tin gốc. Trả lời một tin trả lời cũng được gom
   về cùng tin gốc, thay vì tạo nhiều tầng trích dẫn.
3. Không hiển thị lại khối trích dẫn tin được trả lời trong từng tin của
   luồng. Thanh “Đang trả lời” ở ô soạn vẫn giữ để người gửi biết ngữ cảnh.
4. Chọn “Trả lời” đưa focus ngay vào ô soạn.
5. Khi lịch sử chưa tải đủ, tin thiếu cha vẫn hiển thị. Thuật toán có xử lý
   chu trình lỗi để không lặp vô hạn hoặc làm mất tin nhắn khỏi danh sách.

Liên kết vẫn dùng `replyToId` hiện có; cách gom luồng diễn ra ở frontend.
Chat cá nhân và chat nhóm thông thường giữ cách hiển thị của chúng.
Danh sách thảo luận các cuộc họp trước nằm trong panel thông tin nhóm,
bên dưới danh sách media đã gửi.

Nguồn: [meetingThreads.ts](../Frontend/src/lib/meetingThreads.ts),
[MeetingDiscussion.tsx](../Frontend/src/pages/meeting/MeetingDiscussion.tsx),
[ChatRoomPage.tsx](../Frontend/src/pages/chat/ChatRoomPage.tsx).

### 2.4. Ô người họp và rời phòng

- Nền khi không bật camera lấy từ avatar của người đó, phóng phủ khung,
  làm nhòe và giảm sáng; đây là hiệu ứng CSS, không phải xử lý video bằng AI.
- Viền người đang nói cập nhật ngay; chỉ cập nhật ưu tiên sắp xếp sau khi
  người đó nói liên tục **3 giây**. Ngừng nói trước hạn thì hủy timer.
- Nút rời phòng của chủ phòng mở lựa chọn chỉ mình rời hoặc kết thúc cho
  cả phòng. Người thường dùng hành động rời phòng; quyền kết thúc vẫn do
  backend kiểm tra.

Nguồn: `RoomEvent.ActiveSpeakersChanged` và luồng rời phòng trong
[MeetingRoomPage.tsx](../Frontend/src/pages/meeting/MeetingRoomPage.tsx),
các lớp `.meet-tile-avatar-backdrop` trong `meeting.css`.

## 3. IPTV, Mini App và dung lượng nhóm

### 3.1. Một trình phát cho suốt phiên họp

`IptvPlayerHost` giữ một holder và dùng portal để giữ cùng instance trình
phát khi đổi focus/lưới. Layout mới nhận holder thay vì dựng lại video.
Metadata và stream URL phụ thuộc kênh, không phụ thuộc vị trí trình phát.

Thẻ `<video>` gốc tiếp tục sở hữu giải mã, âm thanh, đồng hồ phát và cơ chế
phục hồi. Framegen chỉ thêm một lớp hình ảnh và điều khiển cục bộ. Bật/tắt
framegen, đổi model hoặc hệ số không đổi `src` hay nạp lại luồng.

Nguồn: [IptvPlayerHost.tsx](../Frontend/src/pages/meeting/IptvPlayerHost.tsx),
[IptvPlayer.tsx](../Frontend/src/pages/meeting/IptvPlayer.tsx).

### 3.2. Chọn kênh và metadata khóa

Popup IPTV có nút quay lại cạnh X để lùi từ tùy chỉnh về kênh, từ kênh về
playlist. Khi đổi lựa chọn, giữ luồng điều hướng trong popup để chọn lại.
Metadata `clearKey`/`licenseKey` được dùng để tự điền khóa hợp lệ; nguồn
không có khóa phải xóa giá trị của kênh trước. Response đến muộn của lựa
chọn cũ không được ghi đè lựa chọn mới.

Nhánh DASH có ClearKey dùng Shaka Player; nhánh không có khóa dùng dash.js.
Việc phát được nguồn có khóa không đồng nghĩa trình duyệt cho phép đọc
pixel để chạy framegen. Không ghi khóa hoặc URL chứa thông tin đăng nhập
vào tài liệu hay số liệu chẩn đoán UI.

Nguồn: [IptvChannelPicker.tsx](../Frontend/src/pages/meeting/IptvChannelPicker.tsx)
và `IptvPlayer.tsx`.

### 3.3. Các mục UI bổ sung

- **Calli Movie** hiện là mục “Sắp ra mắt” trong danh sách Mini App, chưa có
  lõi phát và không được mô tả như một dịch vụ đã hoạt động.
- Popup dung lượng nhóm có chiều cao giới hạn và vùng lịch sử cuộn riêng.
  Trưởng nhóm chọn yêu cầu thêm **1–100 GB**, bước 1 GB, rồi gửi qua luồng
  yêu cầu hiện có.
- “Nhắn admin” mở `/complaints` với ngữ cảnh nhóm và dung lượng đã chọn;
  bấm nút không tự gửi tin nhắn thay người dùng.

Nguồn: [MeetingAppsDialog.tsx](../Frontend/src/pages/meeting/MeetingAppsDialog.tsx),
[MiniAppPage.tsx](../Frontend/src/pages/miniapp/MiniAppPage.tsx),
[StorageDialog.tsx](../Frontend/src/pages/chat/StorageDialog.tsx),
`ChatRoomPage.tsx` và [modal.css](../Frontend/src/components/modal.css).

## 4. Framegen trên thiết bị người xem

### 4.1. Thiết kế được chọn

FSR và FSRCNNX đã được thay bằng **FlyHigh frame generation**. Tính năng
hiện tại nội suy khung hình, không upscale độ phân giải và không dùng
WebCodecs/ONNX như phương án từng đề xuất trong nhật ký.

| Thiết lập | Giá trị hiện tại |
|---|---|
| Mặc định | Tắt; khi bật mặc định hệ số 2×, model `fg2s` |
| Hệ số chọn được | 2×, 3×, 4× |
| Model | FlyHighFG2s nhẹ; FlyHighFG2 đầy đủ |
| Thiết bị | Desktop hoặc mobile có WebGPU, `requestVideoFrameCallback` và đọc được frame |
| Độ phân giải đầu ra | Giữ `videoWidth × videoHeight` của nguồn, không có trần 1080p trong host |
| Trần FPS cố định | Không đặt; `fpsLimit: null` trong JS API được ghim |
| Giới hạn trình bày | `limitToDisplay: true`, theo nhịp trình duyệt đo được |

Hai model dùng cùng engine/pipeline. Model đầy đủ có trọng số lớn hơn;
không mặc định coi nó nhanh hơn hoặc đẹp hơn với mọi nội dung.

Nguồn: [framegenOptions.ts](../Frontend/src/pages/meeting/framegenOptions.ts),
[IptvFrameGenerationSettings.tsx](../Frontend/src/pages/meeting/IptvFrameGenerationSettings.tsx),
[framegenRuntime.ts](../Frontend/src/pages/meeting/framegenRuntime.ts).

### 4.2. Đường đi dữ liệu

```mermaid
flowchart LR
    IPTV[Nguồn IPTV] --> V[Video gốc: giải mã, âm thanh, đồng hồ]
    V -->|Frame đọc được| S[FlyHigh Stream trên WebGPU]
    S --> P[Pacer và khung nội suy]
    RAF[requestAnimationFrame] -->|Nhịp trình duyệt| P
    P --> C[Canvas hiển thị]
    V -->|Fallback| N[Hiển thị video gốc]
    U[GitHub dự án được ghim commit] --> H[Kiểm SHA-256]
    H --> B[Cache trình duyệt]
    B --> S
```

WASM và model chỉ tải khi bật tính năng. Frame đầu vào lấy qua callback
video; Stream phân loại cặp frame, chạy nội suy và giữ các texture GPU.
Pacer nhận timestamp nguồn, chi phí xử lý và nhịp vẽ để lập lịch tạo/hiển thị.
Canvas chỉ thay video khi đã trình bày được frame nội suy.

Đầu ra giữ độ phân giải nguồn; cấu hình mạng nội bộ hiện là `[512, 288]`,
`k: 1`, `fastRender`, `linearT`, render bilinear và bảo vệ vùng tĩnh.
Pool có 12 slot đầu vào, 8 slot đầu ra. Không ghi đè slot đầu ra còn chờ
trình bày; thiếu slot thì bỏ yêu cầu tương ứng.

### 4.3. Tải tài nguyên trực tiếp và kiểm toàn vẹn

- JS bindings/adapters và thông tin giấy phép nằm trong
  [public/framegen](../Frontend/public/framegen/).
- WASM, đồ thị, manifest và trọng số tải trực tiếp từ repo GitHub
  `NguyenKhoa1290/SocialInteractiveApp`, ghim commit phân phối
  `625df2777677d16c0dc3e2305cf48f4b0daa4ad3`, đường dẫn
  `Frontend/checks/framegen-assets/`. Không tải model từ repo gốc khi chạy
  ứng dụng và không relay qua server Callimeet.
- Bản sao giữ nguyên byte từ upstream ở commit
  `b7db240f4f676b2f01f477bcc8774e084eb34d80`; giữ nguồn gốc, giấy phép và
  hash trong `upstream.json`. Commit upstream và commit phân phối là hai
  thông tin riêng, không thay thế cho nhau.
- Mỗi tài nguyên có SHA-256 kỳ vọng. Chỉ byte hợp lệ mới được sử dụng và
  lưu cache; cache sai hash bị loại để tải lại.
- Dùng cache bộ nhớ trong phiên và Cache Storage
  `callimeet-framegen-assets-v1`. Nếu lưu trữ không khả dụng hoặc đầy,
  bản tải đã xác minh vẫn có thể chạy bằng bộ nhớ.
- Fetch dùng CORS, bỏ credentials và referrer. Chỉ tải model đang chọn;
  đổi hệ số không tải lại model.
- `Frontend/checks/framegen-assets` vừa là bản phân phối trên GitHub vừa
  là fixture kiểm thử offline, ngoài thư mục public của production.

Repo gốc bị xóa hoặc cập nhật không làm đổi URL/byte của bản phân phối.
GitHub của dự án lỗi, bị chặn hoặc mất commit phân phối vẫn có thể làm
framegen không bật được khi chưa có cache; video gốc tiếp tục phát. Giữ
commit phân phối trong lịch sử repo, không force-push loại bỏ nó. Khi nâng
engine/model, commit đầy đủ tài nguyên vào repo trước, rồi cập nhật đồng bộ
JS, WASM, đồ thị, trọng số, hash và commit phân phối. Không dùng nhánh
`main` hoặc `latest` làm phiên bản model.

Nguồn: [framegenAssets.ts](../Frontend/src/pages/meeting/framegenAssets.ts),
[upstream.json](../Frontend/public/framegen/upstream.json).

Engine có giấy phép Apache-2.0; trọng số có giấy phép riêng **CC BY-NC 4.0**.
Triển khai thương mại phải xử lý điều kiện sử dụng trọng số tương ứng.
Xem [NOTICE](../Frontend/public/framegen/CALLIMEET-NOTICE.txt) và
[WEIGHTS_LICENSE.md](../Frontend/public/framegen/WEIGHTS_LICENSE.md).

### 4.4. FPS đích và giới hạn thực tế

Đích hiển thị được tính từ FPS nguồn mà Pacer đo được × hệ số đã chọn,
giới hạn bởi nhịp trình duyệt đo được. Số này là **đích**, không phải cam kết
GPU thực hiện được. FPS nguồn/đầu ra hiển thị là số đo trong cửa sổ thời gian.

Ví dụ: nguồn **25 FPS × 4 = 100 FPS**. Nếu trình duyệt cấp nhịp 120 Hz,
đích là 100 FPS; nếu trình duyệt chỉ cấp khoảng 60 Hz, đích bị chặn ở 60 FPS.
Thông số panel 120 Hz không chứng minh tab hiện tại đang vẽ ở 120 Hz.

UI hiển thị riêng hệ số, FPS nguồn → đầu ra, FPS đích và nhịp trình duyệt.
Nhịp đó là kết quả quan sát callback, không phải API đọc DPI hay thông số
tần số quét tối đa của màn hình. Chế độ máy tính không bảo đảm nâng nhịp vẽ.

### 4.5. Tua, tạm dừng và vòng đời GPU

`VideoFrameGenerator` tách trạng thái **hình ảnh đang nội suy** (`active`)
khỏi **thanh điều khiển đã sẵn sàng** (`ready`). Khi tua hoặc tạm dừng,
runtime reset lịch/frame cũ và tạm hiện video gốc nhưng giữ thanh điều khiển
tùy chỉnh, node thanh tiến trình và focus bàn phím. Không đổi qua thanh
native rồi dựng lại thanh tùy chỉnh.

Thanh điều khiển tự ẩn sau **2,5 giây** khi đang phát và không tương tác;
di chuyển chuột hoặc chạm để hiện lại. Không ẩn trong lúc tua, tạm dừng,
kéo hoặc focus bàn phím. Trên thiết bị chạm không giữ thanh chỉ vì trạng
thái hover giả lập còn lưu sau lần chạm.

Đổi nguồn/model/hệ số, tắt tính năng hoặc unmount phải hủy tải còn chờ,
vô hiệu hóa callback cũ và giải phóng tài nguyên GPU sau khi công việc đang
chạy hoàn tất. Reset do tua không phải nạp lại nguồn hay tải lại model.

Nguồn: [VideoFrameGenerator.tsx](../Frontend/src/pages/meeting/VideoFrameGenerator.tsx),
[useVideoControlsVisibility.ts](../Frontend/src/pages/meeting/useVideoControlsVisibility.ts).

### 4.6. Điều kiện fallback

Giữ/trả về video gốc khi không có WebGPU hoặc callback video, không khởi tạo
được GPU, không tải/xác minh được model, không đọc được frame do CORS,
mất thiết bị GPU hoặc phát sinh lỗi xử lý.

Nguồn đang dùng **EME/DRM** được phát bằng video gốc khi bật tùy chọn;
framegen hiện không áp dụng. ClearKey được phát thành công qua EME vẫn
thuộc nhánh này. Không suy luận nguồn không bảo vệ chỉ từ đuôi `.mpd`.

Runtime cũng fallback nếu trong ba cửa sổ liên tiếp, mỗi cửa sổ khoảng một
giây, có trên 5 frame nguồn nhưng số frame trình bày dưới 80% số frame nguồn.
Không fallback chỉ vì không đạt đủ hệ số 4× hoặc không đạt 100/120 FPS.

## 5. Mật độ giao diện và DPI

Kích thước UI tính theo **CSS pixel**, không nhân/chia theo DPR. Trần UI là
tỉ lệ so với thiết kế gốc, không phải giới hạn DPI phần cứng:

| Token trong `index.css` | Giá trị/ý nghĩa |
|---|---|
| `--ui-scale-max` | `0.8`, trần chung |
| `--ui-scale-desktop` | `min(0.8, var(--ui-scale-max))` |
| `--ui-scale-mobile` | `min(0.72, var(--ui-scale-max))` |
| `--ui-font-size` | `16px`, cỡ chữ nền |
| `--s` | Tỉ lệ desktop mặc định; workspace mobile chọn token mobile |

Chat cạnh phòng họp dùng token desktop chung. Các bố cục vẫn được phép co
giãn theo viewport; thanh công cụ phòng họp còn giảm tỉ lệ khi cửa sổ thấp.
Không có cam kết mọi khung có cùng chiều rộng trên màn 1366 px và 4K.

`text-size-adjust: 100%` và bản có tiền tố WebKit ngăn trình duyệt mobile
tự phóng chữ riêng. Không giả mạo `window.devicePixelRatio`, không khóa
zoom và không ghi đè scaling của hệ điều hành. Với cùng viewport CSS,
thay DPR giữ kích thước CSS và chỉ thay số pixel vật lý dùng để vẽ.

Trần UI không làm giảm độ phân giải video/framegen: canvas vẫn theo kích
thước nguồn như mục 4.1.

Nguồn: [index.css](../Frontend/src/index.css),
[workspace.css](../Frontend/src/pages/chat/workspace.css), `meeting.css`.

## 6. Kiểm chứng và giới hạn kết luận

Các kiểm tra sau đã thực hiện trong các đợt triển khai đến mốc `34cf40d`:

- Build frontend thành công; lint còn 4 cảnh báo đã có trong `IptvPlayer*`.
- Chrome với GPU thật chạy hai model, đổi 2×/3×/4×, tua VOD, tạm dừng/phát,
  giữ source, tự ẩn điều khiển, cache và các nhánh fallback.
- Giả lập UA Android, viewport hẹp và thao tác chạm trên GPU máy kiểm thử:
  bật framegen, tua, tự ẩn, phát/tạm dừng và đổi hướng viewport.
- Pacer thật với đồng hồ mô phỏng: 25 FPS × 4 cho 100 FPS ở 120 Hz và
  60 FPS ở 60 Hz; có kiểm tra không còn trần cố định 240 FPS ở nhịp 360 Hz.
- Kiểm tra CSS trên Chrome ở 7 viewport, gồm điện thoại, 1366 px, Full HD,
  1440p, 4K và hai phía breakpoint 900/901; mỗi viewport thử DPR
  1 / 1.25 / 1.5 / 2 / 3. Kích thước CSS nhất quán khi viewport giống nhau.

Bổ sung ngày 18/12/2026: tải trực tiếp 7 tài nguyên WASM/model và tệp giấy
phép từ commit phân phối trên GitHub của dự án; HTTP 200, CORS cho phép và
SHA-256 đều khớp. Chrome đã chạy cả hai model từ nguồn GitHub này. Bản build
production chứa URL phân phối đã ghim, không đóng gói WASM/model vào public
assets của ứng dụng.

Kiểm thử framegen nằm ở
[framegen-check.mjs](../LiveKitHome/framegen-check.mjs) và
[framegen-fixture.tsx](../Frontend/checks/framegen-fixture.tsx). Chạy từ gốc
repo bằng `node LiveKitHome/framegen-check.mjs` sau khi cài dependency của
Frontend/LiveKitHome, Chromium và FFmpeg. CI chạy kiểm tra này; môi trường
không có GPU phù hợp có thể bỏ qua phần inference, vẫn kiểm tra fallback.

Giả lập mobile không phải benchmark điện thoại thật. Đồng hồ mô phỏng không
chứng minh GPU render vật lý được 360 FPS. Chưa có số đo trên thiết bị
120 Hz cụ thể của người dùng để kết luận nguyên nhân dừng ở 60 FPS.
Lần cập nhật tài liệu này đối chiếu mã nguồn, không đo lại production.

## 7. Các mốc thay đổi để truy vết

| Commit | Thay đổi |
|---|---|
| `a1d17df` | Thay upscale bằng framegen FlyHigh |
| `62e263e` | Tải WASM/model trực tiếp upstream, SHA-256 và cache trình duyệt |
| `625df27` | Chọn 2×–4× và hai model |
| `31067cb` | Bỏ trần FPS cố định, giữ điều khiển ổn định khi tua |
| `3f8fb82` | Mở mobile theo khả năng thiết bị, thêm nhịp trình duyệt/FPS đích |
| `34cf40d` | Gom trần mật độ UI, ngăn tự phóng chữ mobile |

Các luồng phòng họp, thread, dung lượng và danh mục Mini App ở mục 2–3
được đối chiếu từ mã nguồn hiện tại; không coi đề xuất cũ trong nhật ký là
bằng chứng tính năng đã triển khai.
