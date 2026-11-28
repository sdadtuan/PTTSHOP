-- Nội dung AI có duyệt. Additive. Tắt mặc định. Không chứa khóa LLM.
CREATE TABLE "AiContentSettings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "imageLabel" TEXT NOT NULL DEFAULT 'ảnh dựng AI',
  CONSTRAINT "AiContentSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "AiArtifact" (
  "id" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "title" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "reviewedBy" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AiArtifact_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "AiArtifact_productId_status_idx" ON "AiArtifact"("productId", "status");
CREATE INDEX "AiArtifact_kind_status_idx" ON "AiArtifact"("kind", "status");
