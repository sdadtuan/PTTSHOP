# Spec: Trợ lý PTT Shop tư vấn và chốt đơn trong khung chat

Phiên bản 1.0 · 06/12/2026 · Áp dụng cho pttshop.vn (Next.js 16, Prisma 6, PostgreSQL), nối tiếp PR #37 (feat/chat-llm)
Ký hiệu: [ĐX] = em đề xuất, anh có thể đổi. ____ = anh điền.

## 1. Mục tiêu
Trợ lý không chỉ trả lời câu hỏi mà dẫn khách đi hết hành trình mua ngay trong khung chat:
hỏi nhu cầu → gợi ý đúng sản phẩm → giải đáp băn khoăn → thêm vào giỏ → gửi giỏ → lấy thông tin giao hàng → khách xác nhận → lên đơn → gửi mã QR chuyển khoản hoặc COD → báo khách và báo shop → theo dõi đơn.
Khách bỏ dở giữa chừng thì xin phép lưu số để nhân viên tư vấn tiếp.

## 2. Nguyên tắc bắt buộc (giữ như PR #37)
1. Code quyết định, LLM chỉ diễn đạt. Sản phẩm, giá, tồn, size, phí ship, tổng tiền, mã đơn, link, nội dung QR đều do code tính từ DB. LLM viết lại cho tự nhiên; câu nào thiếu hoặc thêm số, link, tên sản phẩm thì quay về câu gốc (validateLlmReply).
2. Chỉ sản phẩm đang bán, không demo, còn hàng (biến thể còn hàng) mới được gợi ý.
3. Không bịa khuyến mãi, không tạo mã giảm, không "chỉ còn 2 suất", không thúc ép giả. Chỉ nói số tồn thật khi tồn ≤ ngưỡng sắp hết đã cài.
4. Lên đơn đi qua đúng service checkout hiện có: server tính lại giá, tồn, ship; không nhận số tiền từ client hay từ LLM.
5. Không đơn nào được tạo khi khách chưa bấm nút "Xác nhận đặt hàng" trên thẻ tóm tắt đơn.
6. Không thu thẻ ngân hàng, mật khẩu, OTP trong chat. Số tài khoản ngân hàng chỉ lấy từ cài đặt admin.
7. Thông tin cá nhân (tên, SĐT, địa chỉ) chỉ nhập qua form trong chat, không qua câu chat tự do; log che SĐT (090****001).
8. Cấu hình trống = tắt. Mỗi khả năng có công tắc riêng trong /admin/tro-ly, mặc định tắt.
9. Giữ trần token phiên/ngày, rate limit 12/60s, timeout 8s; tư vấn được thêm trần riêng [ĐX].

## 3. Hành trình và hành vi chi tiết

### 3.1 Mở đầu
- Câu chào cố định (không gọi API) + chip: "Tư vấn giúp mình", "Hỏi giá", "Tra đơn", "Gặp nhân viên".
- Trên PDP: chip theo sản phẩm ("Giá áo này", "Còn size nào?", "Tư vấn size", "Phối đồ với áo này").
- Khách quay lại trong cùng trình duyệt: nhớ sở thích đã khai (sessionStorage + ChatSession.profile), hỏi "Bạn vẫn tìm đồ đi làm, tầm 300–500k chứ?".

### 3.2 Khám phá nhu cầu (slot filling)
Trợ lý hỏi tối đa 4 câu, mỗi câu có chip bấm sẵn và cho gõ tự do, thiếu slot nào hỏi slot đó, khách bỏ qua được:
| Slot | Ví dụ chip | Dùng để |
|---|---|---|
| Mua cho ai | Cho mình / Làm quà | chọn giọng, gợi ý size quà |
| Dịp mặc | Đi làm / Đi chơi / Tập / Ở nhà | lọc thuộc tính occasion |
| Phong cách | Basic / Form rộng / Năng động / Lịch sự | lọc style, fit |
| Màu | Đen / Trắng / Be / Không quan trọng | lọc màu biến thể |
| Ngân sách | Dưới 300k / 300–500k / 500k–1tr / Trên 1tr | lọc giá |
| Size | Chiều cao + cân nặng, hoặc "Mình mặc L" | gợi ý size (chỉ khi có bảng size) |
Code trích slot từ câu tự do bằng luật trước; LLM chỉ được dùng để trích slot ra JSON theo schema cố định (không sinh sản phẩm), kết quả phải validate theo enum.

