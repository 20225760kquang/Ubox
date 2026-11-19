# feat/workspace-modal

- **Branch:** `feat/workspace-modal`
- **Bước trong bảng tổng:** 37
- **Mốc thời gian:** lên kế hoạch 2026-11-19 · bắt đầu 2026-11-19

## Mục tiêu

Theo phản hồi của người dùng, học theo Ferdium:

- Nút "+" workspace trước đây chỉ đặt tên. Giờ nó mở popup "Your workspaces", trong đó gán được dịch vụ đang có hoặc thêm dịch vụ mới vào workspace.
- Nút "+" dịch vụ mở popup thay vì chuyển sang trang Dịch vụ & Workspace.

## Thiết kế

**Thành phần dùng chung** (`ui.tsx`)
- `Dialog`: dùng thẻ `<dialog>` gốc với `showModal()`, nên trình duyệt lo việc nằm trên webview (top layer), đóng bằng Esc và giữ focus trong hộp thoại.
  - Bấm ra nền tối cũng đóng.
  - Khi mở, focus vào ô có `data-autofocus`, nếu không có thì vào chính hộp thoại, để không hiện viền focus ở nút đầu tiên.
- `Switch` chuyển từ `ServiceMenu` sang đây để dùng chung.

**Popup Workspace** (`views/WorkspaceDialog.tsx`)
- Màn danh sách: ô tên kèm "Tạo workspace", rồi danh sách workspace với số dịch vụ của mỗi cái.
- Tạo xong thì sang ngay màn sửa của workspace đó và chọn nó trên thanh bên.
- Màn sửa:
  - Đổi tên.
  - Mỗi dịch vụ có một công tắc. Dịch vụ đang thuộc workspace khác ghi "đang ở X".
  - Nút "Thêm dịch vụ mới" mở popup thêm dịch vụ chồng lên, dịch vụ mới vào thẳng workspace này.
  - "Xoá workspace" (dịch vụ vẫn giữ) và "Lưu workspace", lưu xong quay về danh sách.
- Mở màn sửa của một workspace: chuột phải vào workspace đó trên thanh bên.

**Popup Thêm dịch vụ** (`views/AddService.tsx`)
- Tách `AddServicePanel` (các nền tảng có sẵn + web app bằng URL) khỏi trang Dịch vụ; trang đó và popup dùng chung.
- Từ thanh bên, dịch vụ mới vào workspace người dùng đang chọn (nếu là workspace tự tạo). Thêm xong thì đóng popup và mở dịch vụ.

**Lọc theo workspace**
- Đổi theo Ferdium: workspace chỉ hiện dịch vụ được gán cho nó. Trước đây dịch vụ chưa gán hiện ở mọi workspace.
- "Tất cả dịch vụ" vẫn hiện hết.
- Trên trang Dịch vụ, lựa chọn "Mọi workspace" đổi thành "Không thuộc workspace".
- Mỗi dịch vụ vẫn chỉ thuộc tối đa một workspace (cột `services.workspace_id`). Bật công tắc ở workspace này sẽ chuyển dịch vụ khỏi workspace cũ.

## Kiểm thử

- Unit test: 90 test đạt. Bộ dò thiết kế: không có phát hiện.
- Smoke test trên Electron thật, profile tạm, đạt 12/12:
  - "+" workspace mở hộp thoại modal, ô tên được focus sẵn.
  - Tạo "Work": sang màn sửa với các công tắc dịch vụ; Work được chọn trên thanh bên.
  - Bật Facebook và Instagram rồi lưu: danh sách ghi "2 services"; thanh bên của Work chỉ còn Facebook và Instagram.
  - "+" dịch vụ mở popup "Add a service to Work"; chọn LinkedIn thì dịch vụ vào Work, popup đóng và dịch vụ được mở.
  - Chuột phải vào Work mở màn sửa. "Add a new service" mở popup chồng lên; thêm Discord thì Discord hiện ở trạng thái bật.
  - Xoá Work: các dịch vụ vẫn còn.
- Đã xem ảnh chụp hai popup.

## Điều kiện hoàn thành

Tạo workspace và gán dịch vụ (có sẵn hoặc mới) ngay trong popup; thêm dịch vụ không phải rời màn hình đang dùng.
