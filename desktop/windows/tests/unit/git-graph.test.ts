// Git Graph's lanes (macOS GitGraphLayout; GitGraphLayoutTests): each commit gets a column, and a line
// to each parent that turns into the parent's lane on the next row and runs straight down to it.
import { describe, expect, it } from "vitest";
import { graphWidth, laneColor, layoutGraph, type GraphRow } from "@shared/git-graph";
import type { GitCommit } from "@shared/ipc";

const commit = (hash: string, ...parents: string[]): GitCommit => ({ hash, parents, author: "A", date: 0, refs: [], subject: hash });
const lanes = (rows: GraphRow[]) => rows.map((r) => r.lane);
const edges = (row: GraphRow) => row.edges.map((e) => [e.fromLane, e.toLane, e.parentHash]);

/**
 * What the drawing needs: a line reaches its parent's lane one row down and then runs straight to the
 * parent, so no other commit may sit in that lane on the rows between, and two lines that share a lane
 * there must lead to the same parent.
 */
function expectDrawable(rows: GraphRow[]): void {
  const segments: { lane: number; from: number; to: number; parent: string }[] = [];
  rows.forEach((row, r) => {
    for (const edge of row.edges) {
      expect(edge.toRow, `${row.commit.hash} → ${edge.parentHash}`).toBeGreaterThan(r);
      expect(rows[edge.toRow].commit.hash).toBe(edge.parentHash);
      expect(rows[edge.toRow].lane, `${edge.parentHash} sits where the line from ${row.commit.hash} ends`).toBe(edge.toLane);
      expect(edge.fromLane).toBe(row.lane);
      for (let k = r + 1; k < edge.toRow; k++) {
        expect(rows[k].lane, `${rows[k].commit.hash} sits on the line ${row.commit.hash} → ${edge.parentHash}`).not.toBe(edge.toLane);
      }
      segments.push({ lane: edge.toLane, from: r + 1, to: edge.toRow, parent: edge.parentHash });
    }
  });
  for (const a of segments) for (const b of segments) {
    if (a === b || a.lane !== b.lane) continue;
    const overlap = Math.max(a.from, b.from) < Math.min(a.to, b.to);
    if (overlap) expect(a.parent, `lane ${a.lane} carries lines to ${a.parent} and ${b.parent} at once`).toBe(b.parent);
  }
  for (const row of rows) expect(row.lanes).toBeGreaterThan(row.lane);
}

