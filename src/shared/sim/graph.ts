// Lane layout for the commit graph. Rows are newest first; each commit sits in one lane.
import { ancestors, decorations, headId, short, type RepoState } from './engine.ts';

export interface GraphRow {
  id: string;
  short: string;
  subject: string;
  author: string;
  lane: number;
  refs: string[];
  isHead: boolean;
  isMerge: boolean;
  remoteOnly: boolean; // known locally only through a remote-tracking ref
}
export interface GraphEdge {
  from: number;
  to: number;
  fromLane: number;
  toLane: number;
  merge: boolean; // edge to a non-first parent
}
export interface GraphLayout {
  rows: GraphRow[];
  edges: GraphEdge[];
  lanes: number;
}

export function layoutGraph(s: RepoState): GraphLayout {
  const localTips = [...Object.values(s.branches), ...Object.values(s.tags), ...(headId(s) ? [headId(s)!] : [])];
  const trackTips = Object.values(s.tracking);
  const extra = s.merge ? [s.merge.theirs] : [];
  const local = new Set(localTips.flatMap((id) => [...ancestors(s, id)]));
  const ids = new Set([...local, ...[...trackTips, ...extra].flatMap((id) => [...ancestors(s, id)])]);
  const commits = [...ids].map((id) => s.commits[id]).sort((a, b) => b.seq - a.seq);
  const rowOf = new Map(commits.map((c, i) => [c.id, i]));
  const laneOf = new Map<string, number>();
  const lanes: (string | null)[] = [];
  const free = () => {
    const i = lanes.indexOf(null);
    return i === -1 ? lanes.length : i;
  };
  for (const c of commits) {
    let lane = lanes.indexOf(c.id);
    if (lane === -1) lane = free();
    for (let i = 0; i < lanes.length; i++) if (lanes[i] === c.id && i !== lane) lanes[i] = null;
    lanes[lane] = c.parents[0] && rowOf.has(c.parents[0]) ? c.parents[0] : null;
    for (const p of c.parents.slice(1)) if (rowOf.has(p) && !lanes.includes(p)) lanes[free()] = p;
    laneOf.set(c.id, lane);
  }
  const head = headId(s);
  const rows = commits.map((c) => ({
    id: c.id,
    short: short(c.id),
    subject: c.message.split('\n')[0],
    author: c.author.replace(/\s*<.*>/, ''),
    lane: laneOf.get(c.id)!,
    refs: decorations(s, c.id),
    isHead: c.id === head,
    isMerge: c.parents.length > 1,
    remoteOnly: !local.has(c.id),
  }));
  const edges: GraphEdge[] = [];
  commits.forEach((c, i) =>
    c.parents.forEach((p, k) => {
      const to = rowOf.get(p);
      if (to !== undefined) edges.push({ from: i, to, fromLane: laneOf.get(c.id)!, toLane: laneOf.get(p)!, merge: k > 0 });
    }),
  );
  return { rows, edges, lanes: Math.max(1, ...rows.map((r) => r.lane + 1)) };
}