### 3.3 Gợi ý sản phẩm
- Code chấm điểm: khớp dịp, phong cách, màu, ngân sách, còn size phù hợp; ưu tiên bán chạy/đánh giá thật nếu có.
- Trả 2–3 thẻ sản phẩm: ảnh, tên, giá (giá sale nếu có), màu/size còn, 1 dòng lý do lấy từ thuộc tính thật ("form rộng, chất cotton, hợp đi chơi").
- Nút trên thẻ: "Xem chi tiết" (link PDP), "Chọn size & thêm vào giỏ", "Xem mẫu khác".
- Không có mẫu khớp: nói thật, đưa mẫu gần nhất (nới 1 tiêu chí, nói rõ tiêu chí nào) hoặc "Gặp nhân viên".

### 3.4 Gỡ băn khoăn (xử lý từ chối)
Câu trả lời lấy từ dữ liệu thật:
- Chất liệu, form, cách giặt: từ mô tả/thuộc tính sản phẩm; không có thì nói chưa có.
- Size: từ bảng size; không có bảng thì nói chưa có và mời nhắn Zalo.
- Đổi trả: ReturnSettings (hiện 3 ngày).
- Ship: ShippingSettings (freeship từ 1.000.000đ, phí 50.000đ dưới ngưỡng).
- Thanh toán: các phương thức đang bật (COD, chuyển khoản; QR khi bật).
- "Đắt quá": gợi ý mẫu cùng nhu cầu rẻ hơn, không tự giảm giá.
- Đánh giá: trích số sao/số review thật nếu có.

### 3.5 Bán thêm (chỉ khi có căn cứ)
- Phối đồ theo thuộc tính (áo + quần cùng phong cách/màu hợp), tối đa 2 gợi ý.
- Freeship: "Thêm 120.000đ nữa là được miễn phí ship" — số do code tính từ giỏ và ngưỡng.
- Không gợi ý quá 1 lần mỗi bước, khách từ chối thì thôi.

### 3.6 Giỏ hàng trong chat
- "Chọn size & thêm vào giỏ": thẻ chọn biến thể (màu/size còn hàng, số lượng ≤ tồn và ≤ giới hạn mỗi đơn).
- Gọi đúng API giỏ hiện có (cùng giỏ với website, không tạo giỏ riêng).
- Thẻ giỏ: từng dòng, tạm tính, phí ship ước tính, tổng; nút "Sửa giỏ" (link /gio-hang), "Đặt hàng ngay trong chat", "Thanh toán trên trang" (link /thanh-toan).
- "Gửi giỏ hàng": tạo link giỏ chia sẻ có hạn [ĐX 7 ngày] để khách gửi cho người khác hoặc mở trên máy khác (token ngẫu nhiên, chỉ đọc, không chứa thông tin cá nhân).

### 3.7 Thông tin giao hàng
- Form trong chat (không phải câu chat): họ tên, SĐT (chuẩn hóa 0xxxxxxxxx), tỉnh/quận/phường, địa chỉ, ghi chú, email (tùy chọn).
- Đã đăng nhập: điền sẵn địa chỉ đã lưu, khách sửa được.
- Ô đồng ý: "Đồng ý để PTT Shop liên hệ về đơn hàng này" (bắt buộc); "Nhận ưu đãi qua Zalo/email" (tùy chọn, mặc định bỏ trống).

### 3.8 Xác nhận và lên đơn
- Thẻ tóm tắt: sản phẩm, size, số lượng, tạm tính, phí ship (hoặc "báo khi xác nhận"), tổng, người nhận, SĐT che, địa chỉ, phương thức thanh toán.
- Chỉ khi khách bấm "Xác nhận đặt hàng" mới gọi service checkout hiện có (idempotency key theo phiên + giỏ, chống bấm 2 lần).
- Order.source = "chat", Order.chatSessionId để đo chuyển đổi.
- Giới hạn chống spam [ĐX]: tối đa 2 đơn chờ mỗi SĐT trong 24h qua chat; vượt thì chuyển nhân viên.

### 3.9 Thanh toán
- COD: báo xong, hẹn nhân viên gọi xác nhận nếu shop đang làm vậy.
- Chuyển khoản: thẻ có mã QR VietQR sinh ở server từ tài khoản ngân hàng trong admin, đúng số tiền của đơn, nội dung = mã đơn; kèm tên ngân hàng, chủ tài khoản, số tiền, nội dung, nút "Tải ảnh QR", "Sao chép nội dung". Chỉ hiện khi bankReady.
- Cổng PayOS/MoMo/ZaloPay (đã có code, đang ẩn): khi admin bật thì hiện nút thanh toán tương ứng.
- Trạng thái thanh toán: khi đơn được đánh dấu đã nhận tiền (thủ công hoặc webhook PayOS), khung chat hiện "Đã nhận thanh toán".
- Giữ hàng theo PAYMENT_HOLD hiện có; hết hạn giữ thì báo khách.

