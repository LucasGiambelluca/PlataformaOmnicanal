import { useEffect, useState, useCallback } from 'react';
import { ReactFlow, Background, Controls, MiniMap, addEdge, useNodesState, useEdgesState, type Connection, type Node, type Edge } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { FlowNode, FlowEdge, FlowTrigger } from '@pys/shared';
import { flowsApi, type FlowRow } from './flowsApi.js';
import { nodeTypes } from './nodeTypes.js';
import { NODE_CATALOG, CATEGORIES } from './nodeCatalog.js';
import { NodeConfigPanel } from './NodeConfigPanel.js';
import { FlowToolbar } from './FlowToolbar.js';
import { cleanupEdges, branchHandles } from './edgeCleanup.js';
import { Button } from '../../ui/components.js';
import { useAuth } from '../../lib/auth.js';

export function FlowBuilderPage() {
  const { user } = useAuth();
  // El builder es solo para administradores (el backend ya exige config:global).
  if (user && user.role !== 'admin') {
    return <div style={{ padding: 24, color: 'var(--muted)' }}>Solo los administradores pueden editar flujos.</div>;
  }
  return <FlowBuilder />;
}

function FlowBuilder() {
  const [list, setList] = useState<FlowRow[]>([]);
  const [current, setCurrent] = useState<FlowRow | null>(null);
  const [name, setName] = useState('');
  const [trigger, setTrigger] = useState<FlowTrigger>({ channel: 'whatsapp', type: 'channel' });
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshList = useCallback(() => flowsApi.list().then(setList).catch((e) => setError(e instanceof Error ? e.message : String(e))), []);
  useEffect(() => { void refreshList(); }, [refreshList]);

  useEffect(() => {
    if (!current) return;
    setName(current.name);
    setTrigger(current.trigger);
    setNodes(current.nodes.map((n: FlowNode) => ({ id: n.id, type: n.type, data: n.data, position: n.position })));
    setEdges(current.edges.map((e: FlowEdge) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? undefined })));
    setSelected(null);
  }, [current, setNodes, setEdges]);

  const onConnect = useCallback((c: Connection) => setEdges((eds) => addEdge(c, eds)), [setEdges]);

  function addNode(type: string) {
    const meta = NODE_CATALOG.find((m) => m.type === type);
    if (!meta) return;
    const id = `${type}-${nodes.length + 1}-${Math.floor(Math.random() * 1e6)}`;
    // structuredClone: defaultData tiene arrays anidados (intents/cases/groups);
    // un spread shallow los compartiría entre nodos creados del mismo catálogo.
    setNodes((ns) => [...ns, { id, type, data: structuredClone(meta.defaultData), position: { x: 200, y: 80 + ns.length * 70 } }]);
  }

  function updateNodeData(data: Record<string, unknown>) {
    if (!selected) return;
    const node = nodes.find((n) => n.id === selected);
    if (!node) return;
    const validBranches = branchHandles(node.type as string, data);
    setNodes((ns) => ns.map((n) => (n.id === selected ? { ...n, data } : n)));
    if (validBranches.length) setEdges((eds) => cleanupEdges(eds, selected, validBranches));
  }

  async function newFlow() {
    setError(null);
    try {
      const created = await flowsApi.create({ name: 'Nuevo flujo', trigger: { channel: 'whatsapp', type: 'channel' }, nodes: [{ id: 'start', type: 'start', data: {}, position: { x: 100, y: 100 } }], edges: [] });
      await refreshList();
      setCurrent(created);
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function save() {
    if (!current) return;
    setSaving(true); setError(null);
    try {
      const body = {
        name, trigger,
        nodes: nodes.map((n) => ({ id: n.id, type: n.type, data: n.data, position: n.position })) as FlowNode[],
        edges: edges.map((e) => ({ id: e.id, source: e.source, target: e.target, sourceHandle: e.sourceHandle ?? null })) as FlowEdge[],
      };
      const saved = await flowsApi.update(current.id, body);
      setCurrent(saved); await refreshList();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setSaving(false); }
  }

  async function activate() {
    if (!current) return;
    setError(null);
    try { await flowsApi.activate(current.id); await refreshList(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  async function remove() {
    if (!current || !confirm(`¿Borrar el flujo "${current.name}"?`)) return;
    setError(null);
    try { await flowsApi.remove(current.id); setCurrent(null); await refreshList(); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
  }

  const selectedNode = nodes.find((n) => n.id === selected) ?? null;

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      <div style={{ width: 210, borderRight: '1px solid #ddd', padding: 12, overflow: 'auto', background: '#fff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h3 style={{ margin: 0, color: 'var(--navy)' }}>Flujos</h3>
          <Button onClick={() => void newFlow()}>+ Nuevo</Button>
        </div>
        {list.map((f) => (
          <div key={f.id} onClick={() => void flowsApi.get(f.id).then(setCurrent)} style={{ padding: '6px 8px', borderRadius: 6, cursor: 'pointer', fontWeight: current?.id === f.id ? 700 : 400, background: current?.id === f.id ? 'var(--cream)' : 'transparent' }}>
            {f.name}{f.isActive ? ' 🟢' : ''}
          </div>
        ))}
        <h4 style={{ color: 'var(--navy)', marginBottom: 4 }}>Agregar nodo</h4>
        {CATEGORIES.map((cat) => (
          <div key={cat} style={{ marginBottom: 6 }}>
            <div style={{ fontSize: 10, color: '#999', textTransform: 'uppercase' }}>{cat}</div>
            {NODE_CATALOG.filter((m) => m.category === cat).map((m) => (
              <div key={m.type} onClick={() => current && addNode(m.type)} style={{ padding: '4px 8px', fontSize: 12, cursor: current ? 'pointer' : 'not-allowed', color: current ? 'var(--navy)' : '#bbb', borderRadius: 4 }}>
                + {m.label}
              </div>
            ))}
          </div>
        ))}
      </div>

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        {current && (
          <FlowToolbar name={name} trigger={trigger} isActive={current.isActive} saving={saving}
            onName={setName} onTrigger={setTrigger} onSave={() => void save()} onActivate={() => void activate()} onDelete={() => void remove()} />
        )}
        <div style={{ flex: 1, position: 'relative' }}>
          {error && <div style={{ position: 'absolute', top: 10, left: 10, zIndex: 5, background: '#fee', color: '#900', padding: '6px 12px', borderRadius: 6, fontSize: 13 }}>{error}</div>}
          <ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect}
            onNodeClick={(_e, n) => setSelected(n.id)} onPaneClick={() => setSelected(null)}
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            nodeTypes={nodeTypes as any} deleteKeyCode={['Backspace', 'Delete']} fitView>
            <Background /><Controls /><MiniMap />
          </ReactFlow>
        </div>
      </div>

      <div style={{ width: 280, borderLeft: '1px solid #ddd', background: '#fff', overflow: 'auto' }}>
        <NodeConfigPanel node={selectedNode} onChange={updateNodeData} />
      </div>
    </div>
  );
}
