-- Hỏi nhu cầu. Chỉ thêm cột có giá trị mặc định, không sửa hàng đang có.
ALTER TABLE "ChatSettings" ADD COLUMN "consultEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ChatSession" ADD COLUMN "profile" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "ChatSession" ADD COLUMN "stage" TEXT NOT NULL DEFAULT 'explore';
