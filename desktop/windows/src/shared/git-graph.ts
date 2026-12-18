// Git Graph's lanes: each commit gets a column, and the lines from it to its parents are laid out the
// way `git log --graph` and the macOS GitGraphWindow draw them. Commits arrive newest first
// (`--date-order`); a lane stays reserved for a parent until that parent's row is reached.
import type { GitCommit } from "./ipc";

export interface GraphEdge { fromLane: number; toLane: number; toRow: number; parentHash: string }
export interface GraphRow { commit: GitCommit; lane: number; edges: GraphEdge[]; lanes: number; isMerge: boolean }

export function layoutGraph(commits: readonly GitCommit[]): GraphRow[] {
  const rowOf = new Map(commits.map((c, i) => [c.hash, i]));
  // lanes[i] = the hash the lane is waiting for, or null when free.
  const lanes: (string | null)[] = [];
  const rows: GraphRow[] = [];
  commits.forEach((commit, row) => {
    let lane = lanes.indexOf(commit.hash);
    if (lane === -1) {
      lane = lanes.indexOf(null);
      if (lane === -1) { lane = lanes.length; lanes.push(null); }
    }
    // Other lanes that waited for this commit end here (branches merging into it).
    for (let i = 0; i < lanes.length; i++) if (i !== lane && lanes[i] === commit.hash) lanes[i] = null;
    lanes[lane] = null;
    const edges: GraphEdge[] = [];
    commit.parents.forEach((parent, index) => {
      const parentRow = rowOf.get(parent);
      if (parentRow === undefined) return;
      let target = lanes.indexOf(parent);
      if (target === -1) {
        if (index === 0 && lanes[lane] === null) target = lane;
        else {
          target = lanes.indexOf(null);
          if (target === -1) { target = lanes.length; lanes.push(null); }
        }
        lanes[target] = parent;
      }
      edges.push({ fromLane: lane, toLane: target, toRow: parentRow, parentHash: parent });
    });
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    rows.push({ commit, lane, edges, lanes: Math.max(lanes.length, lane + 1), isMerge: commit.parents.length > 1 });
  });
  return rows;
}

/** The widest a row's lanes get, for the graph column's width. */
export function graphWidth(rows: readonly GraphRow[]): number {
  return rows.reduce((max, row) => Math.max(max, row.lanes, ...row.edges.map((e) => e.toLane + 1)), 1);
}

const PALETTE = ["#4f8ff7", "#e0823d", "#3fae6a", "#c75fd1", "#d4b13a", "#2fb2b2", "#e05a6a", "#8a8af0"];
export const laneColor = (lane: number) => PALETTE[lane % PALETTE.length];
