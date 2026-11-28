"use client";

import { useState } from "react";
import Image, { type ImageProps } from "next/image";
import { ProductImagePlaceholder } from "@/components/product/product-image-placeholder";
import { isBlankProductPlaceholder } from "@/lib/product-image-placeholder";

type Props = ImageProps & {
  /** Tên sản phẩm hoặc ô, dùng khi file trống hoặc tải lỗi. */
  emptyName?: string;
};

/** Ảnh cửa hàng. /media/ cũng qua next/image để ô nhỏ không nhận file gốc. */
export function StorefrontImage({ src, unoptimized, emptyName, alt, onError, ...rest }: Props) {
  const value = typeof src === "string" ? src : "";
  const [failed, setFailed] = useState(false);
  if (!value || isBlankProductPlaceholder(value) || failed) {
    const name = (emptyName || (typeof alt === "string" ? alt : "")).trim() || "sản phẩm";
    return <ProductImagePlaceholder name={name} />;
  }
  return (
    <Image
      src={src}
      alt={alt}
      unoptimized={Boolean(unoptimized)}
      onError={(event) => {
        setFailed(true);
        onError?.(event);
      }}
      {...rest}
    />
  );
}
