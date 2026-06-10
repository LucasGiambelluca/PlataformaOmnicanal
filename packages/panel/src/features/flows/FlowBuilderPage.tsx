import { useEffect, useState, useCallback } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { FlowNode, FlowEdge } from '@pys/shared';
import { flowsApi, type FlowRow } from './flowsApi.js';
import { nodeTypes } from './nodeTypes.js';
import { Button } from '../../ui/components.js';

export function FlowBuilderPage() {
  const [list, setList] = useState<FlowRow[]>([]);
  const [current, setCurrent] = useState<FlowRow | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void flowsApi
      .list()
      .then(setList)
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : String(e)),
      );
  }, []);

  useEffect(() => {
    if (!current) return;
    setNodes(
      current.nodes.map((n: FlowNode) => ({
        id: n.id,
        type: n.type,
        data: n.data,
        position: n.position,
      })),
    );
    setEdges(
      current.edges.map((e: FlowEdge) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? undefined,
      })),
    );
  }, [current, setNodes, setEdges]);

  const onConnect = useCallback(
    (c: Connection) => setEdges((eds) => addEdge(c, eds)),
    [setEdges],
  );

  async function save() {
    if (!current) return;
    setSaving(true);
    setError(null);
    try {
      const body = {
        name: current.name,
        trigger: current.trigger,
        nodes: nodes.map((n) => ({
          id: n.id,
          type: n.type,
          data: n.data,
          position: n.position,
        })) as FlowNode[],
        edges: edges.map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
          sourceHandle: e.sourceHandle ?? null,
        })) as FlowEdge[],
      };
      const saved = await flowsApi.update(current.id, body);
      setCurrent(saved);
      setList(await flowsApi.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  async function activate() {
    if (!current) return;
    setError(null);
    try {
      await flowsApi.activate(current.id);
      setList(await flowsApi.list());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  function loadFlow(id: string) {
    void flowsApi
      .get(id)
      .then(setCurrent)
      .catch((e: unknown) =>
        setError(e instanceof Error ? e.message : String(e)),
      );
  }

  return (
    <div style={{ display: 'flex', height: '100%' }}>
      {/* Sidebar — list of flows */}
      <div
        style={{
          width: 230,
          borderRight: '1px solid #ddd',
          padding: 14,
          overflow: 'auto',
          background: '#fff',
        }}
      >
        <h3 style={{ marginTop: 0, color: 'var(--navy)' }}>Flujos</h3>
        {list.map((f) => (
          <div
            key={f.id}
            onClick={() => loadFlow(f.id)}
            style={{
              padding: '8px 10px',
              borderRadius: 6,
              cursor: 'pointer',
              fontWeight: current?.id === f.id ? 700 : 400,
              background:
                current?.id === f.id ? 'var(--cream)' : 'transparent',
            }}
          >
            {f.name}
            {f.isActive ? ' 🟢' : ''}
          </div>
        ))}
        {list.length === 0 && (
          <div style={{ color: '#888', fontSize: 13 }}>
            Sin flujos. Corré el seed o creá uno por API.
          </div>
        )}
      </div>

      {/* Canvas area */}
      <div style={{ flex: 1, position: 'relative' }}>
        {error && (
          <div
            style={{
              position: 'absolute',
              top: 10,
              left: 10,
              zIndex: 5,
              background: '#fee',
              color: '#900',
              padding: '6px 12px',
              borderRadius: 6,
              fontSize: 13,
            }}
          >
            {error}
          </div>
        )}
        {current && (
          <div
            style={{
              position: 'absolute',
              top: 10,
              right: 10,
              zIndex: 5,
              display: 'flex',
              gap: 8,
            }}
          >
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? 'Guardando…' : 'Guardar'}
            </Button>
            <Button variant="ghost" onClick={() => void activate()}>
              Activar
            </Button>
          </div>
        )}
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          // nodeTypes map uses `any` at boundary — acceptable for UI-only renderer
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          nodeTypes={nodeTypes as any}
          fitView
        >
          <Background />
          <Controls />
          <MiniMap />
        </ReactFlow>
      </div>
    </div>
  );
}
