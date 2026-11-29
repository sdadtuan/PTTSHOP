-- Thử đồ AI. Additive. Tắt mặc định. Không chứa khóa GPU hay URL nhà cung cấp.
ALTER TABLE "Product" ADD COLUMN "tryOnClean" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "TryOnSettings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "provider" TEXT NOT NULL DEFAULT 'mock',
  "dailyLimit" INTEGER NOT NULL DEFAULT 3,
  "ttlMinutes" INTEGER NOT NULL DEFAULT 15,
  "maxBytes" INTEGER NOT NULL DEFAULT 4000000,
  "consentVersion" TEXT NOT NULL DEFAULT 'try-on-1',
  CONSTRAINT "TryOnSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "TryOnJob" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "productId" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "consentVersion" TEXT NOT NULL,
  "purgeAt" TIMESTAMP(3) NOT NULL,
  "sourceName" TEXT,
  "resultName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TryOnJob_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "TryOnJob_userId_createdAt_idx" ON "TryOnJob"("userId", "createdAt");
CREATE INDEX "TryOnJob_purgeAt_idx" ON "TryOnJob"("purgeAt");
