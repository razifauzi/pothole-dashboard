import { describe, expect, it } from "vitest";
import { headingDiff, neighbourhoodCells, offsetMeters } from "./geo";

describe("headingDiff", () => {
  it("returns the smallest angle between headings", () => {
    expect(headingDiff(90, 100)).toBe(10);
    expect(headingDiff(350, 10)).toBe(20);
    expect(headingDiff(92, 272)).toBe(180);
    expect(headingDiff(0, 0)).toBe(0);
  });
});

describe("neighbourhoodCells", () => {
  it("returns 9 cells sorted lexicographically", () => {
    const cells = neighbourhoodCells(3.139, 101.6869, 20);
    expect(cells).toHaveLength(9);
    const sorted = [...cells].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    expect(cells).toEqual(sorted);
  });

  it("always shares at least one cell for points 10 m apart", () => {
    const key = (c: [number, number]) => `${c[0]}:${c[1]}`;
    for (let n = 0; n < 20; n += 1.7) {
      for (let e = 0; e < 20; e += 1.3) {
        const a = offsetMeters(3.139, 101.6869, n, e);
        for (const [dn, de] of [[10, 0], [0, 10], [7, 7], [-7, 7]]) {
          const b = offsetMeters(a.lat, a.lng, dn, de);
          const setA = new Set(neighbourhoodCells(a.lat, a.lng, 20).map(key));
          const shared = neighbourhoodCells(b.lat, b.lng, 20).some((c) => setA.has(key(c)));
          expect(shared).toBe(true);
        }
      }
    }
  });
});

describe("offsetMeters", () => {
  it("moves roughly the requested distance north", () => {
    const p = offsetMeters(3.139, 101.6869, 111.32, 0);
    expect(p.lat).toBeCloseTo(3.14, 5);
    expect(p.lng).toBe(101.6869);
  });
});
