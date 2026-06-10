import { Handle, Position, type NodeProps } from '@xyflow/react';

const LABELS: Record<string, string> = {
  start: 'Inicio',
  message: 'Mensaje',
  question: 'Pregunta',
  condition: 'Condición',
  switch: 'Switch',
  keyword: 'Palabras clave',
  setMateria: 'Set Materia',
  setViabilidad: 'Set Viabilidad',
  setFollowUp: 'Set Seguimiento',
  setState: 'Set Estado',
  handoff: 'Derivar a humano',
  close: 'Cerrar',
  aiAgent: 'Agente IA',
};

function summary(type: string, data: Record<string, unknown>): string {
  if (type === 'message' || type === 'question') return String(data.text ?? '');
  if (type === 'condition') return `${data.varName} ${data.op} ${data.value}`;
  if (type === 'switch') return `según ${data.varName}`;
  if (type === 'keyword')
    return (
      (data.groups as { handle: string }[] | undefined)
        ?.map((g) => g.handle)
        .join(' | ') ?? ''
    );
  if (type === 'setMateria') return String(data.materia ?? '');
  if (type === 'setViabilidad') return String(data.viabilidad ?? '');
  if (type === 'setFollowUp') return String(data.followUp ?? '');
  if (type === 'setState') return String(data.state ?? '');
  if (type === 'handoff') return String(data.reason ?? '');
  return '';
}

function FlowNodeBox({ type, data }: { type: string; data: Record<string, unknown> }) {
  const s = summary(type, data);
  return (
    <div
      style={{
        background: '#fff',
        border: '1px solid var(--navy)',
        borderRadius: 8,
        padding: '8px 12px',
        fontSize: 12,
        minWidth: 150,
        maxWidth: 240,
      }}
    >
      {type !== 'start' && <Handle type="target" position={Position.Top} />}
      <b style={{ color: 'var(--navy)' }}>{LABELS[type] ?? type}</b>
      {s && (
        <div
          style={{
            color: '#555',
            marginTop: 4,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {s}
        </div>
      )}
      {type !== 'close' && <Handle type="source" position={Position.Bottom} />}
    </div>
  );
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const nodeTypes: Record<string, (props: NodeProps<any>) => JSX.Element> = Object.fromEntries(
  Object.keys(LABELS).map((t) => [
    t,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (p: NodeProps<any>) => (
      <FlowNodeBox type={t} data={(p.data as Record<string, unknown>) ?? {}} />
    ),
  ]),
);
