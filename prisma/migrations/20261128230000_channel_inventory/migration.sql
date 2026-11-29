-- Đồng bộ tồn sàn. Additive. Tắt mặc định. Không chứa token.
CREATE TABLE "ChannelSyncSettings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "stockSource" TEXT NOT NULL DEFAULT 'ledger',
  CONSTRAINT "ChannelSyncSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ChannelListing" (
  "id" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "channelSku" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "channelItemId" TEXT NOT NULL DEFAULT '',
  "lastSyncedQty" INTEGER,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChannelListing_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChannelListing_channel_channelSku_key" ON "ChannelListing"("channel", "channelSku");
CREATE INDEX "ChannelListing_variantId_idx" ON "ChannelListing"("variantId");

CREATE TABLE "ChannelOrder" (
  "id" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "externalOrderId" TEXT NOT NULL,
  "variantId" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ChannelOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ChannelOrder_channel_externalOrderId_key" ON "ChannelOrder"("channel", "externalOrderId");

CREATE TABLE "InventorySyncJob" (
  "id" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "warning" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventorySyncJob_pkey" PRIMARY KEY ("id")
);
