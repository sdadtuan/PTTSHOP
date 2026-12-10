-- Nút "Phối đồ cho bạn" trên trang chủ. Mặc định tắt. Không sửa dữ liệu khác.
ALTER TABLE "ChatSettings" ADD COLUMN "stylistButtonEnabled" BOOLEAN NOT NULL DEFAULT false;
