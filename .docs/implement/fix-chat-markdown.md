# fix/chat-markdown

- **Branch:** `fix/chat-markdown`
- **Bước trong bảng tổng:** 24
- **Mốc thời gian:** lên kế hoạch 2026-11-18 · bắt đầu 2026-11-18

## Mục tiêu

Sửa lỗi bảng bị vỡ thành nhiều mảnh khi ô có chữ chứa dấu gạch dưới, vd. `(no_change)`.

## Thiết kế

- **Nguyên nhân:** `streaming-markdown` mở chữ nghiêng ở bất kỳ dấu `_` nào. Phần `_change) |` bị coi là chữ nghiêng nên nuốt dấu `|` cuối ô, và hàng sau tách ra thành bảng mới.
- **Vì sao không chép cách của Hermes WebUI:** Hermes (`_smdRendererWithoutUnderscoreEmphasis`) chỉ đổi phần hiển thị chữ nghiêng thành `_`. Parser vẫn ở trạng thái chữ nghiêng nên `|` vẫn bị nuốt, kiểm tra trực tiếp vẫn thấy bảng vỡ.
- **Cách sửa:** làm theo quy tắc GFM, không mở chữ nghiêng giữa một từ. `escapeIntrawordUnderscores` escape `_` nằm giữa hai chữ hoặc số thành `\_` trước khi đưa vào parser.
  - Bỏ qua code inline và khối code.
  - `_nghiêng_` có khoảng trắng hai bên vẫn là chữ nghiêng.
- **Khi đang stream:** dấu `_` ở ngay cuối văn bản được giữ lại tới khi có ký tự tiếp theo, vì lúc đó chưa biết nó nằm giữa từ hay không. Nhờ vậy đầu vào parser chỉ nối thêm, không phải dựng lại.

## Kiểm thử

- Bảng có `no_change` trong 2 ô, stream theo mẩu 1, 3, 7 ký tự và cả khối: luôn đúng 1 bảng 3 hàng, không có chữ nghiêng, chữ `no_change` còn nguyên. Mỗi bước stream chỉ nối thêm vào đầu vào parser.
- Quy tắc escape: giữa từ, đầu và cuối từ, code inline, code nhiều dấu backtick, khối code, `\_` đã escape sẵn.
- `*a*`, `**b**`, `_c_` và `` `d_e` `` vẫn hiển thị đúng.

## Điều kiện hoàn thành

Bảng có chữ dạng `snake_case` trong ô hiển thị liền một bảng, cả khi đang stream lẫn sau khi xong.
