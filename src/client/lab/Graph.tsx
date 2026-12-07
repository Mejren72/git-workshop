import { layoutGraph } from '../../shared/sim/graph.ts';
import type { RepoState } from '../../shared/sim/engine.ts';

const ROW = 34;
const LANE = 16;
const PAD = 11;
const LANE_COLORS = ['var(--lane-0)', 'var(--lane-1)', 'var(--lane-2)', 'var(--lane-3)'];
const laneColor = (l: number) => LANE_COLORS[l % LANE_COLORS.length];

function chipClass(ref: string) {
  if (ref.startsWith('HEAD')) return 'chip-head';
  if (ref.startsWith('tag: ')) return 'chip-tag';
  if (ref.includes('/')) return 'chip-remote';
  return 'chip-branch';
}

export function CommitGraph({ repo }: { repo: RepoState }) {
  const g = layoutGraph(repo);
  if (!g.rows.length)
    return <p className="muted" style={{ margin: 0 }}>{repo.initialized ? 'No commits yet. Your first commit will appear here.' : 'Not a repository yet. Run git init to start one.'}</p>;
  const width = PAD * 2 + (g.lanes - 1) * LANE;
  const x = (lane: number) => PAD + lane * LANE;
  const y = (row: number) => row * ROW + ROW / 2;
  return (
    <div className="graph" style={{ height: g.rows.length * ROW }}>
      <svg width={width} height={g.rows.length * ROW} aria-hidden="true">
        {g.edges.map((e, i) => {
          const x1 = x(e.fromLane);
          const x2 = x(e.toLane);
          const y1 = y(e.from);
          const y2 = y(e.to);
          let d: string;
          let lane: number;
          if (x1 === x2) {
            d = `M${x1},${y1} L${x2},${y2}`;
            lane = e.fromLane;
          } else if (e.merge) {
            d = `M${x1},${y1} C${x1},${y1 + ROW * 0.6} ${x2},${y1 + ROW * 0.4} ${x2},${y1 + ROW} L${x2},${y2}`;
            lane = e.toLane;
          } else {
            d = `M${x1},${y1} L${x1},${y2 - ROW} C${x1},${y2 - ROW * 0.4} ${x2},${y2 - ROW * 0.6} ${x2},${y2}`;
            lane = e.fromLane;
          }
          return <path key={i} d={d} fill="none" stroke={laneColor(lane)} strokeWidth={2.2} strokeLinecap="round" />;
        })}
        {g.rows.map((r, i) => (
          <g key={r.id}>
            {r.isHead && <circle cx={x(r.lane)} cy={y(i)} r={8.5} fill="none" stroke="var(--graph-accent)" strokeWidth={2} />}
            <circle cx={x(r.lane)} cy={y(i)} r={r.isMerge ? 5.5 : 4.8} fill={r.remoteOnly ? 'var(--terminal-bg)' : laneColor(r.lane)} stroke={laneColor(r.lane)} strokeWidth={2} />
            {r.isMerge && <circle cx={x(r.lane)} cy={y(i)} r={2} fill="var(--terminal-bg)" />}
          </g>
        ))}
      </svg>
      <ol aria-label="Commits, newest first">
        {g.rows.map((r) => (
          <li key={r.id} className={`graph-row${r.isHead ? ' is-head' : ''}${r.remoteOnly ? ' remote-only' : ''}`} style={{ paddingLeft: width + 4 }}>
            <span className="sha">{r.short}</span>
            {r.refs.map((ref) => (
              <span key={ref} className={`ref-chip ${chipClass(ref)}`}>{ref}</span>
            ))}
            {r.isMerge && <span className="ref-chip chip-tag" title="Merge commit with two parents">merge</span>}
            <span className="subject" title={`${r.subject} — ${r.author}`}>{r.subject}</span>
            {r.remoteOnly && <span className="muted" style={{ fontSize: '0.75rem' }}>(fetched, not merged)</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}
