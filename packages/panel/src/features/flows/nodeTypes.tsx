import { Handle, Position, type NodeProps } from '@xyflow/react';
import { NODE_CATALOG } from './nodeCatalog.js';

const LABELS: Record<string, string> = Object.fromEntries(NODE_CATALOG.map((n) => [n.type, n.label]));

function summary(type: string, data: Record<string, unknown>): string {
  if (type === 'message' || type === 'question') return String(data.text ?? '');
  if (type === 'condition') return `${data.varName ?? ''} ${data.op ?? ''} ${data.value ?? ''}`;
  if (type === 'switch') return `según ${data.varName ?? ''}`;
  if (type === 'keyword') return ((data.groups as { handle: string }[] | undefined) ?? []).map((g) => g.handle).join(' | ');
  if (type === 'aiOrchestrator') return ((data.intents as { handle: string }[] | undefined) ?? []).map((i) => i.handle).join(' | ');
  if (type === 'setMateria') return String(data.materia ?? '');
  if (type === 'setViabilidad') return String(data.viabilidad ?? '');
  if (type === 'setFollowUp') return String(data.followUp ?? '');
  if (type === 'setState') return String(data.state ?? '');
  if (type === 'handoff') return String(data.reason ?? '');
  return '';
}

/** Handles de salida (sourceHandle) que muestra cada tipo. [] = un source default sin id. */
function branchHandles(type: string, data: Record<string, unknown>): string[] {
  if (type === 'condition') return ['true', 'false'];
  if (type === 'switch') return [...((data.cases as { handle: string }[] | undefined) ?? []).map((c) => c.handle), 'default'];
  if (type === 'keyword') return [...((data.groups as { handle: string }[] | undefined) ?? []).map((g) => g.handle), 'none'];
  if (type === 'aiOrchestrator') return [...((data.intents as { handle: string }[] | undefined) ?? []).map((i) => i.handle), 'fallback'];
  return [];
}

function FlowNodeBox({ type, data }: { type: string; data: Record<string, unknown> }) {
  const s = summary(type, data);
  const branches = branchHandles(type, data);
  return (
    <div style={{ background: '#fff', border: '1px solid var(--navy)', borderRadius: 8, padding: '8px 12px', fontSize: 12, minWidth: 150, maxWidth: 240, position: 'relative' }}>
      {type !== 'start' && <Handle type="target" position={Position.Top} />}
      <b style={{ color: 'var(--navy)' }}>{LABELS[type] ?? type}</b>
      {s && <div style={{ color: '#555', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s}</div>}
      {branches.length === 0
        ? (type !== 'close' && <Handle type="source" position={Position.Bottom} />)
        : (
          <div style={{ marginTop: 6 }}>
            {branches.map((h) => (
              <div key={h} style={{ position: 'relative', fontSize: 10, color: '#777', textAlign: 'right', paddingRight: 10 }}>
                {h}
                <Handle type="source" id={h} position={Position.Right} style={{ position: 'relative', top: 'auto', transform: 'none', display: 'inline-block', marginLeft: 4 }} />
              </div>
            ))}
          </div>
        )}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const nodeTypes: Record<string, (props: NodeProps<any>) => JSX.Element> = Object.fromEntries(
  NODE_CATALOG.map((n) => [
    n.type,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (p: NodeProps<any>) => <FlowNodeBox type={n.type} data={(p.data as Record<string, unknown>) ?? {}} />,
  ]),
);
