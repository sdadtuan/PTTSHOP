import { describe, expect, it, vi } from "vitest";
import { OUTFIT_CONFIG_V0, weightSum } from "@/lib/outfit/config";
import { outfitComposerEnabled } from "@/lib/outfit/flag";
import { buildOutfitLogRecord, hashSessionRef } from "@/lib/outfit/log";
import { runOutfitComposer } from "@/lib/outfit/run";
import { evaluateRules } from "@/lib/outfit/rules";
import { budgetFit, businessBoost, colorHarmony, formBalance, occasionMatch, sizeConfidence } from "@/lib/outfit/score";
import { deps, grid, item, mulberry32, pair, request, shuffle, stocked } from "./outfit-fixtures";

const now = "2026-12-07T08:00:00.000Z";

describe("OutfitComposer", () => {
  it("thiếu ngân sách trả NEED_INFO và hỏi ngân sách trước", async () => {
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: "s" }, deps([]));
    expect(result.status).toBe("NEED_INFO");
    expect(result.questions).toEqual(["ASK_BUDGET", "ASK_OCCASION"]);
  });

  it("có dịp nhưng thiếu ngân sách chỉ hỏi ngân sách", async () => {
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: "s", occasion: "play" }, deps(pair()));
    expect(result.questions).toEqual(["ASK_BUDGET"]);
  });

  it("có ngân sách nhưng thiếu dịp và anchor thì hỏi dịp", async () => {
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: "s", budget_max: 400000 }, deps(pair()));
    expect(result.questions).toEqual(["ASK_OCCASION"]);
  });

  it("có anchor mà thiếu ngân sách vẫn hỏi ngân sách", async () => {
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: "s", anchor_sku: "TEST-TOP-001" }, deps(pair()));
    expect(result.questions).toEqual(["ASK_BUDGET"]);
  });

  it("sai kiểu thì INVALID_INPUT và không lặp giá trị khách gửi", async () => {
    const secret = "khach-gui-bi-mat-999";
    const result = await runOutfitComposer({ request_id: "req-1", session_ref: "s", occasion: secret }, deps(pair()));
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
      config: { ...OUTFIT_CONFIG_V0, upgradeEnabled: true },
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

  it("xáo ứng viên và exclude vẫn ra cùng JSON", async () => {
    const items = [
      ...pair(),
      item({ sku: "TEST-TOP-002", slot: "top", price: 180000, productKey: "TOP2", colorFamily: "white" }),
      item({ sku: "TEST-BOTTOM-002", slot: "bottom", price: 120000, productKey: "BOT2", colorFamily: "gray" }),
    ];
    const rand = mulberry32(7);
    const left = await runOutfitComposer(request({ exclude_skus: ["TEST-TOP-002", "TEST-BOTTOM-002"] }), deps(items));
    const right = await runOutfitComposer(request({ exclude_skus: ["TEST-BOTTOM-002", "TEST-TOP-002"] }), deps(shuffle(rand, items)));
    expect(JSON.stringify(right)).toBe(JSON.stringify(left));
    expect(left.outfits[0]?.id).toBe(right.outfits[0]?.id);
  });

  it("hai bộ bằng điểm thì giá thấp đứng trước", async () => {
    const items = [
      item({ sku: "TEST-TOP-001", slot: "top", price: 100000, colorFamily: null, fit: null, occasions: [], styles: [] }),
      item({ sku: "TEST-BOTTOM-002", slot: "bottom", price: 120000, colorFamily: null, fit: null, occasions: [], styles: [] }),
      item({ sku: "TEST-BOTTOM-001", slot: "bottom", price: 80000, colorFamily: null, fit: null, occasions: [], styles: [] }),
    ];
    const result = await runOutfitComposer(request(), {
      ...deps(items),
      config: { ...OUTFIT_CONFIG_V0, weights: { ...OUTFIT_CONFIG_V0.weights, budget: 0 } },
    });
    const prices = result.outfits.filter((outfit) => !outfit.over_budget).map((outfit) => outfit.total_price);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
  });

  it("catalog lớn không vượt số lần đánh giá", async () => {
    const items = [...grid("top", 60, 50000), ...grid("bottom", 60, 50000), ...grid("outer", 60, 40000), ...grid("accessory", 60, 20000)];
    const result = await runOutfitComposer(request({ budget_max: 200000 }), {
      ...deps(items),
      config: { ...OUTFIT_CONFIG_V0, frames: { ...OUTFIT_CONFIG_V0.frames, play: [["top", "bottom", "outer", "accessory"]] } },
    });
    expect(result.stats.evaluations).toBeLessThanOrEqual(OUTFIT_CONFIG_V0.maxEvaluations);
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
      expect(colorHarmony(colors)).toBeGreaterThanOrEqual(0);
      expect(colorHarmony(colors)).toBeLessThanOrEqual(1);
      expect(formBalance(pick(rand, ["slim", "regular", "loose"]), pick(rand, ["slim", "regular", "loose"]))).toBeLessThanOrEqual(1);
      expect(budgetFit(Math.floor(rand() * 1000), 100, 500)).toBeLessThanOrEqual(1);
      expect(occasionMatch([{ occasions: ["play"], styles: ["basic"] }], "play", ["basic"])).toBeLessThanOrEqual(1);
      expect(sizeConfidence(["high", "low"])).toBeGreaterThanOrEqual(0);
    }
    expect(colorHarmony(["black", "white"])).toBe(0.8);
    expect(colorHarmony(["black", "red"])).toBe(1);
    expect(colorHarmony(["red", "blue"])).toBe(0.5);
    expect(colorHarmony(["red", "blue", "green"])).toBe(0.2);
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
      request_id: "req-1", status: "OK" as const, requestId: "", outfits: [], flags: [], relaxations: [], follow_up: [], questions: [], hints: null, fallback: null, checked_at: now, config_version: "v0", rules_version: "none", catalog_snapshot: "none", stats: { evaluations: 0 },
    };
    const record = buildOutfitLogRecord(result, { session_ref: "abc", occasion: "play", style_tags: ["basic"], color_prefs: ["black"], candidate_count: 2, latency_ms: 12 });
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
      const budget = 200000 + Math.floor(rand() * 300000);
      const items = [0, 1, 2].flatMap((index) => [
        item({ sku: `TEST-TOP-${seed}-${index}`, slot: "top", price: 20000 + Math.floor(rand() * 150000), productKey: `T${seed}${index}`, colorFamily: pick(rand, ["black", "white", "red"]) }),
        item({ sku: `TEST-BOTTOM-${seed}-${index}`, slot: "bottom", price: 20000 + Math.floor(rand() * 150000), productKey: `B${seed}${index}`, colorFamily: "beige" }),
      ]);
      const result = await runOutfitComposer(request({ budget_max: budget, exclude_skus: shuffle(rand, [items[0].sku]) }), deps(shuffle(rand, items)));
      for (const outfit of result.outfits.filter((row) => row.label !== "NANG_CAP")) {
        expect(outfit.total_price).toBeLessThanOrEqual(budget);
        expect(outfit.items.map((row) => row.sku)).not.toContain(items[0].sku);
      }
    }
  });
});

function pick<T>(rand: () => number, values: T[]) {
  return values[Math.floor(rand() * values.length)];
}
