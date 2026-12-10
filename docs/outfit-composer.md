# OutfitComposer (OC1)

Lõi thuần, xác định, đứng sau cờ `OUTFIT_COMPOSER_ENABLED`. Tắt trừ khi giá trị đúng bằng `1`. Batch này không nối `/api/chat`, không migration, không UI.

Hợp đồng vào/ra theo SRS mục 12. Thiếu dịp hoặc anchor, hoặc thiếu `budget_max`, trả `NEED_INFO`. Sai kiểu trả `INVALID_INPUT` và không lặp lại giá trị khách gửi. Outfit chính không vượt `budget_max`.

## Tham số đề xuất

| Tham số | Giá trị | Trạng thái |
| --- | --- | --- |
| Trọng số | 0,30 / 0,25 / 0,20 / 0,10 / 0,10 / 0,05 | ĐỀ XUẤT, chưa hiệu chỉnh |
| Top-K / beam | 30 / 200 | ĐỀ XUẤT |
| Chia ngân sách | áo 35, quần 35, khoác 20, phụ kiện 10 | ĐỀ XUẤT |
| `budgetSplit.dress` / `set` | null | đã chốt: tắt, không bịa trần |
| Khung theo dịp | null | đã chốt: tắt. Không có khung thì `FRAMES_UNCONFIGURED` |
| `softPenalty` | 0,10 | ĐỀ XUẤT |
| Ô form vừa+ôm (`regular\|slim`, `slim\|regular`) | 0,80 | ĐỀ XUẤT, SRS không ghi ô này |
| Form khi chỉ có đầm | dùng fit của đầm cho cả hai vế | ĐỀ XUẤT |
| Nâng cấp | trần 10%, `upgradeEnabled` tắt | chờ chủ shop |
| `maxSharedMain` | 1 | ĐỀ XUẤT |
| `minSizesWhenUnknown` | null (dùng tối thiểu 1 size còn bán) | chưa chốt |
| `overstockThreshold` | null (không campaign thì số hạng = 0) | chưa chốt |
| `notableOccasionMin` | null (không gán `NOI_BAT`) | chưa chốt |
| Timeout cổng / tổng | null trong lõi; lúc chạy dùng 500 ms và 1500 ms | ĐỀ XUẤT |

Luật phối của shop không nằm trong lõi. Cổng `RulesPort` mặc định rỗng.

## Giả định

- Chưa biết size thì trả nhóm `(product_key, color_family)`: `sku` null, `size` null, `available_sizes` là size còn bán, giá là giá thấp nhất trong nhóm. Lọc màu và style trước khi gom. Không chọn SKU, không đoán số đo. Freesize và phụ kiện vẫn có thể có `sku`.
- Khung và phần ngân sách của đầm/set là null. Khung chứa slot null thì không áp trần chia, tổng vẫn không vượt `budget_max`.
- Trần số lần đánh giá dùng chung cho mọi khung của một lượt: `topK + beamWidth * topK * (số vị trí lớn nhất − 1)`. Khung null thì trần bằng 0. Chạm trần thì `stats.truncated` là true.
- Bước kiểm tồn sau cùng chỉ hỏi SKU của bộ đã chọn, phương án thay và bộ dự phòng, không hỏi cả catalog. Sau lần kiểm đó, món cấp sản phẩm tính lại `available_sizes`, `price` và `price_max` từ biến thể còn bán trong catalog đã tải. Không mở cổng giá mới và không đọc lại giá từ database. Danh sách bộ chính được sắp lại theo điểm (đã làm tròn 6 chữ số), rồi tổng giá, rồi khóa món. Bộ `NANG_CAP` nếu có thì đứng cuối. Nhãn gán sau lần sắp này. Chỉ đổi thứ tự, không chọn lại bộ khác ngoài top.
- `available_sizes` của món cấp sản phẩm chỉ gồm size còn bán và, khi khung đang chia ngân sách, chỉ size có giá không vượt trần của vị trí đó.
- Tổng giá bộ cấp sản phẩm tính theo giá thấp nhất của nhóm. Khách chọn size đắt hơn (`price_max`) có thể làm tổng vượt `budget_max`. OC3 phải nói "giá từ ..." và kiểm lại tổng khi thêm giỏ.
- `session_ref` là hex 64 ký tự, đúng độ dài HMAC SHA-256. Không nhận chuỗi thô ngắn hơn.
- Ô form vừa+ôm và `softPenalty` là đề xuất vì SRS không chốt số.
- Họ màu trung tính đề xuất: black, white, gray, beige, navy.
- Không có nguồn bộ sưu tập nổi bật trong batch này, nên fallback không kèm SKU.
- Chưa ghi `OutfitLog` vào database.

