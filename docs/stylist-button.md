# Nút "Phối đồ cho bạn" (UI1)

Nút chỉ hiện trên trang chủ (`pathname === "/"`), góc dưới bên phải. Bong bóng chat vẫn bên trái. Cột liên hệ nhanh vẫn giữa mép phải và chỉ từ `lg`.

Nút hiện khi trợ lý đang hiện (`widgetVisible`) và `ChatSettings.stylistButtonEnabled` bật. Cờ mặc định tắt. Bật nút khi trợ lý đang ẩn thì nút vẫn ẩn. PUT thiếu trường này thì giữ giá trị đang lưu; chỉ đổi khi body gửi đúng boolean. Giá trị không phải boolean thì schema từ chối.

Bấm nút mở panel chat hiện có và gửi đúng câu `Phối đồ cho bạn`. Không có trang `/stylist`. Không đổi câu trả lời phối đồ.

Batch sau (OC3) thay `suggest_outfit` bằng OutfitComposer; nút và câu gửi không đổi.
