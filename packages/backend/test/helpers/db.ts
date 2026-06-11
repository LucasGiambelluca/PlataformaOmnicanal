import { sql } from '../../src/db/client.js';

export async function resetDb(): Promise<void> {
  await sql`TRUNCATE TABLE
    channel_connections, flow_executions, flows,
    handoff_events, messages, intake_forms, appointments, legalsurf_orders,
    materia_abogado, agent_availability,
    conversations, channel_identities, contacts, users, offices
    RESTART IDENTITY CASCADE`;
}
export async function closeDb(): Promise<void> { await sql.end(); }
