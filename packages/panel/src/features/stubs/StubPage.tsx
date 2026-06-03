export function StubPage({ title }: { title: string }) {
  return (
    <div style={{ padding: 40 }}>
      <h1 style={{ color: 'var(--navy)', fontWeight: 900 }}>{title}</h1>
      <p style={{ color: 'var(--muted)' }}>Sección en construcción — se habilita en su fase. La navegación y el contrato de datos ya existen.</p>
    </div>
  );
}
