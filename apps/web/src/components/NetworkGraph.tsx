import { memo, useEffect, useMemo } from 'react';
import { Background, Controls, Edge, Handle, MarkerType, Node, NodeProps, Position, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useTheme } from '../theme';
import type { GraphDto, GraphNode } from '@mokengeli/shared';

type Kind = Exclude<GraphNode['kind'], 'DEVICE'>;
const KIND: Record<Kind, { icon: string; sub: string; ring: string; dot: string }> = {
  VICTIM: { icon: '👤', sub: 'Victime', ring: 'border-slate-600', dot: 'bg-slate-400' },
  MULE: { icon: '●', sub: 'Compte récent', ring: 'border-orange-500/70', dot: 'bg-orange-400' },
  LENT: { icon: '●', sub: 'Compte prêté', ring: 'border-yellow-400/70', dot: 'bg-yellow-300' },
  AGENT: { icon: '🏪', sub: 'Agent de terrain', ring: 'border-sky-500/70', dot: 'bg-sky-400' },
};
// Columns, left to right: victims → recent accounts → lent accounts → field agents
const COL_X: Record<Kind, number> = { VICTIM: 0, MULE: 290, LENT: 580, AGENT: 900 };
const ROW = 76;
const W = 200;

interface NodeData extends Record<string, unknown> {
  node: GraphNode;
  rebound: boolean;
}

