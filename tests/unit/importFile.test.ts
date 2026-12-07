// Import files are untrusted. These tests check that the app's own exports come back unchanged,
// and that broken, hostile or oversized files are refused or cleaned before anything is saved.
import { describe, expect, it } from "vitest";
import { EXAMPLES } from "../../src/data/catalog";
import { buildExport, FILE_FORMAT, MAX_FILE_BYTES, planImport, validateImport } from "../../src/data/importFile";
import type { ItemDef, Layout, Version } from "../../src/types";

const XSS = '"><img src=x onerror="alert(1)">';
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
const withIds = (L: Layout): Layout => ({ ...L, items: L.items.map((i, n) => ({ ...i, id: n + 1 })) });
const noIds = (L: Layout) => {
  const c = clone(L);
  for (const i of c.items) delete (i as { id?: number }).id;
  for (const w of c.windows ?? []) delete w.id;
  return c;
};
const studio: ItemDef = { type: "cmine1", name: "Cake shelf", shape: "block", w: 1.2, d: 0.4, h: 1.6, seats: 0, color: "#8a5a44" };
const file = (o: unknown) => JSON.stringify(o);
const ok = (raw: string) => {
  const r = validateImport(raw);
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("round trip", () => {
  it("every preset, a studio item, versions and room names come back unchanged", () => {
    const layouts = Object.values(EXAMPLES).map((E) => withIds(clone(E)));
    layouts[0]!.items.push({ id: 99, type: "cmine1", x: 1, z: 1, r: 0 });
    const v: Version = { id: "v1", name: "More booths", time: 1_763_000_000_000, count: 3, seats: 8, sum: "8 seats", data: JSON.stringify(EXAMPLES.A) };
    const out = buildExport(layouts.map((layout, n) => ({ layout, versions: n === 0 ? [v] : [] })), [studio, { ...studio, type: "cunused" }], ["Bakehouse"], new Date(0));
    expect(out.custom.map((c) => c.type)).toEqual(["cmine1"]); // only studio items a layout uses
    expect(out.layouts[0]!.layout.items[0]).not.toHaveProperty("id");
    const r = ok(JSON.stringify(out));
    expect(r.notes).toEqual([]);
    expect(r.file.layouts.map((f) => noIds(f.layout))).toEqual(layouts.map(noIds));
    expect(r.file.layouts[0]!.versions).toEqual([v]);
    expect(r.file.custom).toEqual([studio]);
    expect(r.file.roomNames).toEqual(["Bakehouse"]);
    expect(r.file.exported).toBe("1970-01-01T00:00:00.000Z");
  });
});

describe("refused files", () => {
  const base = { app: "shop-planner", format: 1, layouts: [{ layout: clone(EXAMPLES.A!) }] };
  it.each([
    ["empty", "", "empty"],
    ["not JSON", "<html>", "isn't a Shop Planner layout file"],
    ["another app's JSON", file({ app: "other", format: 1, layouts: [] }), "isn't a Shop Planner"],
    ["a bare layout", file(EXAMPLES.A), "isn't a Shop Planner"],
    ["a JSON array", "[1,2,3]", "isn't a Shop Planner"],
    ["no format", file({ ...base, format: undefined }), "format is missing"],
    ["a format that isn't a whole number", file({ ...base, format: 1.5 }), "format is missing"],
    ["a newer format", file({ ...base, format: FILE_FORMAT + 1 }), "newer Shop Planner"],
    ["no layouts", file({ ...base, layouts: [] }), "no layouts"],
    ["only junk layouts", file({ ...base, layouts: [1, "x", null, { layout: 5 }] }), "no layouts"],
  ])("%s", (_name, raw, msg) => {
    const r = validateImport(raw);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(msg);
  });
  it("a file over 5 MB, before parsing it", () => {
    const r = validateImport(" ".repeat(MAX_FILE_BYTES + 1));
    expect(r.ok).toBe(false);
  });
  it("very deep nesting, which could crash the parser", () => {
    const r = validateImport("[".repeat(200_000) + "]".repeat(200_000));
    expect(r.ok).toBe(false);
  });
  it("deep nesting hidden in a string doesn't count", () => {
    const r = validateImport(file({ ...base, layouts: [{ layout: { ...clone(EXAMPLES.A!), label: "[[[[[[[[[[[[[[[[[[[[" } }] }));
    expect(r.ok).toBe(true);
  });
});

describe("hostile or broken content is cleaned", () => {
  const one = (layout: unknown, extra: object = {}) => file({ app: "shop-planner", format: 1, layouts: [{ layout, versions: [] }], ...extra });

  it("script in names, colours and ids never survives", () => {
    const L = clone(EXAMPLES.A!) as unknown as Record<string, unknown>;
    L.label = XSS;
    (L.items as Record<string, unknown>[])[0]!.color = XSS;
    (L.items as Record<string, unknown>[])[1]!.type = XSS;
    L.areas = [{ id: XSS, name: XSS, kind: XSS, finish: XSS, x0: -1, x1: 1, z0: -1, z1: 1 }];
    const r = ok(one(L, { custom: [{ ...studio, type: XSS }], roomNames: [XSS] }));
    const L2 = r.file.layouts[0]!.layout;
    // markup survives only as plain text in names, which the app escapes when it shows them; never in ids, types, colours or kinds
    const structural = [...L2.items.flatMap((i) => [i.type, i.color]), ...L2.areas!.flatMap((a) => [a.id, a.kind, a.finish]), L2.palette, L2.type];
    expect(structural.some((x) => typeof x === "string" && /[<>"]/.test(x))).toBe(false);
    expect(L2.items[0]!.color).toBeUndefined();
    expect(L2.items).toHaveLength(EXAMPLES.A!.items.length - 1);
    expect(L2.areas![0]!.id).not.toBe(XSS);
    expect(L2.areas![0]!.kind).toBe("general");
    expect(r.file.custom).toEqual([]);
    // names are kept as text; the app escapes them when shown
    expect(L2.label).toBe(XSS.slice(0, 40));
  });

  it("__proto__ and constructor keys don't reach objects", () => {
    const raw = '{"app":"shop-planner","format":1,"__proto__":{"polluted":1},"layouts":[{"layout":{"__proto__":{"polluted":1},"room":{"w":8,"d":10,"h":3,"door":0},"palette":"__proto__","items":[{"type":"constructor","x":0,"z":0,"r":0},{"type":"plant","x":0,"z":0,"r":0}]}}]}';
    const r = ok(raw);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    const L = r.file.layouts[0]!.layout;
    expect(L.palette).not.toBe("__proto__");
    expect(L.items.map((i) => i.type)).toEqual(["plant"]);
  });

  it("drops pieces of unknown type and says so", () => {
    const L = clone(EXAMPLES.A!);
    L.items.push({ id: 0, type: "mystery", x: 0, z: 0, r: 0 }, { id: 0, type: "unknown2", x: 0, z: 0, r: 0 });
    const r = ok(one(L));
    expect(r.file.layouts[0]!.layout.items).toHaveLength(EXAMPLES.A!.items.length);
    expect(r.notes).toEqual(["“Cosy dine-in”: 2 pieces couldn't be read and were left out."]);
  });

  it("keeps studio pieces when their studio item is in the file, but not one that shadows a built-in piece", () => {
    const L = clone(EXAMPLES.B!);
    L.items.push({ id: 0, type: "cmine1", x: 0, z: 0, r: 0 });
    const r = ok(one(L, { custom: [studio, { ...studio, type: "plant", name: "Fake plant" }] }));
    expect(r.file.custom).toEqual([studio]);
    expect(r.file.layouts[0]!.layout.items.some((i) => i.type === "cmine1")).toBe(true);
    expect(r.notes).toContain("1 studio item couldn't be read and was left out.");
  });

  it("drops versions whose data isn't a layout", () => {
    const good: Version = { id: "v1", name: "A", time: 1, count: 0, seats: 0, data: JSON.stringify(EXAMPLES.A) };
    const r = ok(file({ app: "shop-planner", format: 1, layouts: [{ layout: EXAMPLES.A, versions: [good, { ...good, id: "v2", data: "{oops" }, { ...good, id: "v3", data: "5" }] }] }));
    expect(r.file.layouts[0]!.versions.map((v) => v.id)).toEqual(["v1"]);
    expect(r.notes[0]).toContain("2 saved versions");
  });

  it("caps item counts and clamps impossible numbers", () => {
    const L = clone(EXAMPLES.A!) as unknown as Record<string, unknown>;
    L.items = Array.from({ length: 5000 }, () => ({ type: "plant", x: 1e9, z: -1e9, r: 0 }));
    (L.room as Record<string, unknown>).w = 1e9;
    const r = ok(one(L));
    const out = r.file.layouts[0]!.layout;
    expect(out.items.length).toBe(1000);
    expect(out.items[0]!.x).toBe(50);
    expect(out.room.w).toBe(20);
  });

  it("skips entries that aren't layouts but keeps the rest", () => {
    const r = ok(file({ app: "shop-planner", format: 1, layouts: [7, { layout: EXAMPLES.K1 }, { nope: true }] }));
    expect(r.file.layouts).toHaveLength(1);
    expect(r.notes).toContain("2 entries in the file aren't layouts and were left out.");
  });
});

describe("planning an import", () => {
  const fileOf = (layouts: Layout[], custom: ItemDef[] = [], roomNames: string[] = []) =>
    ok(JSON.stringify(buildExport(layouts.map((layout) => ({ layout: withIds(clone(layout)), versions: [] })), custom, roomNames))).file;
  const have = { labels: ["Cosy dine-in", "Grab-and-go"], custom: [studio], roomNames: ["Bakehouse"], layoutCount: 2 };

  it("adds every layout as a copy, renaming ones whose name is taken", () => {
    const p = planImport(fileOf([EXAMPLES.A!, EXAMPLES.A!, EXAMPLES.K1!]), have);
    if ("error" in p) throw new Error(p.error);
    expect(p.layouts.map((f) => f.layout.label)).toEqual(["Cosy dine-in (imported)", "Cosy dine-in (imported) 2", "Neighbourhood bookshop"]);
  });

  it("reuses an identical studio item and renames a clashing one, moving pieces with it", () => {
    const L = clone(EXAMPLES.B!);
    L.items.push({ id: 0, type: "cmine1", x: 0, z: 0, r: 0 });
    const same = planImport(fileOf([L], [studio]), have);
    if ("error" in same) throw new Error(same.error);
    expect(same.custom).toEqual([]);
    const other = { ...studio, name: "Someone else's shelf", color: "#123456" };
    const p = planImport(fileOf([L], [other]), have, (n) => `cnew${n}`);
    if ("error" in p) throw new Error(p.error);
    expect(p.custom).toEqual([{ ...other, type: "cnew0" }]);
    expect(p.layouts[0]!.layout.items.some((i) => i.type === "cnew0")).toBe(true);
    expect(p.layouts[0]!.layout.items.some((i) => i.type === "cmine1")).toBe(false);
  });

  it("adds only back-room names you don't have", () => {
    const p = planImport(fileOf([EXAMPLES.A!], [], ["bakehouse", "Wrapping room"]), have);
    if ("error" in p) throw new Error(p.error);
    expect(p.roomNames).toEqual(["Wrapping room"]);
  });

  it("refuses when the store would pass its layout limit", () => {
    const p = planImport(fileOf([EXAMPLES.A!, EXAMPLES.B!]), { ...have, layoutCount: 199 });
    expect("error" in p && p.error).toContain("more than 200 layouts");
  });

  it("never changes the checked file it plans from", () => {
    const f = fileOf([EXAMPLES.A!]);
    const before = JSON.stringify(f);
    planImport(f, have);
    expect(JSON.stringify(f)).toBe(before);
  });
});