## Điều kiện bật tính năng

`frames` mặc định là `null`, nên composer luôn trả `NO_MATCH` và cờ `FRAMES_UNCONFIGURED`. Không bật `OUTFIT_COMPOSER_ENABLED=1` trên production cho tới khi chủ shop điền khung và có đường cấu hình (OC2). OC3 phải nhìn cờ `FRAMES_UNCONFIGURED` và không nói với khách "không có bộ nào hợp" khi mới chỉ là chưa cấu hình.

## Giới hạn đã biết

- Luật chỉ so thuộc tính của món. Chưa có điều kiện theo dịp của yêu cầu, nên luật kiểu "đi làm thì không tính món thể thao" chưa biểu diễn được. Không tự thêm điều kiện đó vào kiểu `OutfitRule`. Đây là câu hỏi mở cho chủ shop.
- `cheapest()` chỉ kiểm luật cứng trên tổ hợp rẻ nhất của mỗi khung, nên `min_budget_needed` có thể thấp hơn số tiền thật sự cần.
- Nhánh Nâng cấp dùng danh sách ứng viên đã bị trần chia ngân sách cắt, nên phương án nâng cấp có thể hẹp hơn catalog. Nhánh này tắt mặc định.
- `input.now` được schema nhận nhưng lõi không đọc. Giờ kiểm tra là `deps.now`. Giữ trường để client sau này không bị `strictObject` từ chối; chưa dùng làm đồng hồ catalog.
- `hints.min_budget_needed` và `relax_options` tính trước bước kiểm tồn cuối. Sau bước 8 chúng có thể thấp hoặc không còn giúp (một size rẻ hết có thể đẩy giá cần lên cao hơn gợi ý). Vòng này không tính lại: `cheapest()` chỉ xem tổ hợp rẻ nhất trước bước 8, tính lại đúng cần một lượt tìm khác.
- Hai chốt size khi gắn phương án thay (`sizeStatus === "reject"` và `sizeChoiceOk`) là phòng thủ kép có chủ ý. Bỏ một chốt thì test vẫn xanh; bỏ cả hai mới đỏ.

## Câu hỏi mở

1. Có bật phương án Nâng cấp không, trần bao nhiêu phần trăm?
2. Giữ số hạng ngân sách hay bỏ và chia lại 0,10?
3. Có thêm dịp `date` không? Ánh xạ "tối giản" và "streetwear" có đúng không?
4. Ai gán `slot`, `color_family`, `pattern_level`, `size_run`?
5. Thời hạn lưu `OutfitLog`?
6. Có giữ hàng khi thêm giỏ không? OC1 không giữ.
7. Số size tối thiểu khi chưa biết size?
8. Có thêm `fast-check` không? OC1 dùng bộ sinh có seed tự viết.
9. Khung theo từng dịp, và tỷ lệ `budgetSplit` của dress/set, vẫn để chủ shop điền. Đang là `null`.
10. Có cần mã trạng thái riêng thay cho `NO_MATCH` kèm cờ `FRAMES_UNCONFIGURED` không?
11. Luật có cần điều kiện theo dịp của yêu cầu không? Hiện chỉ so thuộc tính của món.

OC2 mới nối catalog Prisma sau khi thuộc tính được duyệt. OC3 mới thay `suggest_outfit`.
