import { useState } from 'react';
import type { AuditReport } from '../sentinel/types';

interface TopologyGraphProps {
  graph: AuditReport['graph'];
}

const NODE_STYLES: Record<
  string,
  { bg: string; border: string; title: string; tag: string; tagBg: string }
> = {
  front_man: {
    bg: '#07241c',
    border: '#10b981',
    title: '#ecfdf5',
    tag: '#34d399',
    tagBg: 'rgba(16, 185, 129, 0.2)',
  },
  agent: {
    bg: '#0d1829',
    border: '#38bdf8',
    title: '#f0f9ff',
    tag: '#7dd3fc',
    tagBg: 'rgba(56, 189, 248, 0.16)',
  },
  peer: {
    bg: '#1c1033',
    border: '#a78bfa',
    title: '#f5f3ff',
    tag: '#ddd6fe',
    tagBg: 'rgba(167, 139, 250, 0.18)',
  },
  mcp: {
    bg: '#0a222d',
    border: '#22d3ee',
    title: '#ecfeff',
    tag: '#67e8f9',
    tagBg: 'rgba(34, 211, 238, 0.18)',
  },
  link_slot: {
    bg: '#271705',
    border: '#f59e0b',
    title: '#fffbeb',
    tag: '#fcd34d',
    tagBg: 'rgba(245, 158, 11, 0.18)',
  },
  missing: {
    bg: '#2e0814',
    border: '#f43f5e',
    title: '#fff1f2',
    tag: '#fda4af',
    tagBg: 'rgba(244, 63, 94, 0.22)',
  },
};

