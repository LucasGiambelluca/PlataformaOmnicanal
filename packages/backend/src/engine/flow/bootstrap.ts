import { register } from './registry.js';
import { startExec, messageExec, questionExec, conditionExec, switchExec, keywordExec } from './executors/generic.js';
import { setMateriaExec, setViabilidadExec, setFollowUpExec, setStateExec, handoffExec, closeExec } from './executors/legal.js';
import { aiAgentExec } from './executors/ai-agent.js';
import { aiOrchestratorExec } from './executors/ai-orchestrator.js';
import { agendarCitaExec } from './executors/agendar-cita.js';

let done = false;
export function registerExecutors(): void {
  if (done) return;
  [startExec, messageExec, questionExec, conditionExec, switchExec, keywordExec,
   setMateriaExec, setViabilidadExec, setFollowUpExec, setStateExec, handoffExec, closeExec,
   aiAgentExec, aiOrchestratorExec, agendarCitaExec].forEach(register);
  done = true;
}
