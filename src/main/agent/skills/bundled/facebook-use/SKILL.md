---
name: facebook-use
recipe: facebook
description: Các thao tác Facebook đã kiểm chứng; gọi bằng skill_run thay vì tự dò trang.
---
- `read_notifications` {limit?: số, mặc định 10}: mở trang thông báo, trả danh sách {text, time, unread, url}.
- `create_post` {content: nội dung, audience: "Chỉ mình tôi" | "Bạn bè" | "Công khai"}: đăng bài lên dòng thời gian
  với đúng quyền riêng tư. Chỉ gọi khi người dùng yêu cầu đăng; hỏi lại nếu chưa rõ quyền riêng tư.

Link của một bài (để dẫn nguồn): link thời gian của bài không chứa địa chỉ bài. Lấy id bài từ link ảnh của bài
(`set=pcb.<id>` hoặc `set=gm.<id>`) rồi ghép `https://www.facebook.com/groups/<tên group>/posts/<id>/`; bài không có
ảnh thì dùng địa chỉ group.
