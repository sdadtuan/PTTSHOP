"use client";

import dynamic from "next/dynamic";

const Recommendations = dynamic(
  () => import("@/components/recommendations/block").then((mod) => mod.RecommendationBlock),
  { ssr: false },
);

/** Khối gợi ý trang chủ chỉ tải JS sau khi đã có sản phẩm. Ảnh vẫn chờ vào tầm nhìn. */
export function HomeRecommendationSlot() {
  return <Recommendations placement="home" />;
}
