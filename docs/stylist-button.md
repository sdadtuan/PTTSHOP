# Nút "Phối đồ cho bạn" (UI1)

Nút chỉ hiện trên trang chủ (`pathname === "/"`), góc dưới bên phải. Bong bóng chat vẫn bên trái. Cột liên hệ nhanh vẫn giữa mép phải và chỉ từ `lg`.

Nút hiện khi trợ lý đang hiện (`widgetVisible`) và `ChatSettings.stylistButtonEnabled` bật. Cờ mặc định tắt. Bật nút khi trợ lý đang ẩn thì nút vẫn ẩn. PUT thiếu trường này thì giữ giá trị đang lưu; chỉ đổi khi body gửi đúng boolean. Giá trị không phải boolean thì schema từ chối.

Bấm nút mở panel chat và hiện đúng một lượt trợ lý `Bạn Cần Tư Vấn Phối Đồ Như Thế Nào?`. Không gửi câu đó như tin của khách, không gọi `/api/chat` lúc bấm. Bấm lần nữa không thêm lượt. Cờ `stylistPending` nằm trong phiên; lượt khách gửi sau kèm `stylist: true` và đi vào nhánh `suggest_outfit` đang có, trừ khi câu đó là tra đơn, gặp nhân viên, hỏi size hoặc chính sách. Xóa hội thoại thì cờ mất.

Không có trang `/stylist`. Batch sau (OC3) thay `suggest_outfit` bằng OutfitComposer.