const AccountNode = memo(function AccountNode({ data }: NodeProps<Node<NodeData>>) {
  const n = data.node;
  const k = KIND[n.kind as Kind];
  const status = n.frozen ? '❄ Gelé' : n.suspended ? '⛔ Suspendu' : null;
  return (
    <div
      className={`rounded-xl border bg-slate-900 px-3 py-2 ${n.flagged ? 'node-flagged border-rose-500' : k.ring}`}
      style={{ width: W }}
    >
      <Handle type="target" position={Position.Left} />
      <Handle type="target" position={Position.Top} id="top" />
      <div className="flex items-center gap-2">
        {n.kind === 'MULE' || n.kind === 'LENT' ? <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${k.dot}`} /> : <span className="text-sm">{k.icon}</span>}
        <span className="truncate text-[13px] font-semibold text-slate-50">{n.label}</span>
      </div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
        <span className="text-slate-400">{k.sub}</span>
        {data.rebound && <span className="rounded bg-slate-700 px-1 text-slate-200">📱 nouveau tél.</span>}
        {status && <span className={`ml-auto font-semibold ${n.frozen ? 'text-sky-300' : 'text-rose-300'}`}>{status}</span>}
      </div>
      <Handle type="source" position={Position.Right} />
      <Handle type="source" position={Position.Bottom} id="bottom" />
    </div>
  );
});

const nodeTypes = { account: AccountNode };

function layout(g: GraphDto): { nodes: Node<NodeData>[]; edges: Edge[] } {
  const rebound = new Set(g.edges.filter((e) => e.kind === 'REBIND').map((e) => e.target));
  const byKind = (k: Kind) => g.nodes.filter((n) => n.kind === k).sort((a, b) => a.id.localeCompare(b.id, 'fr', { numeric: true }));
  const nodes: Node<NodeData>[] = [];
  const pos = new Map<string, { x: number; y: number; kind: Kind }>();
  for (const k of ['VICTIM', 'MULE', 'LENT', 'AGENT'] as Kind[]) {
    const list = byKind(k);
    // Transfers inside a column (mule → mule) are drawn as short vertical arrows: put the receiver right below the sender.
    const ids = new Set(list.map((n) => n.id));
    for (const e of g.edges) {
      if (e.kind !== 'TRANSFER' || !ids.has(e.source) || !ids.has(e.target)) continue;
      const t = list.findIndex((n) => n.id === e.target);
      const [moved] = list.splice(t, 1);
      list.splice(list.findIndex((n) => n.id === e.source) + 1, 0, moved);
    }
    const h = (list.length - 1) * ROW;
    list.forEach((n, i) => {
      const p = { x: COL_X[k], y: i * ROW - h / 2 };
      pos.set(n.id, { ...p, kind: k });
      nodes.push({ id: n.id, type: 'account', position: p, data: { node: n, rebound: rebound.has(n.id) }, draggable: true });
    });
  }

  const edges: Edge[] = [];
  for (const e of g.edges) {
    if (e.kind === 'REBIND') continue; // shown as a badge on the account
    const s = pos.get(e.source);
    const t = pos.get(e.target);
    if (!s || !t) continue;
    const sameColumn = s.x === t.x;
    const vertical = sameColumn ? { sourceHandle: 'bottom', targetHandle: 'top' } : {};
    if (e.kind === 'TRANSFER') {
      const color = e.manipulation ? '#f59e0b' : s.kind === 'VICTIM' ? '#64748b' : '#f97316';
      edges.push({
        id: e.id,
        source: e.source,
        target: e.target,
        ...vertical,
        animated: s.kind !== 'VICTIM',
        label: `${e.manipulation ? '⚠ ' : ''}${e.amount} $`,
        labelStyle: { fill: e.manipulation ? 'var(--color-amber-400)' : 'var(--color-slate-300)', fontWeight: 600, fontSize: 11 },
        labelBgStyle: { fill: 'var(--color-slate-900)' },
        labelBgPadding: [4, 2],
        style: { stroke: color, strokeWidth: e.manipulation ? 2 : 1.5 },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
      });
    } else {
      const blocked = e.status === 'BLOCKED';
      const held = e.status === 'HELD' || e.status === 'PENDING';
      const color = blocked ? '#ef4444' : held ? '#f59e0b' : '#22c55e';
      edges.push({
        id: e.id,
        source: e.source,
        target: e.target,
        label: `${blocked ? 'Bloqué' : held ? 'Suspendu' : 'Payé'} · ${e.amount} $`,
        labelStyle: { fill: color, fontWeight: 700, fontSize: 11 },
        labelBgStyle: { fill: 'var(--color-slate-900)' },
        labelBgPadding: [4, 2],
        style: { stroke: color, strokeWidth: 2, strokeDasharray: blocked ? '6 4' : undefined },
        markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
      });
    }
  }
  return { nodes, edges };
}

function Inner({ graph }: { graph: GraphDto }) {
  const { nodes, edges } = useMemo(() => layout(graph), [graph]);
  const rf = useReactFlow();
  const theme = useTheme();
  useEffect(() => {
    const t = setTimeout(() => rf.fitView({ padding: 0.12, duration: 300 }), 60);
    return () => clearTimeout(t);
  }, [nodes.length, rf]);
  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      fitView
      fitViewOptions={{ padding: 0.12 }}
      minZoom={0.15}
      maxZoom={1.1}
      nodesConnectable={false}
      proOptions={{ hideAttribution: true }}
    >
      <Background color={theme === 'dark' ? '#1e293b' : '#cbd5e1'} gap={28} size={1} />
      <Controls showInteractive={false} position="bottom-right" />
    </ReactFlow>
  );
}

function Legend() {
  const item = 'flex items-center gap-1.5';
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
      <span className={item}><span className="h-2 w-2 rounded-full bg-orange-400" />Compte récent</span>
      <span className={item}><span className="h-2 w-2 rounded-full bg-yellow-300" />Compte prêté</span>
      <span className={item}><span className="h-0.5 w-4 bg-emerald-500" />Retrait payé</span>
      <span className={item}><span className="h-0.5 w-4 bg-amber-500" />Suspendu</span>
      <span className={item}><span className="h-0.5 w-4 border-t-2 border-dashed border-rose-500" />Bloqué</span>
      <span className={item}><span className="h-2 w-2 rounded-full ring-2 ring-rose-500" />Réseau signalé</span>
    </div>
  );
}

export default function NetworkGraph({ graph }: { graph: GraphDto }) {
  const accounts = graph.nodes.filter((n) => n.kind === 'MULE' || n.kind === 'LENT').length;
  const victims = graph.nodes.filter((n) => n.kind === 'VICTIM').length;
  return (
    <div className="flex h-full w-full flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-800 px-4 py-2.5">
        <h2 className="text-sm font-semibold text-slate-200">Graphe du réseau</h2>
        {graph.nodes.length > 0 && (
          <span className="text-xs text-slate-500">
            {accounts} comptes suspects · {victims} victimes
          </span>
        )}
        <div className="ml-auto">
          <Legend />
        </div>
      </div>
      <div className="relative min-h-0 flex-1">
        {graph.nodes.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-slate-500">
            <div className="text-4xl">🕸</div>
            <div className="text-base">Aucun compte suspect</div>
            <div className="text-sm">Lancez une attaque pour voir le réseau se dessiner.</div>
          </div>
        ) : (
          <ReactFlowProvider>
            <Inner graph={graph} />
          </ReactFlowProvider>
        )}
      </div>
    </div>
  );
}
