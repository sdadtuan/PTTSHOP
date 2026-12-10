import { ApiError } from "@/lib/api";
import { parseSizeChart, type SizeChart } from "@/lib/pdp-tabs";

export const SIZE_CHART_REQUIRED_MESSAGE =
  "Cần bảng size hợp lệ: ít nhất một size, và mỗi size có ít nhất một số đo.";

export const SIZE_CHART_EDIT_NOTE =
  "Sản phẩm cũ đang thiếu bảng size vẫn được bán. Sửa bất kỳ trường nào cũng phải nhập bảng size trước khi lưu.";

function measurementCells(row: string[]) {
  return row.slice(1).map((cell) => cell.trim()).filter(Boolean);
}

/** Ít nhất một size, và mỗi size có ít nhất một ô chứa chữ số. */
export function sizeChartIsValid(chart: SizeChart | null | undefined): boolean {
  if (!chart) return false;
  const sizes = chart.rows
    .map((row) => ({ size: (row[0] ?? "").trim(), measures: measurementCells(row) }))
    .filter((row) => row.size);
  if (sizes.length < 1) return false;
  return sizes.every((row) => row.measures.some((cell) => /\d/.test(cell)));
}

export function storedSizeChartIsValid(raw: string | null | undefined): boolean {
  return sizeChartIsValid(parseSizeChart(raw));
}

export function assertSizeChartForWrite(existingJson: string | null | undefined, incoming: unknown, incomingProvided: boolean) {
  if (incomingProvided) {
    if (incoming == null || typeof incoming !== "object") throw new ApiError(SIZE_CHART_REQUIRED_MESSAGE, 400);
    const chart = incoming as SizeChart;
    if (!sizeChartIsValid(chart)) throw new ApiError(SIZE_CHART_REQUIRED_MESSAGE, 400);
    return;
  }
  if (!storedSizeChartIsValid(existingJson)) throw new ApiError(SIZE_CHART_REQUIRED_MESSAGE, 400);
}