### 3.10 Thông báo
- Khách: thẻ "Đặt hàng thành công" trong chat (mã đơn, tổng, cách thanh toán, link tra đơn). Email xác nhận nếu khách nhập email và kênh email đang bật. Zalo ZNS nếu đã bật và có template duyệt (hiện tắt).
- Shop: đơn hiện trong admin như đơn thường, gắn nhãn "Từ chat"; thông báo cho nhân viên qua kênh đang bật (email shop / Zalo nhóm) [ĐX].
- Không gửi tin nào khi kênh tắt; lỗi gửi không chặn việc tạo đơn.

### 3.11 Sau mua
- Tra đơn trong chat (mã đơn + SĐT, như hiện tại), trạng thái giao.
- Nhắc chuyển khoản 1 lần nếu đơn chuyển khoản chưa thanh toán sau ____ giờ, chỉ trong chat/kênh đã đồng ý.
- Sau giao [ĐX 3 ngày]: mời đánh giá qua kênh đã đồng ý.

### 3.12 Khách bỏ dở và lead
- Khách dừng sau khi đã xem gợi ý mà chưa mua: hỏi 1 lần "Bạn muốn để lại SĐT để nhân viên tư vấn thêm không?" (form, có ô đồng ý).
- Lưu ChatLead (tên, SĐT, nhu cầu đã khai, sản phẩm đã xem, giỏ) → admin "Khách từ chat" để CSKH gọi lại; sau này đẩy sang CRM rs.pttads.vn khi có kết nối.
- Không tự nhắn khách khi chưa đồng ý.

### 3.13 Chuyển người thật
- Bất kỳ lúc nào: "Gặp nhân viên" → nút Nhắn Zalo + Trang liên hệ, kèm tóm tắt nhu cầu để khách dán (hoặc admin xem trong transcript).
- Tự đề nghị chuyển khi: khách hỏi 2 lần không có dữ liệu, khiếu nại, đổi trả, đơn lỗi.

## 4. Dữ liệu cần bổ sung
| Dữ liệu | Hiện trạng | Việc |
|---|---|---|
| Thuộc tính sản phẩm: dịp mặc, phong cách, form, chất liệu, giới tính, mùa | Chưa có | Thêm ProductAttributes (enum + tag), màn admin; AI đọc mô tả đề xuất, anh duyệt từng sản phẩm |
| Màu/size theo biến thể | Có biến thể | Kiểm đủ màu, tồn từng biến thể |
| Bảng size (sizeChartJson) | 12/12 sản phẩm chưa có | Anh nhập bảng size thật cho mẫu bán chạy |
| Ảnh sản phẩm | Có | Dùng ảnh chính cho thẻ |
| Tài khoản ngân hàng | Đã nhập trong admin | Dùng cho VietQR |
| Kênh thông báo | Email/ZNS đang tắt | Anh quyết bật kênh nào |

## 5. Mô hình dữ liệu (thay đổi) [ĐX]
- ProductAttributes(productId, occasions[], styles[], fit, materials[], gender, seasons[], reviewedBy, reviewedAt)
- ChatSession thêm: profile JSON (slot đã khai), stage (explore|recommend|cart|checkout|paid|lead), cartId, orderId
- ChatEvent(sessionId, type: slot|recommend|add_to_cart|cart_shared|checkout_view|order_created|payment_qr|paid|lead|handoff, payload, createdAt)
- ChatLead(sessionId, name, phoneMasked + phone mã hóa, consentContact, consentMarketing, needs JSON, status, assignedTo)
- SharedCart(token, cartSnapshot, expiresAt)
- Order thêm: source ("web"|"chat"), chatSessionId
- ChatSettings thêm công tắc: consultEnabled, cartActionsEnabled, chatCheckoutEnabled, qrEnabled, leadCaptureEnabled, notifyEnabled, consultTokenCapPerSession

## 6. Admin
- /admin/tro-ly: các công tắc trên, trần token, xem trước luồng.
- /admin/tro-ly/hoi-thoai: danh sách phiên, transcript (SĐT che), giai đoạn, giỏ, đơn.
- /admin/tro-ly/khach-tu-chat: lead, trạng thái gọi lại, người phụ trách.
- /admin/tro-ly/chi-so: phễu (phiên → đã khai nhu cầu → đã xem gợi ý → thêm giỏ → lên đơn → đã thanh toán), doanh thu từ chat, chi phí LLM, tỉ lệ fallback, câu "chưa có dữ liệu" nhiều nhất (để bổ sung dữ liệu).
- /admin/san-pham/[id]: tab Thuộc tính tư vấn + nút "AI đề xuất" (chỉ điền nháp, phải bấm Duyệt).

