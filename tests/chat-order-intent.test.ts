import { describe, expect, it } from "vitest";
import { answerChat } from "@/lib/chat/answer";
import { extractOrderNumber, isOrderQuery } from "@/lib/chat/order-intent";

const catalog = {
  products: [],
  orders: [],
  profile: {
    hotline: null,
    email: null,
    address: null,
    hours: null,
    zaloUrl: null,
    freeShipThreshold: null,
    returnWindowDays: null,
  },
};

describe("nhận câu tra đơn", () => {
  it("không nhận câu thường thành tra đơn", () => {
    for (const message of [
      "áo đơn giản đi làm",
      "đầm màu đơn sắc",
      "phối đồ đơn giản, 500k",
      "PTT Shop có áo gì",
      "Cửa hàng PTT có ship không",
      "đi làm, 500k",
    ]) {
      expect(isOrderQuery(message), message).toBe(false);
    }
  });

  it("nhận câu có mã đơn hoặc cụm tra đơn", () => {
    for (const message of [
      "Tra đơn PTT1 số 0901234567",
      "Đơn PTT123 số 0900000001 đang ở đâu?",
      "ptt17967797849 0901234567",
      "kiểm tra đơn hàng giúp mình",
      "mã đơn của mình là gì",
      "đơn của mình giao chưa",
      "tra cứu đơn",
      "kiểm tra đơn",
      "theo dõi đơn giúp mình",
      "Theo dõi đơn PTT1",
      "đơn đã giao chưa vậy shop",
      "đơn giao chưa",
    ]) {
      expect(isOrderQuery(message), message).toBe(true);
      expect(isOrderQuery(message.normalize("NFD")), `${message} NFD`).toBe(true);
    }
  });

  it("không nhận câu gần nghĩa thành tra đơn", () => {
    for (const message of [
      "áo đơn giản đi làm",
      "đầm màu đơn sắc",
      "PTT Shop có áo gì",
      "theo dõi shop trên Facebook",
      "đơn giản giao nhanh không",
    ]) {
      expect(isOrderQuery(message), message).toBe(false);
    }
  });

  it("chỉ rút mã đơn khi PTT đi với chữ số", () => {
    expect(extractOrderNumber("PTT Shop")).toBeNull();
    expect(extractOrderNumber("PTTSHOP")).toBeNull();
    expect(extractOrderNumber("đơn ptt123 nhé")).toBe("PTT123");
  });

  it("áo đơn giản khi đang phối đồ vẫn là suggest_outfit", () => {
    expect(answerChat({ message: "áo đơn giản đi làm", stylist: true, catalog }).tool).toBe("suggest_outfit");
  });

  it("PTT Shop không đi vào lookup_order", () => {
    expect(answerChat({ message: "PTT Shop có áo gì", catalog }).tool).not.toBe("lookup_order");
  });

  it("hỏi đơn đã giao chưa thì đi lookup_order dù đang chờ phối đồ", () => {
    expect(answerChat({ message: "đơn đã giao chưa", stylist: true, catalog }).tool).toBe("lookup_order");
  });
});
