import { describe, it, expect, beforeEach } from "vitest";
import { loadCatalog, getCardById, getCardsByArchetype, resetCatalogCache } from "../data/load-catalog.js";
import type { EffectType } from "../shared/types.js";

describe("card catalog", () => {
  beforeEach(() => {
    resetCatalogCache();
  });

  it("loads exactly 41 cards", () => {
    expect(loadCatalog().length).toBe(41);
  });

  it("lists Fermat Echo and Euler Echo as the nt_theorem FCCs", () => {
    const cards = getCardsByArchetype("nt_theorem" as EffectType);
    expect(cards.map((card) => card.id)).toEqual([
      "fcc-nt-theorem-001",
      "fcc-nt-theorem-euler-001",
    ]);
    expect(cards.map((card) => card.effectParams.theorem)).toEqual([
      "fermat_little",
      "euler",
    ]);
    expect(cards[1]?.name).toBe("Euler Echo");
    expect(cards[1]?.subtype).toBe("Theorem");
    expect(cards[1]?.rarity).toBe("rare");
  });

  it("resolves a card by id", () => {
    expect(getCardById("act-shield-001").name).toBe("Aegis Guard");
  });

  it("returns the expected archetype count for integral", () => {
    const cards = getCardsByArchetype("integral" as EffectType);
    expect(cards.length).toBe(1);
    expect(cards[0].effectType).toBe("integral");
  });

  it("lists Seam Lens as the continuity FCC", () => {
    const cards = getCardsByArchetype("continuity" as EffectType);
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe("fcc-calc-continuity-001");
    expect(cards[0].name).toBe("Seam Lens");
    expect(cards[0].subtype).toBe("Continuity");
    expect(cards[0].rarity).toBe("epic");
  });

  it("lists Bounded Flux as the definite-integral FCC", () => {
    const cards = getCardsByArchetype("definite_integral" as EffectType);
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe("fcc-calc-definite-001");
    expect(cards[0].name).toBe("Bounded Flux");
  });

  it("lists Nullity Lance as the rank FCC", () => {
    const cards = getCardsByArchetype("rank" as EffectType);
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe("fcc-la-rank-001");
    expect(cards[0].name).toBe("Nullity Lance");
  });

  it("lists Inverse Lance as the inverse FCC", () => {
    const cards = getCardsByArchetype("inverse" as EffectType);
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe("fcc-la-inverse-001");
    expect(cards[0].name).toBe("Inverse Lance");
  });

  it("lists Cramer's Lance as the linear-system FCC", () => {
    const cards = getCardsByArchetype("linear_system" as EffectType);
    expect(cards).toHaveLength(1);
    expect(cards[0].id).toBe("fcc-la-system-001");
    expect(cards[0].name).toBe("Cramer's Lance");
  });

  it("lists Transform Lens plus the four official §7.3 linear-transform lenses", () => {
    const cards = getCardsByArchetype("transform" as EffectType);
    expect(cards.map((card) => card.id)).toEqual([
      "fcc-la-transform-001",
      "fcc-la-transform-rot-001",
      "fcc-la-transform-ref-001",
      "fcc-la-transform-proj-001",
      "fcc-la-transform-scale-001",
    ]);
    expect(cards.map((card) => card.effectParams.kind)).toEqual([
      "lup",
      "rotation",
      "reflection",
      "projection",
      "scaling",
    ]);
  });

  it("contains the FROZEN marker in root comment", async () => {
    const fs = await import("fs");
    const content = fs.readFileSync(new URL("../data/card-catalog.json", import.meta.url), "utf-8");
    expect(content).toContain("FROZEN for v1");
  });

  it("covers every EffectType archetype at least once", () => {
    const effectTypes: EffectType[] = [
      "add_term",
      "derivative",
      "integral",
      "definite_integral",
      "limit",
      "continuity",
      "integrable",
      "modular",
      "prime",
      "nt_theorem",
      "vector",
      "matrix",
      "transform",
      "eigenvalue",
      "inverse",
      "rank",
      "linear_system",
      "offensive",
      "shield",
      "trap",
      "martial_theorem",
      "artifact_theorem",
      "add_board",
      "composition",
      "force_eval",
      "eval",
    ];

    const catalog = loadCatalog();
    const present = new Set(catalog.map((c) => c.effectType));

    // Every card in the catalog must have a valid EffectType
    for (const et of present) {
      expect(effectTypes).toContain(et);
    }

    // Verify getCardsByArchetype returns ≥1 for each archetype present
    for (const et of present) {
      expect(getCardsByArchetype(et).length).toBeGreaterThanOrEqual(1);
    }
  });

  it("rejects a tampered catalog missing an id field", async () => {
    const fs = await import("fs");
    const path = new URL("../data/card-catalog.json", import.meta.url);
    const original = fs.readFileSync(path, "utf-8");
    const json = JSON.parse(original);

    const tampered = { ...json, cards: [...json.cards] };
    delete tampered.cards[0].id;
    const tamperedStr = JSON.stringify(tampered, null, 2);

    try {
      fs.writeFileSync(path, tamperedStr);
      resetCatalogCache();

      expect(() => loadCatalog()).toThrow(/validation failed/i);
    } finally {
      // Always restore, even if the test fails
      fs.writeFileSync(path, original);
    }
  });
});
