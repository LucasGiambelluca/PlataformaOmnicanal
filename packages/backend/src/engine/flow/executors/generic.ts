import type { NodeExecutor } from '../types.js';

function interpolate(text: string, context: Record<string, unknown>): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => String(context[k] ?? ''));
}

export const startExec: NodeExecutor = { type: 'start', run: () => ({}) };

export const messageExec: NodeExecutor = {
  type: 'message',
  run: (node, ctx) => ({ actions: [{ kind: 'reply', text: interpolate(String(node.data.text ?? ''), ctx.context) }] }),
};

export const questionExec: NodeExecutor = {
  type: 'question',
  run: (node, ctx) => {
    if (!ctx.resuming) {
      const text = interpolate(String(node.data.text ?? ''), ctx.context);
      return { ...(text ? { actions: [{ kind: 'reply', text }] } : {}), waitForInput: true };
    }
    const varName = String(node.data.varName ?? 'answer');
    return { context: { [varName]: ctx.input } };
  },
};

export const conditionExec: NodeExecutor = {
  type: 'condition',
  run: (node, ctx) => {
    const v = String(ctx.context[String(node.data.varName)] ?? '').toLowerCase();
    const val = String(node.data.value ?? '').toLowerCase();
    const op = String(node.data.op ?? 'equals');
    let ok = false;
    if (op === 'equals') ok = v === val;
    else if (op === 'not_equals') ok = v !== val;
    else if (op === 'contains') ok = v.includes(val);
    return { branch: ok ? 'true' : 'false' };
  },
};

export const switchExec: NodeExecutor = {
  type: 'switch',
  run: (node, ctx) => {
    const v = String(ctx.context[String(node.data.varName)] ?? '');
    const cases = (node.data.cases as { value: string; handle: string }[] | undefined) ?? [];
    const match = cases.find((c) => c.value === v);
    return { branch: match ? match.handle : 'default' };
  },
};

export const keywordExec: NodeExecutor = {
  type: 'keyword',
  run: (node, ctx) => {
    const groups = (node.data.groups as { handle: string; patterns: string[] }[] | undefined) ?? [];
    const input = ctx.input.toLowerCase();
    for (const g of groups) {
      if (g.patterns.some((p) => new RegExp(p, 'i').test(input))) return { branch: g.handle };
    }
    return { branch: 'none' };
  },
};
