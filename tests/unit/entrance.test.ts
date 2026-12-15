// The entrance can sit on any outside shop-floor wall; old layouts keep it on the front.
import { describe, expect, it } from "vitest";
import { DEF_WIN, EXAMPLES } from "../../src/data/catalog";
import { sanitizeLayout } from "../../src/data/sanitize";
import { computeGeo, defaultBoh, entranceLines, WT } from "../../src/geometry/rooms";
import type { Boh, EntranceWall, Layout, Room } from "../../src/types";

const lim = { ...DEF_WIN };
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o)) as T;
const layout = (room: Partial<Room> = {}, boh: Partial<Boh> | null = null, windows: Layout["windows"] = []): Layout =>
  ({ room: { w: 8, d: 10, h: 3.2, door: 0, ...room }, palette: "matcha", warmth: 0.5, items: [], boh: { ...defaultBoh(), ...(boh ?? {}) }, windows });

describe("entrance wall", () => {
  it("stays on the front, where it was, for layouts saved before the choice", () => {
    for (const E of Object.values(EXAMPLES)) {
      const L = clone(E);
      const G = computeGeo(L, lim);
      expect(G.entrance.side).toBe("front");
      expect(G.entrance.W!.ax).toBe("x");
      expect(G.entrance.W!.nrm).toBe(1);
      expect(G.entrance.yaw).toBeCloseTo(0);
    }
  });

  it.each([
    ["front", "x", 1, 0, 0, -1],
    ["back", "x", -1, Math.PI, 0, 1],
    ["left", "z", -1, -Math.PI / 2, 1, 0],
    ["right", "z", 1, Math.PI / 2, -1, 0],
  ] as const)("goes on the %s wall, with a person standing inside facing in", (ewall, ax, nrm, yaw, ix, iz) => {
    const G = computeGeo(layout({ ewall: ewall as EntranceWall, door: 0.5 }), lim);
    const E = G.entrance;
    expect(E.side).toBe(ewall);
    expect(E.W!.ax).toBe(ax);
    expect(E.W!.nrm).toBe(nrm);
    // same direction, whichever way round the angle is written
    expect(Math.abs(Math.sin(E.yaw) - Math.sin(yaw)) + Math.abs(Math.cos(E.yaw) - Math.cos(yaw))).toBeLessThan(1e-9);
    // 0.6 m inside the wall's inner face, on the inward side
    const inside = ax === "x" ? E.z : E.x, line = E.W!.c - nrm * (WT / 2 + 0.6);
    expect(inside).toBeCloseTo(line);
    expect(G.cellAt(E.x, E.z)).toBe("cafe");
    // the walking direction from the stand point points into the room
    expect(G.cellAt(E.x + ix * 1, E.z + iz * 1)).toBe("cafe");
    // the door slider slides along the wall
    const along = ax === "x" ? E.x : E.z;
    expect(along).toBeGreaterThan(0);
  });

  it("falls back to the nearest free wall when a back room covers the chosen one", () => {
    const G = computeGeo(layout({ ewall: "back" }, { mode: "kitchen", side: "back" }), lim);
    expect(entranceLines(G.walls).back).toHaveLength(0);
    expect(G.entrance.side).toBe("left");
    const G2 = computeGeo(layout({ ewall: "right" }, { mode: "both", side: "right" }), lim);
    expect(G2.entrance.side).toBe("front");
  });

  it("is never on a wall shared with a back room or on a back room's own wall", () => {
    for (const side of ["front", "left", "right", "back"] as EntranceWall[])
      for (const boh of ["back", "left", "right"] as const) {
        const G = computeGeo(layout({ ewall: side }, { mode: "both", side: boh }), lim);
        expect(G.entrance.W!.ext).toBe(true);
        expect(G.entrance.W!.room).toBe("cafe");
      }
  });

  it("can sit on the edge of an L cut-out", () => {
    // front-left corner cut away: its edges face front (z = 0) and left (x = 0)
    const room: Partial<Room> = { shape: "L", corner: "fl", cwf: 0.5, cdf: 0.5 };
    const lines = entranceLines(computeGeo(layout(room), lim).walls);
    expect(lines.front).toHaveLength(2);
    expect(lines.left).toHaveLength(2);
    const G = computeGeo(layout({ ...room, ewall: "front", elevel: 1 }), lim);
    expect(G.entrance.level).toBe(1);
    expect(G.entrance.W!.c).toBeCloseTo(0 + WT / 2);
    const G2 = computeGeo(layout({ ...room, ewall: "left", elevel: 1 }), lim);
    expect(G2.entrance.W!.ax).toBe("z");
    expect(G2.entrance.W!.c).toBeCloseTo(0 - WT / 2);
    // a line that doesn't exist on this shape falls back to the outer wall of that side
    const G3 = computeGeo(layout({ ewall: "front", elevel: 3 }), lim);
    expect(G3.entrance).toMatchObject({ side: "front", level: 0 });
  });

  it("windows on a side wall step aside from the entrance", () => {
    const G = computeGeo(layout({ ewall: "left", door: 0 }, null, [{ id: "a", x: -4, z: 0, w: 1.5, kind: "window" }]), lim);
    const q = G.windows[0]!, e = G.entrance.o!;
    expect(q.W).toBe(G.entrance.W);
    expect(Math.abs(q.o.c - e.c)).toBeGreaterThanOrEqual((e.w + q.o.w) / 2 + 0.1 - 1e-9);
  });
});

describe("saved entrance wall", () => {
  it("keeps valid values and replaces hostile ones", () => {
    const ok = sanitizeLayout({ ...layout({ ewall: "left", elevel: 1 }) })!;
    expect(ok.room).toMatchObject({ ewall: "left", elevel: 1 });
    const bad = sanitizeLayout({ ...layout(), room: { w: 8, d: 10, h: 3, door: 0, ewall: '"><img src=x onerror=alert(1)>', elevel: 1e9 } })!;
    expect(bad.room).toMatchObject({ ewall: "front", elevel: 3 });
    const proto = sanitizeLayout({ ...layout(), room: { w: 8, d: 10, h: 3, door: 0, ewall: "__proto__", elevel: -5 } })!;
    expect(proto.room).toMatchObject({ ewall: "front", elevel: 0 });
  });
  it("leaves old saved rooms without the new fields", () => {
    const L = sanitizeLayout(clone(EXAMPLES.A))!;
    expect(L.room).not.toHaveProperty("ewall");
    expect(L.room).not.toHaveProperty("elevel");
  });
});