describe("layoutGraph", () => {
  it("keeps a linear history in one lane", () => {
    const rows = layoutGraph([commit("c", "b"), commit("b", "a"), commit("a")]);
    expect(lanes(rows)).toEqual([0, 0, 0]);
    expect(rows.map((r) => r.edges.length)).toEqual([1, 1, 0]);
    expect(rows[0].edges[0]).toEqual({ fromLane: 0, toLane: 0, toRow: 1, parentHash: "b" });
    expect(rows.every((r) => !r.isMerge)).toBe(true);
    expect(graphWidth(rows)).toBe(1);
    expectDrawable(rows);
  });

  it("opens a lane for a merged branch that joins back at the fork point", () => {
    // m merges feature (f2 → f1) into main (m1); both fork from base.
    const rows = layoutGraph([commit("m", "m1", "f2"), commit("f2", "f1"), commit("m1", "base"), commit("f1", "base"), commit("base")]);
    expect(lanes(rows)).toEqual([0, 1, 0, 1, 0]);
    expect(rows[0].isMerge).toBe(true);
    expect(edges(rows[0])).toEqual([[0, 0, "m1"], [0, 1, "f2"]]);
    expect(edges(rows[3]), "the branch ends by joining main's lane").toEqual([[1, 0, "base"]]);
    expect(rows[4].edges).toEqual([]);
    expect(graphWidth(rows)).toBe(2);
    expectDrawable(rows);
  });

  it("gives a second branch tip a new lane and converges both on their parent", () => {
    const rows = layoutGraph([commit("x", "b"), commit("y", "b"), commit("b", "a"), commit("a")]);
    expect(lanes(rows)).toEqual([0, 1, 0, 0]);
    expect(edges(rows[1])).toEqual([[1, 0, "b"]]);
    expectDrawable(rows);
  });

  it("opens a lane for each parent of an octopus merge", () => {
    const rows = layoutGraph([commit("o", "p1", "p2", "p3"), commit("p3", "r"), commit("p2", "r"), commit("p1", "r"), commit("r")]);
    expect(rows[0].edges.map((e) => e.toLane)).toEqual([0, 1, 2]);
    expect(lanes(rows).slice(0, 4)).toEqual([0, 2, 1, 0]);
    // All three lines end at the root. (The Mac draws the root back in lane 0 and merges lanes 1
    // and 2 into it there; this layout keeps one lane per parent, so the root stays in the lane the
    // first child to reach it opened, and the line from p1 turns into it.)
    expect(rows.slice(1, 4).map((r) => r.edges[0].toLane)).toEqual([rows[4].lane, rows[4].lane, rows[4].lane]);
    expect(graphWidth(rows)).toBe(3);
    expectDrawable(rows);
  });

  it("reuses the lane a parent already has", () => {
    // Both merges take `side` as a second parent; the second one finds its lane already open.
    const rows = layoutGraph([commit("m2", "m1", "side"), commit("m1", "base", "side"), commit("side", "base"), commit("base")]);
    expect(edges(rows[0])).toEqual([[0, 0, "m1"], [0, 1, "side"]]);
    expect(edges(rows[1])).toEqual([[0, 0, "base"], [0, 1, "side"]]);
    expect(rows[2].lane).toBe(1);
    expectDrawable(rows);
  });

  it("leaves no line for a parent cut off by the history's limit", () => {
    const rows = layoutGraph([commit("c", "b"), commit("b", "a")]);
    expect(rows[1].edges).toEqual([]);
    expect(lanes(rows)).toEqual([0, 0]);
    expectDrawable(rows);
  });

  it("puts a new root in the first free lane", () => {
    const rows = layoutGraph([commit("a2", "a1"), commit("b1"), commit("a1")]);
    expect(lanes(rows)).toEqual([0, 1, 0]);
    expectDrawable(rows);
  });

  it("has nothing to draw for no commits", () => {
    expect(layoutGraph([])).toEqual([]);
    expect(graphWidth([]), "the column keeps one lane").toBe(1);
  });

  it("keeps every line clear of other commits in generated histories", () => {
    // A deterministic pseudo-random generator, so a failure is reproducible.
    let seed = 12345;
    const random = () => { seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648; return seed / 2_147_483_648; };
    for (let round = 0; round < 200; round++) {
      const count = 2 + Math.floor(random() * 30);
      // Build oldest first, then list newest first as `git log --date-order` does.
      const built: GitCommit[] = [];
      for (let i = 0; i < count; i++) {
        const parents: string[] = [];
        if (i > 0 && random() > 0.08) parents.push(built[Math.max(0, i - 1 - Math.floor(random() * 4))].hash);
        if (i > 1 && random() < 0.25) {
          const other = built[Math.floor(random() * i)].hash;
          if (!parents.includes(other)) parents.push(other);
        }
        built.push(commit(`c${round}-${i}`, ...parents));
      }
      const rows = layoutGraph([...built].reverse());
      expectDrawable(rows);
    }
  });
});

describe("laneColor", () => {
  it("cycles through eight colours", () => {
    expect(laneColor(0)).toBe(laneColor(8));
    expect(new Set(Array.from({ length: 8 }, (_, i) => laneColor(i))).size).toBe(8);
    expect(laneColor(3)).toMatch(/^#[0-9a-f]{6}$/);
  });
});
