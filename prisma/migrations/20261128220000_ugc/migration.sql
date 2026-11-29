-- UGC và link livestream. Additive. Tắt mặc định. Không có URL gian hàng.
CREATE TABLE "LiveLinkSettings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "url" TEXT NOT NULL DEFAULT '',
  "label" TEXT NOT NULL DEFAULT '',
  "manualLive" BOOLEAN NOT NULL DEFAULT false,
  "liveUntil" TIMESTAMP(3),
  CONSTRAINT "LiveLinkSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UgcEmbed" (
  "id" TEXT NOT NULL,
  "platform" TEXT NOT NULL,
  "url" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'draft',
  "rightsNote" TEXT NOT NULL DEFAULT '',
  "posterUrl" TEXT NOT NULL DEFAULT '',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UgcEmbed_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "UgcEmbed_productId_status_idx" ON "UgcEmbed"("productId", "status");