## 7. Giao diện chat
- Thẻ: sản phẩm (carousel ngang 2–3 thẻ), chọn biến thể, giỏ, form giao hàng, tóm tắt đơn, QR, đặt hàng thành công.
- Chip trả lời nhanh theo từng bước; luôn cho gõ tự do.
- Thanh tiến trình nhỏ khi vào luồng mua: Chọn hàng › Giao hàng › Xác nhận › Thanh toán [ĐX].
- Mobile: thẻ full-width, nút ≥ 44px; QR có nút tải ảnh để mở app ngân hàng.
- A11y: role, aria-live cho thẻ mới, điều khiển bằng bàn phím.

## 8. An toàn và chống lạm dụng
- Mọi action (thêm giỏ, lên đơn, sinh QR) là endpoint server có kiểm phiên, rate limit, idempotency; LLM không gọi trực tiếp.
- Prompt injection: nội dung khách gõ không thể đổi giá/tồn/trạng thái; validate giữ nguyên.
- Không lưu SĐT đầy đủ trong log/journal; ChatLead lưu mã hóa.
- Đơn từ chat đi qua cùng kiểm tra gian lận/giới hạn như web.
- Khách xóa hội thoại: xóa transcript phía client; dữ liệu đơn giữ theo chính sách đơn hàng.

## 9. Chỉ số thành công
- Tỉ lệ phiên có khai nhu cầu, tỉ lệ xem gợi ý → thêm giỏ, giỏ → đơn, đơn → thanh toán.
- Doanh thu đơn source=chat, giá trị đơn trung bình so với web.
- Tỉ lệ câu fallback/"chưa có dữ liệu", tỉ lệ chuyển nhân viên.
- Chi phí LLM mỗi đơn thành công.
Mục tiêu số: ____ (đặt sau 2 tuần chạy thật, không đoán trước).

## 10. Kế hoạch triển khai (mỗi đợt: nhánh riêng, staging + mock trước, "OK deploy" mới lên production)
| Đợt | Nội dung | Cần có trước |
|---|---|---|
| T1 | Thuộc tính sản phẩm + admin duyệt + AI đề xuất nháp | — |
| T2 | Luồng hỏi nhu cầu + thẻ gợi ý sản phẩm + gỡ băn khoăn + phối đồ/freeship | T1, anh duyệt thuộc tính 12 sản phẩm |
| T3 | Giỏ hàng trong chat + gửi giỏ (link chia sẻ) | T2 |
| T4 | Form giao hàng + tóm tắt + lên đơn trong chat + Order.source | T3 |
| T5 | QR VietQR + trạng thái thanh toán + thẻ đặt hàng thành công + thông báo shop/khách theo kênh đang bật | T4, anh chọn kênh thông báo |
| T6 | Lead từ chat + admin hội thoại/khách/chỉ số | T2 |
Mỗi đợt có test tự động cho: không bịa sản phẩm/giá, không tạo đơn khi chưa bấm xác nhận, tổng tiền do server tính, QR đúng số tiền + nội dung, kênh tắt thì không gửi.

## 11. Quyết định của anh (06/12/2026)
1. Cho khách đặt hàng ngay trong chat (làm T4).
2. Báo khách trong chat là chính; thêm email và Zalo khi kênh đã bật và khách đồng ý (Zalo cần ZNS: OA + template được duyệt; chưa có thì chỉ chat + email).
3. Đơn từ chat được tự tạo thành đơn thật trong admin (nhãn "Từ chat"), admin không phải nhập lại; shop thấy ngay trong danh sách đơn.
4. Đơn chuyển khoản chưa thanh toán: nhắc khách 1 lần sau 10 phút (trong chat; email/Zalo nếu khách đồng ý). Thời gian giữ hàng phải dài hơn 10 phút.
5. Tối đa 2 đơn chờ mỗi SĐT trong 24 giờ qua chat; vượt thì chuyển nhân viên.
6. Bảng size bắt buộc khi tạo hoặc sửa sản phẩm trong admin. 12 sản phẩm đang bán được cảnh báo "thiếu bảng size" cho tới khi nhập; trong lúc thiếu, trợ lý không tư vấn size cho sản phẩm đó.
