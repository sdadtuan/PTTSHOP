-- Thuộc tính tư vấn. Không sửa hàng Product đang có.
CREATE TABLE "ProductAttributes" (
    "productId" TEXT NOT NULL,
    "occasions" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "styles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "fit" TEXT,
    "materials" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "gender" TEXT,
    "seasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'draft',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductAttributes_pkey" PRIMARY KEY ("productId")
);

ALTER TABLE "ProductAttributes" ADD CONSTRAINT "ProductAttributes_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
