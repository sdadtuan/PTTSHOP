# OutfitComposer (OC1)

Lõi thuần, xác định, đứng sau cờ `OUTFIT_COMPOSER_ENABLED`. Tắt trừ khi giá trị đúng bằng `1`. Batch này không nối `/api/chat`, không migration, không UI.

Hợp đồng vào/ra theo SRS mục 12. Thiếu dịp hoặc anchor, hoặc thiếu `budget_max`, trả `NEED_INFO`. Sai kiểu trả `INVALID_INPUT` và không lặp lại giá trị khách gửi. Outfit chính không vượt `budget_max`.

## Tham số đề xuất

| Tham số | Giá trị | Trạng thái |
| --- | --- | --- |
| Trọng số | 0,30 / 0,25 / 0,20 / 0,10 / 0,10 / 0,05 | ĐỀ XUẤT, chưa hiệu chỉnh |
| Top-K / beam | 30 / 200 | ĐỀ XUẤT |
| Chia ngân sách | áo 35, quần 35, khoác 20, phụ kiện 10, đầm 70 | ví dụ của thiết kế |
| Nâng cấp | trần 10%, `upgradeEnabled` tắt | chờ chủ shop |
| `maxSharedMain` | 1 | ĐỀ XUẤT |
| `minSizesWhenUnknown` | null (dùng tối thiểu 1 size còn bán) | chưa chốt |
| `overstockThreshold` | null (không campaign thì số hạng = 0) | chưa chốt |
| `notableOccasionMin` | null (không gán `NOI_BAT`) | chưa chốt |
| Timeout cổng / tổng | null trong lõi; lúc chạy dùng 500 ms và 1500 ms | ĐỀ XUẤT |

Luật phối của shop không nằm trong lõi. Cổng `RulesPort` mặc định rỗng.

## Giả định

- Chưa biết size thì lấy SKU rẻ nhất của sản phẩm còn ít nhất một size, nhưng `size` trả về null. Không suy số đo.
- Ô form vừa+ôm trong ma trận là đề xuất vì SRS không ghi ô đó.
- Họ màu trung tính đề xuất: black, white, gray, beige, navy.
- Không có nguồn bộ sưu tập nổi bật trong batch này, nên fallback không kèm SKU.
- Chưa ghi `OutfitLog` vào database.

## Câu hỏi mở

1. Có bật phương án Nâng cấp không, trần bao nhiêu phần trăm?
2. Giữ số hạng ngân sách hay bỏ và chia lại 0,10?
3. Có thêm dịp `date` không? Ánh xạ "tối giản" và "streetwear" có đúng không?
4. Ai gán `slot`, `color_family`, `pattern_level`, `size_run`?
5. Thời hạn lưu `OutfitLog`?
6. Có giữ hàng khi thêm giỏ không? OC1 không giữ.
7. Số size tối thiểu khi chưa biết size?
8. Có thêm `fast-check` không? OC1 dùng bộ sinh có seed tự viết.

OC2 mới nối catalog Prisma sau khi thuộc tính được duyệt. OC3 mới thay `suggest_outfit`.