export function TopologyGraph({ graph }: TopologyGraphProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (graph.nodes.length === 0) {
    return (
      <div className="receipt-strip" style={{ textAlign: 'center', padding: 28 }}>
        No agent nodes found to render topology.
      </div>
    );
  }

  const depthMap = new Map<string, number>();
  const front = graph.nodes.find((n) => n.kind === 'front_man') ?? graph.nodes[0];
  const queue: Array<{ id: string; depth: number }> = [{ id: front.id, depth: 0 }];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    if (depthMap.has(curr.id)) continue;
    depthMap.set(curr.id, curr.depth);
    for (const edge of graph.edges) {
      if (edge.from === curr.id && !depthMap.has(edge.to)) {
        queue.push({ id: edge.to, depth: Math.min(curr.depth + 1, 3) });
      }
    }
  }
  for (const node of graph.nodes) {
    if (!depthMap.has(node.id)) {
      depthMap.set(node.id, node.kind === 'agent' ? 1 : 2);
    }
  }

  const layers = new Map<number, typeof graph.nodes>();
  for (const node of graph.nodes) {
    const d = depthMap.get(node.id) ?? 1;
    const arr = layers.get(d) ?? [];
    arr.push(node);
    layers.set(d, arr);
  }

  const width = 720;
  const layerKeys = [...layers.keys()].sort((a, b) => a - b);
  const rowGap = 118;
  const height = Math.max(260, layerKeys.length * rowGap + 42);

  const positions = new Map<string, { x: number; y: number }>();
  for (const d of layerKeys) {
    const nodesInRow = layers.get(d)!;
    const step = width / (nodesInRow.length + 1);
    nodesInRow.forEach((node, idx) => {
      positions.set(node.id, {
        x: step * (idx + 1),
        y: 54 + d * rowGap,
      });
    });
  }

  const activeNode = graph.nodes.find((n) => n.id === selectedId) ?? front;
  const outgoingEdges = graph.edges.filter((e) => e.from === activeNode.id);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div
        style={{
          border: '1px solid var(--border)',
          borderRadius: 10,
          background: '#070b14',
          padding: 8,
          overflow: 'hidden',
        }}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          style={{ width: '100%', height: 'auto', display: 'block' }}
          role="img"
          aria-label="Agent network topology graph"
        >
          <defs>
            <pattern id="dot-grid" width="20" height="20" patternUnits="userSpaceOnUse">
              <circle cx="2" cy="2" r="1" fill="rgba(148, 163, 184, 0.14)" />
            </pattern>
            <marker id="edge-arrow" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
              <path d="M0,0 L7,3.5 L0,7 z" fill="#64748b" />
            </marker>
            <marker id="edge-arrow-peer" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
              <path d="M0,0 L7,3.5 L0,7 z" fill="#a78bfa" />
            </marker>
            <marker id="edge-arrow-bad" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
              <path d="M0,0 L7,3.5 L0,7 z" fill="#f43f5e" />
            </marker>
          </defs>

          <rect x="0" y="0" width={width} height={height} fill="url(#dot-grid)" rx="8" />

          {graph.edges.map((edge, idx) => {
            const fromPos = positions.get(edge.from);
            const toPos = positions.get(edge.to);
            if (!fromPos || !toPos) return null;
            const isBad = edge.kind === 'missing' || edge.from === edge.to;
            const isPeer = edge.kind === 'peer' || edge.kind === 'link_slot';

            if (edge.from === edge.to) {
              return (
                <path
                  key={`${edge.from}-${edge.to}-${idx}`}
                  d={`M ${fromPos.x + 88} ${fromPos.y - 10} C ${fromPos.x + 145} ${fromPos.y - 42}, ${fromPos.x + 145} ${fromPos.y + 42}, ${fromPos.x + 92} ${fromPos.y + 10}`}
                  fill="none"
                  stroke="#f43f5e"
                  strokeWidth="2"
                  strokeDasharray="4 3"
                  markerEnd="url(#edge-arrow-bad)"
                />
              );
            }

            const y1 = fromPos.y + 25;
            const y2 = toPos.y - 27;
            const midY = (y1 + y2) / 2;
            const pathD = `M ${fromPos.x} ${y1} C ${fromPos.x} ${midY}, ${toPos.x} ${midY}, ${toPos.x} ${y2}`;

            return (
              <path
                key={`${edge.from}-${edge.to}-${idx}`}
                d={pathD}
                fill="none"
                stroke={isBad ? '#f43f5e' : isPeer ? '#a78bfa' : '#475569'}
                strokeWidth={isPeer ? 2 : 1.6}
                strokeDasharray={isPeer ? '5 4' : undefined}
                markerEnd={
                  isBad ? 'url(#edge-arrow-bad)' : isPeer ? 'url(#edge-arrow-peer)' : 'url(#edge-arrow)'
                }
              />
            );
          })}

          {graph.nodes.map((node) => {
            const pos = positions.get(node.id);
            if (!pos) return null;
            const palette = NODE_STYLES[node.kind] ?? NODE_STYLES.agent;
            const isSelected = activeNode.id === node.id;
            const shortLabel = node.label.length > 23 ? `${node.label.slice(0, 20)}…` : node.label;

            return (
              <g
                key={node.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                onClick={() => setSelectedId(node.id)}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={-92}
                  y={-25}
                  width={184}
                  height={50}
                  rx={10}
                  fill={palette.bg}
                  stroke={palette.border}
                  strokeWidth={isSelected ? 2.4 : 1.3}
                />
                <text
                  x={0}
                  y={-4}
                  textAnchor="middle"
                  fill={palette.title}
                  fontSize="11.5"
                  fontWeight="600"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {shortLabel}
                </text>
                <rect x={-48} y={4} width={96} height={15} rx={7} fill={palette.tagBg} />
                <text
                  x={0}
                  y={14.5}
                  textAnchor="middle"
                  fill={palette.tag}
                  fontSize="8.8"
                  fontWeight="700"
                  fontFamily="Inter, sans-serif"
                >
                  {node.kind.replace('_', ' ').toUpperCase()}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="receipt-strip" style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
        <span>
          <strong>Selected Node:</strong> {activeNode.label} ({activeNode.kind}) · Schema:{' '}
          {activeNode.hasSchema ? 'Valid' : 'Missing'}
        </span>
        <span>
          <strong>Outgoing Edges ({outgoingEdges.length}):</strong>{' '}
          {outgoingEdges.length > 0
            ? outgoingEdges
                .map(
                  (e) =>
                    `${e.to}${e.slyDataAllowed.length ? ` [sly: ${e.slyDataAllowed.join(',')}]` : ''}`
                )
                .join(' · ')
            : 'Leaf node'}
        </span>
      </div>
    </div>
  );
}
