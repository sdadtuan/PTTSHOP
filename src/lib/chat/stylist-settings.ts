import { z } from "zod";

export const stylistButtonField = z.boolean().optional();

/** Thiếu trường thì không ghi đè. Chỉ đổi khi giá trị đúng là boolean. */
export function stylistButtonPatch(value: boolean | undefined): { stylistButtonEnabled: boolean } | Record<string, never> {
  if (typeof value !== "boolean") return {};
  return { stylistButtonEnabled: value };
}
