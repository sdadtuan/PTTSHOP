import { describe, expect, it, vi } from "vitest";
import { OUTFIT_CONFIG_V0, evaluationCap, weightSum } from "@/lib/outfit/config";
import { outfitComposerEnabled } from "@/lib/outfit/flag";
import { buildOutfitLogRecord, hashSessionRef } from "@/lib/outfit/log";
import { compareRank } from "@/lib/outfit/diversify";
import { runOutfitComposer } from "@/lib/outfit/run";
import { evaluateRules } from "@/lib/outfit/rules";
import { budgetFit, businessBoost, colorHarmony, formBalance, occasionMatch, sizeConfidence } from "@/lib/outfit/score";
import { SESSION, deps, framed, grid, item, mulberry32, pair, request, shuffle, stocked } from "./outfit-fixtures";

const now = "2026-12-07T08:00:00.000Z";

describe("OutfitComposer", () => {
  it("thiếu ngân sách trả NEED_INFO và hỏi ngân sách trước", async () => {
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: SESSION }, deps([]));
    expect(result.status).toBe("NEED_INFO");
    expect(result.questions).toEqual(["ASK_BUDGET", "ASK_OCCASION"]);
  });

  it("có dịp nhưng thiếu ngân sách chỉ hỏi ngân sách", async () => {
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: SESSION, occasion: "play" }, deps(pair()));
    expect(result.questions).toEqual(["ASK_BUDGET"]);
  });

  it("có ngân sách nhưng thiếu dịp và anchor thì hỏi dịp", async () => {
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: SESSION, budget_max: 400000 }, deps(pair()));
    expect(result.questions).toEqual(["ASK_OCCASION"]);
  });

  it("có anchor mà thiếu ngân sách vẫn hỏi ngân sách", async () => {
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: SESSION, anchor_sku: "TEST-TOP-001" }, deps(pair()));
    expect(result.questions).toEqual(["ASK_BUDGET"]);
  });

  it("sai kiểu thì INVALID_INPUT và không lặp giá trị khách gửi", async () => {
    const secret = "khach-gui-bi-mat-999";
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: SESSION, occasion: secret }, deps(pair()));
    expect(result.status).toBe("INVALID_INPUT");
    expect(result.issues?.[0]?.path).toBe("occasion");
    expect(JSON.stringify(result)).not.toContain(secret);
  });

  it("từ chối trường lạ", async () => {
    const result = await runOutfitComposer({ ...request(), height: 170 }, deps(pair()));
    expect(result.status).toBe("INVALID_INPUT");
    expect(result.issues?.some((issue) => issue.path === "height" || issue.code === "unrecognized_keys")).toBe(true);
    expect(JSON.stringify(result)).not.toContain("170");
  });

  it("outfit chính không vượt ngân sách", async () => {
    const result = await runOutfitComposer(request(), deps(pair()));
    expect(result.status).toBe("OK");
    for (const outfit of result.outfits.filter((row) => row.label !== "NANG_CAP")) {
      expect(outfit.total_price).toBeLessThanOrEqual(500000);
      expect(outfit.over_budget).toBe(false);
    }
  });

  it("tắt nâng cấp thì không có NANG_CAP", async () => {
    const result = await runOutfitComposer(request(), deps(pair()));
    expect(result.outfits.some((outfit) => outfit.label === "NANG_CAP")).toBe(false);
  });

  it("bật nâng cấp thì tối đa một bộ và ghi số tiền vượt", async () => {
    const items = [
      ...pair(),
      item({ sku: "TEST-TOP-009", slot: "top", price: 300000, productKey: "TOP9" }),
      item({ sku: "TEST-BOTTOM-009", slot: "bottom", price: 260000, productKey: "BOT9", colorFamily: "beige" }),
    ];
    const result = await runOutfitComposer(request({ budget_max: 400000 }), {
      ...deps(items),
      config: { ...framed(), upgradeEnabled: true },
    });
    const upgrades = result.outfits.filter((outfit) => outfit.label === "NANG_CAP");
    expect(upgrades.length).toBeLessThanOrEqual(1);
    const mains = result.outfits.filter((outfit) => outfit.label !== "NANG_CAP");
    expect(mains.length).toBeLessThanOrEqual(3);
    if (upgrades[0]) {
      expect(upgrades[0].over_budget).toBe(true);
      expect(upgrades[0].over_budget_vnd).toBe(upgrades[0].total_price - 400000);
      expect(upgrades[0].total_price).toBeLessThanOrEqual(440000);
    }
  });

  it("xáo catalog lớn vẫn ra cùng thứ tự khi nhiều bộ cùng điểm", async () => {
    const items = [1, 2, 3, 4].flatMap((index) => [
      item({ sku: `TEST-TOP-00${index}`, slot: "top", price: 100000, colorFamily: null, fit: null, occasions: [], styles: [], productKey: `T${index}` }),
      item({ sku: `TEST-BOTTOM-00${index}`, slot: "bottom", price: 100000, colorFamily: null, fit: null, occasions: [], styles: [], productKey: `B${index}` }),
    ]);
    const config = { ...framed(), weights: { ...OUTFIT_CONFIG_V0.weights, budget: 0 } };
    const rand = mulberry32(7);
    const left = await runOutfitComposer(request({ n_outfits: 3 }), deps(items, { config }));
    const right = await runOutfitComposer(request({ n_outfits: 3 }), deps(shuffle(rand, items), { config }));
    expect(left.outfits.length).toBeGreaterThan(1);
    expect(new Set(left.outfits.map((outfit) => outfit.score)).size).toBe(1);
    expect(JSON.stringify(right)).toBe(JSON.stringify(left));
  });

  it("hai bộ bằng điểm thì giá thấp đứng trước", async () => {
    const items = [
      item({ sku: "TEST-TOP-001", slot: "top", price: 100000, colorFamily: null, fit: null, occasions: [], styles: [] }),
      item({ sku: "TEST-BOTTOM-002", slot: "bottom", price: 120000, colorFamily: null, fit: null, occasions: [], styles: [] }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", price: 80000, colorFamily: null, fit: null, occasions: [], styles: [] }),
    ];
    const result = await runOutfitComposer(request(), {
      ...deps(items),
      config: { ...framed(), weights: { ...OUTFIT_CONFIG_V0.weights, budget: 0 } },
    });
    const prices = result.outfits.filter((outfit) => !outfit.over_budget).map((outfit) => outfit.total_price);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });

  it("catalog lớn không vượt số lần đánh giá", async () => {
    const items = [...grid("top", 60, 50000), ...grid("bottom", 60, 50000), ...grid("outer", 60, 40000), ...grid("accessory", 60, 20000)];
    const result = await runOutfitComposer(request({ budget_max: 200000 }), {
      ...deps(items),
      config: framed([["top", "bottom", "outer", "accessory"]]),
    });
    expect(result.stats.evaluations).toBeLessThanOrEqual(evaluationCap(OUTFIT_CONFIG_V0, 4));
    expect(result.stats.evaluations).toBeGreaterThan(0);
  });

  it("lõi không gọi Math.random hay Date.now", async () => {
    const random = vi.spyOn(Math, "random").mockImplementation(() => { throw new Error("random"); });
    const clock = vi.spyOn(Date, "now").mockImplementation(() => { throw new Error("now"); });
    const result = await runOutfitComposer(request(), deps(pair()));
    expect(result.status).toBe("OK");
    expect(random).not.toHaveBeenCalled();
    expect(clock).not.toHaveBeenCalled();
    random.mockRestore();
    clock.mockRestore();
  });

  it("không chứa SKU bị loại, màu tránh, hàng hết, demo hay hai món cùng vị trí", async () => {
    const items = [
      ...pair(),
      item({ sku: "TEST-DEMO-001", slot: "top", isDemo: true, price: 1000, productKey: "DEMO" }),
      item({ sku: "TEST-HIDE-001", slot: "top", saleStatus: "HIDDEN", price: 1000, productKey: "HIDE" }),
      item({ sku: "TEST-RED-001", slot: "top", colorFamily: "red", price: 1000, productKey: "RED" }),
      item({ sku: "TEST-OUT-001", slot: "bottom", price: 1000, productKey: "OUT" }),
    ];
    const stock = stocked(items, { "TEST-OUT-001": 0 });
    const result = await runOutfitComposer(request({ exclude_skus: ["TEST-TOP-001"], color_avoid: ["red"] }), deps(items, { stock }));
    const skus = result.outfits.flatMap((outfit) => outfit.items.map((row) => row.sku));
    expect(skus).not.toContain("TEST-TOP-001");
    expect(skus).not.toContain("TEST-DEMO-001");
    expect(skus).not.toContain("TEST-HIDE-001");
    expect(skus).not.toContain("TEST-RED-001");
    expect(skus).not.toContain("TEST-OUT-001");
    for (const outfit of result.outfits) {
      const slots = outfit.items.map((row) => row.slot);
      expect(new Set(slots).size).toBe(slots.length);
    }
  });

  it("mỗi số hạng điểm nằm trong 0 đến 1 và tổng trọng số bằng 1", () => {
    expect(weightSum()).toBeCloseTo(1, 6);
    const rand = mulberry32(3);
    for (let index = 0; index < 200; index += 1) {
      const colors = [pick(rand, ["black", "red", "blue", "white"]), pick(rand, ["beige", "green", "navy"])];
      expect(colorHarmony(colors).value).toBeGreaterThanOrEqual(0);
      expect(colorHarmony(colors).value).toBeLessThanOrEqual(1);
      expect(formBalance(pick(rand, ["slim", "regular", "loose"]), pick(rand, ["slim", "regular", "loose"]))).toBeLessThanOrEqual(1);
      expect(budgetFit(Math.floor(rand() * 1000), 100, 500)).toBeLessThanOrEqual(1);
      expect(occasionMatch([{ occasions: ["play"], styles: ["basic"] }], "play", ["basic"])).toBeLessThanOrEqual(1);
      expect(sizeConfidence(["high", "low"])).toBeGreaterThanOrEqual(0);
    }
    expect(colorHarmony(["black", "white"])).toEqual({ value: 0.8, reason: "COLOR_NEUTRAL" });
    expect(colorHarmony(["black", "red"])).toEqual({ value: 1, reason: "COLOR_ONE_ACCENT" });
    expect(colorHarmony(["red", "blue"])).toEqual({ value: 0.5, reason: "COLOR_MIXED" });
    expect(colorHarmony(["red", "blue", "green"])).toEqual({ value: 0.2, reason: "COLOR_MIXED" });
    expect(formBalance("loose", "regular")).toBe(1);
    expect(formBalance("regular", "regular")).toBe(0.8);
    expect(formBalance("slim", "slim")).toBe(0.7);
    expect(formBalance("loose", "loose")).toBe(0.3);
    expect(sizeConfidence(["high", "low"])).toBe(0.4);
    expect(businessBoost([{ campaign: false }], { ...OUTFIT_CONFIG_V0, overstockThreshold: null })).toBe(0);
  });

  it("size_unknown không suy size và hỏi tiếp", async () => {
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" } }), deps(pair()));
    expect(result.flags).toContain("size_unknown");
    expect(result.follow_up).toEqual(["ASK_SIZE"]);
    expect(result.outfits[0]?.items.every((row) => row.size == null && row.size_status === "unknown")).toBe(true);
    expect(JSON.stringify(result.outfits)).not.toContain('"size":"M"');
  });

  it("size gần được ghi rõ", async () => {
    const items = [
      item({ sku: "TEST-TOP-L", slot: "top", size: "L", productKey: "TOP" }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", size: "M", productKey: "BOTTOM", colorFamily: "beige" }),
    ];
    const result = await runOutfitComposer(request(), deps(items));
    const top = result.outfits[0]?.items.find((row) => row.slot === "top");
    expect(top?.size_status).toBe("near");
    expect(top?.size).toBe("L");
    expect(top?.size_offered).toBe("L");
  });

  it("quà tặng chỉ lấy freesize hoặc phụ kiện và không có voucher", async () => {
    const items = [
      ...pair(),
      item({ sku: "TEST-GIFT-001", slot: "top", sizeRun: "freesize", size: null, productKey: "GIFT" }),
      item({ sku: "TEST-GIFT-002", slot: "bottom", sizeRun: "freesize", size: null, colorFamily: "beige", productKey: "GIFTB" }),
      item({ sku: "TEST-ACC-001", slot: "accessory", sizeRun: null, size: null, price: 50000, productKey: "ACC", fit: null }),
    ];
    const result = await runOutfitComposer(request({ gift: true, size_profile: { confidence: "unknown" } }), deps(items));
    expect(result.flags).toContain("gift");
    const text = JSON.stringify(result);
    expect(text.toLowerCase()).not.toContain("voucher");
    expect(text).not.toContain("mã giảm");
    for (const outfit of result.outfits) {
      for (const row of outfit.items) {
        const source = items.find((candidate) => candidate.sku === row.sku);
        expect(source?.slot === "accessory" || source?.sizeRun === "freesize").toBe(true);
      }
    }
  });

  it("quà thiếu thuộc tính size_run thì không đoán", async () => {
    const items = [item({ sku: "TEST-TOP-001", slot: "top", sizeRun: null }), item({ sku: "TEST-BOTTOM-001", slot: "bottom", sizeRun: null, colorFamily: "beige" })];
    const result = await runOutfitComposer(request({ gift: true }), deps(items));
    expect(["NO_MATCH", "NEED_INFO"]).toContain(result.status);
    expect(result.outfits).toEqual([]);
  });

  it("id outfit ổn định theo SKU đã sắp", async () => {
    const first = await runOutfitComposer(request(), deps(pair()));
    const second = await runOutfitComposer(request(), deps([...pair()].reverse()));
    expect(second.outfits[0]?.id).toBe(first.outfits[0]?.id);
  });

  it("checked_at lấy giờ được truyền vào", async () => {
    const result = await runOutfitComposer(request(), deps(pair()));
    expect(result.checked_at).toBe("2026-12-07T08:00:00.000Z");
    expect(result.config_version).toBe("v0");
  });

  it("luật mềm không loại bộ", () => {
    const verdict = evaluateRules(pair(), [
      { id: "soft-color", priority: 1, active: true, constraints: [{ type: "color", severity: "soft", effect: "deny", color: "black" }] },
    ], { colorAvoid: [], exclude: [] });
    expect(verdict.hard).toBe(false);
    expect(verdict.penalty).toBeGreaterThan(0);
  });

  it("cờ rỗng hoặc sai thì tắt", () => {
    expect(outfitComposerEnabled({ OUTFIT_COMPOSER_ENABLED: "" })).toBe(false);
    expect(outfitComposerEnabled({ OUTFIT_COMPOSER_ENABLED: "0" })).toBe(false);
  });

  it("thiếu size vẫn trả outfit khi còn hàng", async () => {
    const result = await runOutfitComposer(request({ size_profile: undefined }), deps(pair()));
    expect(result.status).toBe("OK");
    expect(result.flags).toContain("size_unknown");
  });

  it("không có chuỗi khớp nhu cầu trong fallback", async () => {
    const result = await runOutfitComposer(request(), deps([], { catalog: { async listCandidates() { throw new Error("down"); } } }));
    expect(JSON.stringify(result)).not.toContain("khớp nhu cầu");
  });

  it("hai món cùng slot bị luật cố định chặn", () => {
    const rows = [item({ sku: "TEST-TOP-001", slot: "top" }), item({ sku: "TEST-TOP-002", slot: "top", productKey: "T2" })];
    expect(evaluateRules(rows, [], { colorAvoid: [], exclude: [] }).hard).toBe(true);
  });

  it("anchor demo, ẩn, hết hàng và không tồn tại trả cùng một kết quả", async () => {
    const base = pair();
    const cases = [
      [...base, item({ sku: "ANCHOR", slot: "top", isDemo: true, productKey: "A" })],
      [...base, item({ sku: "ANCHOR", slot: "top", saleStatus: "HIDDEN", productKey: "A" })],
      base,
      [...base, item({ sku: "ANCHOR", slot: "top", productKey: "A" })],
    ];
    const stocks = [stocked(cases[0]), stocked(cases[1]), stocked(cases[2]), stocked(cases[3], { ANCHOR: 0 })];
    const results = [];
    for (let index = 0; index < cases.length; index += 1) {
      results.push(await runOutfitComposer(request({ anchor_sku: "ANCHOR", occasion: undefined }), deps(cases[index], { stock: stocks[index] })));
    }
    expect(results[0].status).toBe("ANCHOR_UNAVAILABLE");
    expect(JSON.stringify(results[1])).toBe(JSON.stringify(results[0]));
    expect(JSON.stringify(results[2])).toBe(JSON.stringify(results[0]));
    expect(JSON.stringify(results[3])).toBe(JSON.stringify(results[0]));
    expect(JSON.stringify(results[0])).not.toContain("demo");
  });

  it("nới ngân sách trước rồi mới tới màu và style", async () => {
    const items = [
      item({ sku: "TEST-TOP-001", slot: "top", price: 400000, colorFamily: "red", styles: ["street"], productKey: "TOP" }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", price: 50000, colorFamily: "beige", styles: ["basic"], productKey: "BOTTOM" }),
    ];
    const result = await runOutfitComposer(request({ budget_max: 500000, color_prefs: ["black"], style_tags: ["formal"] }), deps(items));
    expect(result.relaxations[0]).toBe("BUDGET_REDISTRIBUTE");
    expect(result.relaxations).toContain("COLOR_PREFS");
  });

  it("không nới màu cần tránh dù hết ứng viên", async () => {
    const items = pair().map((row) => ({ ...row, colorFamily: "red" }));
    const result = await runOutfitComposer(request({ color_avoid: ["red"] }), deps(items));
    expect(result.status).toBe("NO_MATCH");
    expect(JSON.stringify(result.outfits)).not.toContain("TEST-TOP-001");
  });

  it("NO_MATCH trả min_budget_needed xác định", async () => {
    const items = [
      item({ sku: "TEST-TOP-001", slot: "top", price: 400000, productKey: "TOP" }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", price: 300000, colorFamily: "beige", productKey: "BOTTOM" }),
    ];
    const result = await runOutfitComposer(request({ budget_max: 100000 }), deps(items));
    expect(result.status).toBe("NO_MATCH");
    expect(result.hints?.min_budget_needed).toBe(700000);
  });

  it("hai outfit chung tối đa một món chính và mỗi bộ một nhãn", async () => {
    const items = [
      item({ sku: "TEST-TOP-001", slot: "top", price: 100000, productKey: "T1" }),
      item({ sku: "TEST-TOP-002", slot: "top", price: 110000, colorFamily: "white", productKey: "T2" }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", price: 100000, colorFamily: "beige", productKey: "B1" }),
      item({ sku: "TEST-BOTTOM-002", slot: "bottom", price: 90000, colorFamily: "gray", productKey: "B2" }),
    ];
    const result = await runOutfitComposer(request({ n_outfits: 2 }), deps(items));
    const mains = result.outfits.filter((outfit) => outfit.label !== "NANG_CAP");
    if (mains.length === 2) {
      const shared = mains[0].items.filter((row) => ["top", "bottom", "dress"].includes(row.slot) && mains[1].items.some((other) => other.sku === row.sku));
      expect(shared.length).toBeLessThanOrEqual(1);
    }
    for (const outfit of mains) {
      expect(outfit.label == null || ["AN_TOAN", "TIET_KIEM", "NOI_BAT"].includes(outfit.label)).toBe(true);
    }
    expect(mains.filter((outfit) => outfit.label === "AN_TOAN").length).toBeLessThanOrEqual(1);
    expect(mains.filter((outfit) => outfit.label === "NOI_BAT")).toEqual([]);
  });

  it("hết hàng ở bước 8 được đổi bằng phương án còn hàng", async () => {
    const items = [
      ...pair(),
      item({ sku: "TEST-TOP-002", slot: "top", price: 160000, colorFamily: "white", productKey: "TOP2" }),
    ];
    let calls = 0;
    const result = await runOutfitComposer(request(), deps(items, {
      inventory: { async available(skus) {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-TOP-001", 0);
        for (const sku of skus) if (!map.has(sku)) map.set(sku, 0);
        return map;
      } },
    }));
    const skus = result.outfits.flatMap((outfit) => outfit.items.map((row) => row.sku));
    expect(skus).not.toContain("TEST-TOP-001");
    expect(result.outfits[0]?.total_price).toBeLessThanOrEqual(500000);
    expect(result.checked_at).toBe(now);
  });

  it("bước 8 chỉ hỏi SKU của bộ đã chọn, không hỏi cả catalog", async () => {
    const items = [...pair(), item({ sku: "TEST-DRESS-EXTRA", slot: "dress", productKey: "DRESS", price: 10000 })];
    let second: string[] = [];
    await runOutfitComposer(request(), deps(items, {
      inventory: { async available(skus) {
        if (second.length === 0 && skus.length < items.length) second = skus;
        return stocked(items);
      } },
    }));
    expect(second.length).toBeGreaterThan(0);
    expect(second).not.toContain("TEST-DRESS-EXTRA");
  });

  it("hết phương án thay thì bỏ outfit", async () => {
    let calls = 0;
    const items = pair();
    const result = await runOutfitComposer(request(), deps(items, {
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-TOP-001", 0);
        return map;
      } },
    }));
    expect(result.status).toBe("NO_MATCH");
  });

  it("catalog lỗi thì FALLBACK", async () => {
    const result = await runOutfitComposer(request(), deps([], { catalog: { async listCandidates() { throw new Error("down"); } } }));
    expect(result.status).toBe("FALLBACK");
    expect(result.fallback?.reason).toBe("CATALOG_ERROR");
  });

  it("tồn kho lỗi thì FALLBACK", async () => {
    const result = await runOutfitComposer(request(), deps(pair(), { inventory: { async available() { throw new Error("down"); } } }));
    expect(result.fallback?.reason).toBe("INVENTORY_ERROR");
  });

  it("quá hạn thì FALLBACK TIMEOUT", async () => {
    vi.useFakeTimers();
    const pending = runOutfitComposer(request(), deps([], { catalog: { listCandidates: () => new Promise(() => undefined) } }));
    await vi.advanceTimersByTimeAsync(2000);
    const result = await pending;
    expect(result.fallback?.reason).toBe("TIMEOUT");
    vi.useRealTimers();
  });

  it("cờ tắt thì DISABLED và không gọi cổng", async () => {
    const catalog = vi.fn(async () => pair());
    const inventory = vi.fn(async () => stocked(pair()));
    const result = await runOutfitComposer(request(), { ...deps(pair()), catalog: { listCandidates: catalog }, inventory: { available: inventory }, env: {} });
    expect(result.status).toBe("DISABLED");
    expect(catalog).not.toHaveBeenCalled();
    expect(inventory).not.toHaveBeenCalled();
    expect(outfitComposerEnabled({ OUTFIT_COMPOSER_ENABLED: "1" })).toBe(true);
    expect(outfitComposerEnabled({})).toBe(false);
    expect(outfitComposerEnabled({ OUTFIT_COMPOSER_ENABLED: "true" })).toBe(false);
  });

  it("log không chứa số đo, liên hệ hay ngân sách", () => {
    const result = {
      request_id: "req-1", status: "OK" as const, outfits: [], flags: [], relaxations: [], follow_up: [], questions: [], hints: null, fallback: null, checked_at: now, config_version: "v0", rules_version: "none", catalog_snapshot: "none", stats: { evaluations: 0, truncated: false },
    };
    const record = buildOutfitLogRecord(result, { session_ref: SESSION, occasion: "play", style_tags: ["basic"], color_prefs: ["black"], candidate_count: 2, latency_ms: 12 });
    const text = JSON.stringify(record);
    expect(text).not.toMatch(/height|weight|cao|nặng|phone|email|sdt/i);
    expect(text).not.toContain("888888");
    expect(hashSessionRef("session-1", "key")).toBe(hashSessionRef("session-1", "key"));
    expect(() => hashSessionRef("session-1", "")).toThrow(/OUTFIT_LOG_HMAC_KEY/);
  });

  it("luật deny thắng allow", () => {
    const rows = pair();
    const verdict = evaluateRules(rows, [
      { id: "allow-color", priority: 10, active: true, constraints: [{ type: "color", severity: "hard", effect: "allow", color: "black" }] },
      { id: "deny-color", priority: 1, active: true, constraints: [{ type: "color", severity: "hard", effect: "deny", color: "black" }] },
    ], { colorAvoid: [], exclude: [] });
    expect(verdict.hard).toBe(true);
  });

  it("mọi outfit chính của 200 seed không vượt ngân sách và không gọi random trong lõi", async () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const rand = mulberry32(seed);
      const budget = 200000;
      const items = [0, 1, 2].flatMap((index) => [
        item({ sku: `TEST-TOP-${seed}-${index}`, slot: "top", price: 10000 + Math.floor(rand() * 20000), productKey: `T${seed}${index}`, colorFamily: pick(rand, ["black", "white", "red"]) }),
        item({ sku: `TEST-BOTTOM-${seed}-${index}`, slot: "bottom", price: 10000 + Math.floor(rand() * 20000), productKey: `B${seed}${index}`, colorFamily: "beige" }),
      ]);
      const result = await runOutfitComposer(request({ budget_max: budget, exclude_skus: [items[0].sku] }), deps(shuffle(rand, items), { config: framed() }));
      expect(result.status).toBe("OK");
      for (const outfit of result.outfits.filter((row) => row.label !== "NANG_CAP")) {
        expect(outfit.total_price).toBeLessThanOrEqual(budget);
        expect(outfit.items.map((row) => row.sku)).not.toContain(items[0].sku);
      }
    }
  });

  it("cắt beam theo điểm nên bộ tốt nhất không bị loại vì SKU đứng cuối", async () => {
    const tops = Array.from({ length: 30 }, (_, index) => item({
      sku: `TEST-TOP-${String(index + 1).padStart(3, "0")}`,
      slot: "top",
      price: 80000,
      colorFamily: null,
      occasions: [],
      styles: [],
      fit: null,
      productKey: `TOP-${index + 1}`,
    }));
    const bottoms = Array.from({ length: 30 }, (_, index) => item({
      sku: `TEST-BOTTOM-${String(index + 1).padStart(3, "0")}`,
      slot: "bottom",
      price: 80000,
      colorFamily: null,
      occasions: [],
      styles: [],
      fit: null,
      productKey: `BOTTOM-${index + 1}`,
    }));
    tops[29] = item({ sku: "TEST-TOP-030", slot: "top", price: 90000, colorFamily: "black", occasions: ["play"], styles: ["basic"], productKey: "TOP-BEST" });
    bottoms[29] = item({ sku: "TEST-BOTTOM-030", slot: "bottom", price: 90000, colorFamily: "beige", occasions: ["play"], styles: ["basic"], productKey: "BOTTOM-BEST" });
    const items = [...tops, ...bottoms];
    const narrow = await runOutfitComposer(request({ n_outfits: 1 }), deps(items, { config: { ...framed(), beamWidth: 200 } }));
    const wide = await runOutfitComposer(request({ n_outfits: 1 }), deps(items, { config: { ...framed(), beamWidth: 5000 } }));
    expect(narrow.outfits[0]?.items.map((row) => row.sku).sort()).toEqual(["TEST-BOTTOM-030", "TEST-TOP-030"]);
    expect(narrow.outfits[0]?.id).toBe(wide.outfits[0]?.id);
    expect(narrow.outfits[0]?.score).toBe(wide.outfits[0]?.score);
    expect(narrow.stats.evaluations).toBeLessThanOrEqual(evaluationCap({ topK: 30, beamWidth: 200 }, 2));
  });

  it("beam 3 vị trí vẫn giữ bộ điểm cao khi SKU đứng cuối", async () => {
    const slotOf = (slot: "top" | "bottom" | "outer", count: number) => Array.from({ length: count }, (_, index) => item({
      sku: `TEST-${slot.toUpperCase()}-${String(index + 1).padStart(3, "0")}`,
      slot,
      price: 40000,
      colorFamily: null,
      occasions: [],
      styles: [],
      fit: null,
      productKey: `${slot}-${index + 1}`,
    }));
    const tops = slotOf("top", 10);
    const bottoms = slotOf("bottom", 10);
    const outers = slotOf("outer", 10);
    tops[9] = item({ sku: "TEST-TOP-010", slot: "top", price: 30000, colorFamily: "black", occasions: ["play"], styles: ["basic"], productKey: "TOP-BEST" });
    bottoms[9] = item({ sku: "TEST-BOTTOM-010", slot: "bottom", price: 30000, colorFamily: "beige", occasions: ["play"], styles: ["basic"], productKey: "BOTTOM-BEST" });
    outers[9] = item({ sku: "TEST-OUTER-010", slot: "outer", price: 30000, colorFamily: "navy", occasions: ["play"], styles: ["basic"], productKey: "OUTER-BEST" });
    const items = [...tops, ...bottoms, ...outers];
    const narrow = await runOutfitComposer(request({ n_outfits: 1, budget_max: 200000 }), deps(items, { config: { ...framed([["top", "bottom", "outer"]]), beamWidth: 200 } }));
    const wide = await runOutfitComposer(request({ n_outfits: 1, budget_max: 200000 }), deps(items, { config: { ...framed([["top", "bottom", "outer"]]), beamWidth: 5000 } }));
    expect(narrow.outfits[0]?.id).toBe(wide.outfits[0]?.id);
    expect(narrow.outfits[0]?.items.map((row) => row.sku).sort()).toEqual(["TEST-BOTTOM-010", "TEST-OUTER-010", "TEST-TOP-010"]);
  });

  it("hết size đúng thì không trả size cách hai bậc", async () => {
    const items = [
      item({ sku: "TEST-TOP-M", slot: "top", size: "M", productKey: "SHIRT", price: 100000 }),
      item({ sku: "TEST-TOP-XL", slot: "top", size: "XL", productKey: "SHIRT", price: 90000 }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", size: "M", productKey: "PANT", colorFamily: "beige" }),
    ];
    let calls = 0;
    const result = await runOutfitComposer(request(), deps(items, {
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-TOP-M", 0);
        return map;
      } },
    }));
    expect(result.status).toBe("NO_MATCH");
    expect(JSON.stringify(result.outfits)).not.toContain("TEST-TOP-XL");
  });

  it("phương án bị luật cứng thì đổi sang phương án kế", async () => {
    const items = [
      item({ sku: "TEST-TOP-001", slot: "top", colorFamily: "black", productKey: "A", price: 100000 }),
      item({ sku: "TEST-TOP-RED", slot: "top", colorFamily: "red", productKey: "RED", price: 90000 }),
      item({ sku: "TEST-TOP-WHITE", slot: "top", colorFamily: "white", productKey: "WHITE", price: 120000 }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", colorFamily: "beige", productKey: "B" }),
    ];
    let calls = 0;
    const result = await runOutfitComposer(request(), deps(items, {
      rules: [{ id: "no-red", priority: 1, active: true, constraints: [{ type: "color", severity: "hard", effect: "deny", color: "red" }] }],
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-TOP-001", 0);
        return map;
      } },
    }));
    const skus = result.outfits.flatMap((outfit) => outfit.items.map((row) => row.sku));
    expect(skus).toContain("TEST-TOP-WHITE");
    expect(skus).not.toContain("TEST-TOP-RED");
    expect(skus).not.toContain("TEST-TOP-001");
  });

  it("quà tặng chỉ đổi sang freesize", async () => {
    const items = [
      item({ sku: "TEST-TOP-FREE", slot: "top", sizeRun: "freesize", size: null, productKey: "FREE", price: 100000 }),
      item({ sku: "TEST-TOP-SIZED", slot: "top", size: "M", productKey: "SIZED", price: 50000 }),
      item({ sku: "TEST-TOP-FREE-2", slot: "top", sizeRun: "freesize", size: null, productKey: "FREE2", price: 110000 }),
      item({ sku: "TEST-BOTTOM-FREE", slot: "bottom", sizeRun: "freesize", size: null, colorFamily: "beige", productKey: "BOT" }),
    ];
    let calls = 0;
    const result = await runOutfitComposer(request({ gift: true }), deps(items, {
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-TOP-FREE", 0);
        return map;
      } },
    }));
    const skus = result.outfits.flatMap((outfit) => outfit.items.map((row) => row.sku));
    expect(skus).toContain("TEST-TOP-FREE-2");
    expect(skus).not.toContain("TEST-TOP-SIZED");
  });

  it("chưa biết size thì giữ nhóm màu được chọn, không chọn SKU", async () => {
    const shirt = (color: string, size: string, price: number) => item({
      sku: `TEST-${color}-${size}`,
      slot: "top",
      productKey: "SHIRT",
      colorFamily: color,
      size,
      price,
    });
    const items = [
      shirt("black", "S", 40000),
      shirt("black", "M", 50000),
      shirt("white", "S", 80000),
      shirt("white", "M", 90000),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", productKey: "PANT", colorFamily: "white", size: "M" }),
    ];
    const ask = request({ size_profile: { confidence: "unknown" }, color_prefs: ["white"] });
    const forward = await runOutfitComposer(ask, deps(items));
    const backward = await runOutfitComposer(ask, deps([...items].reverse()));
    const top = forward.outfits[0]?.items.find((row) => row.slot === "top");
    expect(top?.sku).toBeNull();
    expect(top?.size).toBeNull();
    expect(top?.color_family).toBe("white");
    expect(top?.product_key).toBe("SHIRT");
    expect(top?.available_sizes).toEqual(["S", "M"]);
    expect(top?.price).toBe(80000);
    expect(top?.price_max).toBe(90000);
    expect(forward.relaxations).not.toContain("COLOR_PREFS");
    expect(forward.follow_up).toContain("ASK_SIZE");
    expect(JSON.stringify(backward.outfits)).toBe(JSON.stringify(forward.outfits));
    expect(JSON.stringify(forward.outfits)).not.toMatch(/TEST-(black|white)-(S|M)/);
  });

  it("config mặc định chưa có khung thì NO_MATCH và không nới", async () => {
    const result = await runOutfitComposer(request(), deps(pair(), { config: OUTFIT_CONFIG_V0 }));
    expect(result.status).toBe("NO_MATCH");
    expect(result.flags).toContain("FRAMES_UNCONFIGURED");
    expect(result.hints?.relax_options).toEqual([]);
  });

  it("khung có slot chưa chia ngân sách thì không bịa trần slot", async () => {
    const items = [
      item({ sku: "TEST-TOP-001", slot: "top", price: 50000, productKey: "TOP" }),
      item({ sku: "TEST-DRESS-001", slot: "dress", price: 400000, productKey: "DRESS", colorFamily: "beige" }),
    ];
    const result = await runOutfitComposer(request({ budget_max: 500000 }), deps(items, { config: framed([["top", "dress"]]) }));
    expect(result.status).toBe("OK");
    expect(result.outfits[0]?.total_price).toBe(450000);
    expect(result.outfits[0]?.total_price).toBeLessThanOrEqual(500000);
    expect(result.relaxations).not.toContain("BUDGET_REDISTRIBUTE");
  });

  it("anchor không có khung chứa slot thì không bịa khung", async () => {
    const items = [...pair(), item({ sku: "TEST-BAG-001", slot: "accessory", productKey: "BAG", size: null, sizeRun: "freesize" })];
    const result = await runOutfitComposer(request({ anchor_sku: "TEST-BAG-001" }), deps(items, { config: framed([["top", "bottom"]]) }));
    expect(result.status).toBe("NO_MATCH");
    expect(result.flags).toContain("FRAMES_UNCONFIGURED");
  });

  it("NO_MATCH sau khi đã tìm thì liệt kê nới đã thử", async () => {
    const items = pair().map((row) => ({ ...row, colorFamily: "red" }));
    const result = await runOutfitComposer(request({ color_avoid: ["red"], color_prefs: ["black"], style_tags: ["formal"] }), deps(items));
    expect(result.status).toBe("NO_MATCH");
    expect(result.flags).not.toContain("FRAMES_UNCONFIGURED");
    expect(result.hints?.relax_options).toContain("BUDGET_REDISTRIBUTE");
    expect(result.hints?.relax_options).toContain("COLOR_PREFS");
  });

  it("số điện thoại trong color_prefs bị từ chối và không vào log", async () => {
    const result = await runOutfitComposer(request({ color_prefs: ["0909123456"] }), deps(pair()));
    expect(result.status).toBe("INVALID_INPUT");
    expect(result.issues?.[0]?.path).toBe("color_prefs.0");
    expect(JSON.stringify(result)).not.toContain("0909123456");
    expect(() => buildOutfitLogRecord({ ...result, stats: { evaluations: 0, truncated: false } }, { session_ref: SESSION, color_prefs: ["0909123456"], candidate_count: 0, latency_ms: 1 })).toThrow(/mã màu/);
  });

  it("chạm trần đếm thì truncated", async () => {
    const items = [...grid("top", 8, 20000), ...grid("bottom", 8, 20000)];
    const result = await runOutfitComposer(request({ budget_max: 100000 }), deps(items, { config: { ...framed(), topK: 2, beamWidth: 1 } }));
    expect(result.stats.truncated).toBe(true);
    expect(result.stats.evaluations).toBeLessThanOrEqual(evaluationCap({ topK: 2, beamWidth: 1 }, 2));
  });

  it("luật mẫu chặn hai họa tiết đậm", async () => {
    const items = [
      item({ sku: "TEST-TOP-001", slot: "top", patternLevel: "bold", productKey: "T" }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", patternLevel: "bold", colorFamily: "beige", productKey: "B" }),
      item({ sku: "TEST-BOTTOM-002", slot: "bottom", patternLevel: "plain", colorFamily: "gray", productKey: "B2" }),
    ];
    const rules = [
      { id: "one-bold", priority: 10, active: true, constraints: [{ type: "pattern", severity: "hard" as const, effect: "deny" as const, pattern: "bold" as const, max: 1 }] },
      { id: "work-no-sport", priority: 5, active: true, constraints: [{ type: "occasion", severity: "hard" as const, effect: "deny" as const, occasion: "sport" }] },
      { id: "soft-fit", priority: 1, active: true, constraints: [{ type: "style", severity: "soft" as const, effect: "deny" as const, style: "street" }] },
    ];
    const result = await runOutfitComposer(request(), deps(items, { rules }));
    const bottoms = result.outfits.flatMap((outfit) => outfit.items.filter((row) => row.slot === "bottom").map((row) => row.sku));
    expect(bottoms).toContain("TEST-BOTTOM-002");
    expect(bottoms).not.toContain("TEST-BOTTOM-001");
    const plain = pair();
    const withoutSport = await runOutfitComposer(request(), deps(plain));
    const withSport = await runOutfitComposer(request(), deps(plain, { rules: rules.filter((rule) => rule.id === "work-no-sport") }));
    expect(withSport.outfits.map((outfit) => [outfit.id, outfit.score])).toEqual(withoutSport.outfits.map((outfit) => [outfit.id, outfit.score]));
    const street = [
      item({ sku: "TEST-TOP-STREET", slot: "top", styles: ["street"], productKey: "TS" }),
      item({ sku: "TEST-BOTTOM-PLAIN", slot: "bottom", colorFamily: "beige", styles: ["basic"], productKey: "BP" }),
    ];
    const open = await runOutfitComposer(request(), deps(street));
    const soft = await runOutfitComposer(request(), deps(street, { rules: rules.filter((rule) => rule.id === "soft-fit") }));
    expect((open.outfits[0]?.score ?? 0) - (soft.outfits[0]?.score ?? 0)).toBeCloseTo(OUTFIT_CONFIG_V0.softPenalty, 5);
  });

  it("nhiều biến thể cùng sản phẩm gom một nhóm khi chưa biết size", async () => {
    const items = ["S", "M", "L"].map((size, index) => item({ sku: `TEST-TOP-${size}`, slot: "top", size, productKey: "SHIRT", price: 100000 + index, colorFamily: "black" })).concat([
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", productKey: "PANT", colorFamily: "beige" }),
    ]);
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" } }), deps(items));
    const top = result.outfits[0]?.items.find((row) => row.slot === "top");
    expect(top?.sku).toBeNull();
    expect(top?.available_sizes).toEqual(["S", "M", "L"]);
    expect(top?.price).toBe(100000);
  });

  it("luật quá hạn thì TIMEOUT", async () => {
    vi.useFakeTimers();
    const hung = runOutfitComposer(request(), {
      ...deps(pair()),
      rules: { activeRules: () => new Promise(() => undefined) },
    });
    await vi.advanceTimersByTimeAsync(2000);
    const result = await hung;
    expect(result.fallback?.reason).toBe("TIMEOUT");
    vi.useRealTimers();
  });

  it("tồn kho bước 8 quá hạn thì TIMEOUT", async () => {
    vi.useFakeTimers();
    let calls = 0;
    const pending = runOutfitComposer(request(), deps(pair(), {
      inventory: { available: () => {
        calls += 1;
        if (calls > 1) return new Promise(() => undefined);
        return Promise.resolve(stocked(pair()));
      } },
    }));
    await vi.advanceTimersByTimeAsync(2000);
    const result = await pending;
    expect(result.fallback?.reason).toBe("TIMEOUT");
    vi.useRealTimers();
  });

  it("bước 8 tính lại size và giá của nhóm khi một size hết", async () => {
    const shirt = (size: string, price: number) => item({
      sku: `TEST-black-${size}`,
      slot: "top",
      productKey: "SHIRT",
      colorFamily: "black",
      size,
      price,
    });
    const items = [
      shirt("S", 100000),
      shirt("M", 110000),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", productKey: "PANT", colorFamily: "beige", price: 150000 }),
    ];
    let calls = 0;
    const ask = request({ size_profile: { confidence: "unknown" }, budget_max: 500000 });
    const run = (catalog: typeof items) => runOutfitComposer(ask, deps(catalog, {
      inventory: { async available() {
        calls += 1;
        const map = stocked(catalog);
        if (calls > 1) map.set("TEST-black-S", 0);
        return map;
      } },
    }));
    const result = await run(items);
    const top = result.outfits[0]?.items.find((row) => row.slot === "top");
    expect(top?.sku).toBeNull();
    expect(top?.available_sizes).toEqual(["M"]);
    expect(top?.price).toBe(110000);
    expect(top?.price_max).toBeUndefined();
    calls = 0;
    const shuffled = await run(shuffle(mulberry32(4), items));
    expect(JSON.stringify(shuffled.outfits)).toBe(JSON.stringify(result.outfits));
  });

  it("nhóm hết sạch size thì đổi sang nhóm khác, không trả size rỗng", async () => {
    const items = [
      item({ sku: "TEST-black-S", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-black-M", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "M", price: 110000 }),
      item({ sku: "TEST-white-S", slot: "top", productKey: "SHIRT", colorFamily: "white", size: "S", price: 120000 }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", productKey: "PANT", colorFamily: "beige", price: 100000 }),
    ];
    let calls = 0;
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" } }), deps(items, {
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) {
          map.set("TEST-black-S", 0);
          map.set("TEST-black-M", 0);
        }
        return map;
      } },
    }));
    const top = result.outfits[0]?.items.find((row) => row.slot === "top");
    expect(top?.color_family).toBe("white");
    expect(top?.available_sizes).toEqual(["S"]);
    expect(top?.available_sizes?.length).toBeGreaterThan(0);
  });

  it("giá thấp nhất tăng quá ngân sách thì bộ chính không vượt ngân sách", async () => {
    const items = [
      item({ sku: "TEST-black-S", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-black-M", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "M", price: 200000 }),
      item({ sku: "TEST-white-S", slot: "top", productKey: "OTHER", colorFamily: "white", size: "S", price: 120000 }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", productKey: "PANT", colorFamily: "beige", price: 350000 }),
    ];
    let calls = 0;
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, budget_max: 500000 }), deps(items, {
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-black-S", 0);
        return map;
      } },
    }));
    const mains = result.outfits.filter((row) => row.label !== "NANG_CAP");
    expect(mains.length).toBeGreaterThan(0);
    for (const outfit of mains) expect(outfit.total_price).toBeLessThanOrEqual(500000);
    const shirts = mains.flatMap((outfit) => outfit.items.filter((row) => row.product_key === "SHIRT"));
    expect(shirts).toEqual([]);
    expect(mains[0]?.items.find((row) => row.slot === "top")?.price).toBe(120000);
  });

  it("phương án thay công khai không gồm món vượt ngân sách, phạm luật hoặc sai size", async () => {
    const items = [
      item({ sku: "TEST-TOP-M", slot: "top", size: "M", price: 200000, colorFamily: "black", productKey: "A" }),
      item({ sku: "TEST-TOP-DEAR", slot: "top", size: "M", price: 220000, colorFamily: "white", productKey: "DEAR" }),
      item({ sku: "TEST-TOP-RED", slot: "top", size: "M", price: 110000, colorFamily: "red", productKey: "RED" }),
      item({ sku: "TEST-TOP-XL", slot: "top", size: "XL", price: 100000, colorFamily: "navy", productKey: "XL" }),
      item({ sku: "TEST-TOP-OK", slot: "top", size: "M", price: 205000, colorFamily: "gray", productKey: "OK" }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", size: "M", price: 290000, colorFamily: "beige", productKey: "B" }),
    ];
    const result = await runOutfitComposer(request({ budget_max: 500000 }), deps(items, {
      rules: [{ id: "no-red", priority: 1, active: true, constraints: [{ type: "color", severity: "hard", effect: "deny", color: "red" }] }],
    }));
    const listed = result.outfits.flatMap((outfit) => [
      ...outfit.alternatives.flatMap((group) => group.items.map((alt) => alt.sku)),
      ...outfit.items.flatMap((item) => item.alternatives.flatMap((group) => group.items.map((alt) => alt.sku))),
    ]);
    expect(listed).not.toContain("TEST-TOP-DEAR");
    expect(listed).not.toContain("TEST-TOP-RED");
    expect(listed).not.toContain("TEST-TOP-XL");
    expect(listed.some((sku) => sku === "TEST-TOP-OK" || sku === "TEST-TOP-M")).toBe(true);
  });

  it("chưa biết size và không có ưu tiên màu thì mỗi màu là một nhóm", async () => {
    const items = [
      item({ sku: "TEST-black-S", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-black-M", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "M", price: 110000 }),
      item({ sku: "TEST-white-M", slot: "top", productKey: "SHIRT", colorFamily: "white", size: "M", price: 120000 }),
      item({ sku: "TEST-white-L", slot: "top", productKey: "SHIRT", colorFamily: "white", size: "L", price: 130000 }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", productKey: "PANT", colorFamily: "beige", price: 80000 }),
    ];
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, n_outfits: 2, color_prefs: [] }), deps(items));
    const tops = result.outfits.map((outfit) => outfit.items.find((row) => row.slot === "top"));
    const black = tops.find((row) => row?.color_family === "black");
    const white = tops.find((row) => row?.color_family === "white");
    expect(black?.available_sizes).toEqual(["S", "M"]);
    expect(white?.available_sizes).toEqual(["M", "L"]);
    const preferredItems = items.map((row) => row.slot === "bottom" ? { ...row, colorFamily: "white" } : row);
    const preferred = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, color_prefs: ["white"], n_outfits: 1 }), deps(preferredItems));
    const chosen = preferred.outfits[0]?.items.find((row) => row.slot === "top");
    expect(chosen?.color_family).toBe("white");
    expect(chosen?.price).toBe(120000);
    expect(chosen?.price).not.toBe(100000);
  });

  it("chưa có khung thì không gọi cổng catalog, tồn hay luật", async () => {
    const catalog = vi.fn(async () => pair());
    const inventory = vi.fn(async () => stocked(pair()));
    const rules = vi.fn(async () => []);
    const result = await runOutfitComposer(request(), {
      ...deps(pair(), { config: OUTFIT_CONFIG_V0 }),
      catalog: { listCandidates: catalog },
      inventory: { available: inventory },
      rules: { activeRules: rules },
    });
    expect(result.status).toBe("NO_MATCH");
    expect(result.flags).toContain("FRAMES_UNCONFIGURED");
    expect(catalog).not.toHaveBeenCalled();
    expect(inventory).not.toHaveBeenCalled();
    expect(rules).not.toHaveBeenCalled();
  });

  it("phương án thay cấp sản phẩm giữ product_key và màu", async () => {
    const items = [
      item({ sku: "TEST-black-S", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-black-M", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "M", price: 110000 }),
      item({ sku: "TEST-white-S", slot: "top", productKey: "SHIRT", colorFamily: "white", size: "S", price: 130000 }),
      item({ sku: "TEST-white-M", slot: "top", productKey: "SHIRT", colorFamily: "white", size: "M", price: 140000 }),
      item({ sku: "TEST-navy-S", slot: "top", productKey: "SHIRT", colorFamily: "navy", size: "S", price: 150000 }),
      item({ sku: "TEST-navy-M", slot: "top", productKey: "SHIRT", colorFamily: "navy", size: "M", price: 160000 }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", productKey: "PANT", colorFamily: "beige", price: 80000 }),
    ];
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, n_outfits: 1 }), deps(items));
    const alts = result.outfits[0]?.alternatives.flatMap((group) => group.items) ?? [];
    const groups = alts.filter((alt) => alt.sku == null);
    const colors = groups.map((alt) => `${alt.product_key}:${alt.color_family}`);
    expect(colors).toContain("SHIRT:black");
    expect(colors).toContain("SHIRT:white");
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("sau bước 8 bộ điểm cao hơn được xếp lên trước", async () => {
    const items = [
      item({ sku: "TEST-A-TOP", slot: "top", productKey: "TOPA", colorFamily: "black", size: "M", price: 200000 }),
      item({ sku: "TEST-C-TOP", slot: "top", productKey: "TOPC", colorFamily: "navy", size: "M", price: 200000 }),
      item({ sku: "TEST-B-S", slot: "top", productKey: "TOPB", colorFamily: "white", size: "S", price: 100000 }),
      item({ sku: "TEST-B-M", slot: "top", productKey: "TOPB", colorFamily: "white", size: "M", price: 240000 }),
      item({ sku: "TEST-BOT", slot: "bottom", productKey: "BOT", colorFamily: "beige", size: "M", price: 200000 }),
    ];
    const ask = request({ size_profile: { confidence: "unknown" }, n_outfits: 3, budget_max: 500000 });
    const run = (catalog: typeof items) => {
      let calls = 0;
      return runOutfitComposer(ask, deps(catalog, {
        inventory: { async available() {
          calls += 1;
          const map = stocked(catalog);
          if (calls > 1) map.set("TEST-B-S", 0);
          return map;
        } },
      }));
    };
    const result = await run(items);
    const mains = result.outfits.filter((outfit) => !outfit.over_budget);
    expect(mains.map((outfit) => outfit.items.find((row) => row.slot === "top")?.product_key)).toEqual(["TOPB", "TOPA", "TOPC"]);
    expect(ordered(mains)).toBe(true);
    const again = await run(shuffle(mulberry32(9), items));
    expect(JSON.stringify(again.outfits)).toBe(JSON.stringify(result.outfits));
  });

  it("100 seed sau bước 8 không tăng điểm và không vượt ngân sách", async () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const rand = mulberry32(seed);
      const budget = 500000;
      const items = [0, 1, 2].flatMap((index) => {
        const top = 80000 + Math.floor(rand() * 40000);
        const bottom = 80000 + Math.floor(rand() * 40000);
        return [
          item({ sku: `S${seed}-T${index}-S`, slot: "top", productKey: `T${seed}${index}`, colorFamily: "black", size: "S", price: top }),
          item({ sku: `S${seed}-T${index}-M`, slot: "top", productKey: `T${seed}${index}`, colorFamily: "black", size: "M", price: top + 30000 }),
          item({ sku: `S${seed}-B${index}`, slot: "bottom", productKey: `B${seed}${index}`, colorFamily: "beige", size: "M", price: bottom }),
        ];
      });
      let calls = 0;
      const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, n_outfits: 3, budget_max: budget }), deps(items, {
        inventory: { async available() {
          calls += 1;
          const map = stocked(items);
          if (calls > 1) {
            for (const row of items) if (row.sku.endsWith("-S") && rand() < 0.5) map.set(row.sku, 0);
          }
          return map;
        } },
      }));
      const mains = result.outfits.filter((outfit) => !outfit.over_budget);
      expect(ordered(mains)).toBe(true);
      if (result.outfits.some((outfit) => outfit.over_budget)) expect(result.outfits.at(-1)?.over_budget).toBe(true);
      for (const outfit of mains) expect(outfit.total_price).toBeLessThanOrEqual(budget);
    }
  });

  it("một bộ đội giá quá ngân sách thì không trả bộ nào", async () => {
    const items = [
      item({ sku: "TEST-black-S", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-black-M", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "M", price: 200000 }),
      item({ sku: "TEST-P1", slot: "bottom", productKey: "P1", colorFamily: "beige", size: "M", price: 350000 }),
    ];
    let calls = 0;
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, budget_max: 500000, n_outfits: 1 }), deps(items, {
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-black-S", 0);
        return map;
      } },
    }));
    expect(result.status).toBe("NO_MATCH");
    expect(result.outfits).toEqual([]);
    expect(result.outfits.every((outfit) => outfit.total_price <= 500000)).toBe(true);
  });

  it("giá áo tăng thì đổi quần rẻ hơn để còn trong ngân sách", async () => {
    const items = [
      item({ sku: "TEST-black-S", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-black-M", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "M", price: 200000 }),
      item({ sku: "TEST-P1", slot: "bottom", productKey: "P1", colorFamily: "beige", size: "M", price: 350000 }),
      item({ sku: "TEST-P2", slot: "bottom", productKey: "P2", colorFamily: "gray", size: "M", price: 250000 }),
    ];
    let calls = 0;
    const openSplit = { ...framed(), budgetSplit: { ...OUTFIT_CONFIG_V0.budgetSplit, top: null } };
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, budget_max: 500000, n_outfits: 1 }), deps(items, {
      config: openSplit,
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-black-S", 0);
        return map;
      } },
    }));
    expect(result.outfits).toHaveLength(1);
    const outfit = result.outfits[0];
    const top = outfit?.items.find((row) => row.slot === "top");
    const bottom = outfit?.items.find((row) => row.slot === "bottom");
    expect(outfit?.total_price).toBe(450000);
    expect(outfit?.over_budget).toBe(false);
    expect(top?.price).toBe(200000);
    expect(top?.available_sizes).toEqual(["M"]);
    expect(top?.price_max).toBeUndefined();
    expect(bottom?.product_key).toBe("P2");
    expect(result.outfits.every((row) => row.total_price <= 500000)).toBe(true);
  });

  it("phương án đắt sau bước 8 bị bỏ, lấy phương án còn trong ngân sách", async () => {
    const items = [
      item({ sku: "TEST-shirt-S", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "S", price: 200000 }),
      item({ sku: "TEST-shirt-M", slot: "top", productKey: "SHIRT", colorFamily: "black", size: "M", price: 280000 }),
      item({ sku: "TEST-alt-S", slot: "top", productKey: "ALTA", colorFamily: "white", size: "S", price: 150000 }),
      item({ sku: "TEST-alt-M", slot: "top", productKey: "ALTA", colorFamily: "white", size: "M", price: 400000 }),
      item({ sku: "TEST-altb-M", slot: "top", productKey: "ALTB", colorFamily: "gray", size: "M", price: 180000 }),
      item({ sku: "TEST-P1", slot: "bottom", productKey: "P1", colorFamily: "beige", size: "M", price: 250000 }),
    ];
    let calls = 0;
    const openSplit = { ...framed(), budgetSplit: { ...OUTFIT_CONFIG_V0.budgetSplit, top: null } };
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, budget_max: 500000, n_outfits: 1 }), deps(items, {
      config: openSplit,
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) {
          map.set("TEST-shirt-S", 0);
          map.set("TEST-alt-S", 0);
        }
        return map;
      } },
    }));
    const top = result.outfits[0]?.items.find((row) => row.slot === "top");
    expect(top?.product_key).toBe("ALTB");
    expect(result.outfits[0]?.total_price).toBe(430000);
    expect(result.outfits.every((row) => row.total_price <= 500000)).toBe(true);
  });

  it("hai size cùng giá thì không có price_max, hết size đắt thì price_max đổi", async () => {
    const same = [
      item({ sku: "TEST-same-S", slot: "top", productKey: "SAME", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-same-M", slot: "top", productKey: "SAME", colorFamily: "black", size: "M", price: 100000 }),
      item({ sku: "TEST-BOT", slot: "bottom", productKey: "PANT", colorFamily: "beige", size: "M", price: 80000 }),
    ];
    const flat = await runOutfitComposer(request({ size_profile: { confidence: "unknown" } }), deps(same));
    expect(flat.outfits[0]?.items.find((row) => row.slot === "top")?.price_max).toBeUndefined();
    const spread = [
      item({ sku: "TEST-spread-S", slot: "top", productKey: "SPREAD", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-spread-M", slot: "top", productKey: "SPREAD", colorFamily: "black", size: "M", price: 120000 }),
      item({ sku: "TEST-spread-L", slot: "top", productKey: "SPREAD", colorFamily: "black", size: "L", price: 150000 }),
      item({ sku: "TEST-BOT", slot: "bottom", productKey: "PANT", colorFamily: "beige", size: "M", price: 80000 }),
    ];
    let calls = 0;
    const dropped = await runOutfitComposer(request({ size_profile: { confidence: "unknown" } }), deps(spread, {
      inventory: { async available() {
        calls += 1;
        const map = stocked(spread);
        if (calls > 1) map.set("TEST-spread-L", 0);
        return map;
      } },
    }));
    const top = dropped.outfits[0]?.items.find((row) => row.slot === "top");
    expect(top?.price).toBe(100000);
    expect(top?.price_max).toBe(120000);
    const tied = [
      item({ sku: "TEST-tie-S", slot: "top", productKey: "TIE", colorFamily: "black", size: "S", price: 100000 }),
      item({ sku: "TEST-tie-M", slot: "top", productKey: "TIE", colorFamily: "black", size: "M", price: 100000 }),
      item({ sku: "TEST-tie-L", slot: "top", productKey: "TIE", colorFamily: "black", size: "L", price: 150000 }),
      item({ sku: "TEST-BOT", slot: "bottom", productKey: "PANT", colorFamily: "beige", size: "M", price: 80000 }),
    ];
    let tiedCalls = 0;
    const onePrice = await runOutfitComposer(request({ size_profile: { confidence: "unknown" } }), deps(tied, {
      inventory: { async available() {
        tiedCalls += 1;
        const map = stocked(tied);
        if (tiedCalls > 1) map.set("TEST-tie-L", 0);
        return map;
      } },
    }));
    expect(onePrice.outfits[0]?.items.find((row) => row.slot === "top")?.price_max).toBeUndefined();
  });

  it("còn một size dưới ngưỡng tối thiểu thì nhóm chết", async () => {
    const items = [
      item({ sku: "TEST-a-S", slot: "top", productKey: "AAA", colorFamily: "black", size: "S", price: 180000 }),
      item({ sku: "TEST-a-M", slot: "top", productKey: "AAA", colorFamily: "black", size: "M", price: 190000 }),
      item({ sku: "TEST-b-S", slot: "top", productKey: "BBB", colorFamily: "white", size: "S", price: 140000 }),
      item({ sku: "TEST-b-M", slot: "top", productKey: "BBB", colorFamily: "white", size: "M", price: 150000 }),
      item({ sku: "TEST-bot-S", slot: "bottom", productKey: "PANT", colorFamily: "beige", size: "S", price: 80000 }),
      item({ sku: "TEST-bot-M", slot: "bottom", productKey: "PANT", colorFamily: "beige", size: "M", price: 80000 }),
    ];
    let calls = 0;
    const result = await runOutfitComposer(request({ size_profile: { confidence: "unknown" }, n_outfits: 1 }), deps(items, {
      config: { ...framed(), minSizesWhenUnknown: 2 },
      inventory: { async available() {
        calls += 1;
        const map = stocked(items);
        if (calls > 1) map.set("TEST-a-M", 0);
        return map;
      } },
    }));
    const top = result.outfits[0]?.items.find((row) => row.slot === "top");
    expect(top?.product_key).toBe("BBB");
    expect(top?.available_sizes).toEqual(["S", "M"]);
  });
});

function ordered(outfits: { score: number; total_price: number; items: { sku: string | null; product_key?: string; color_family?: string | null }[] }[]) {
  for (let index = 1; index < outfits.length; index += 1) {
    if (compareRank(outfits[index - 1], outfits[index]) > 0) return false;
  }
  return true;
}

function pick<T>(rand: () => number, values: T[]) {
  return values[Math.floor(rand() * values.length)];
}
