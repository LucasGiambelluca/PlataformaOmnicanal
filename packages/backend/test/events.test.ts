import { describe, it, expect } from 'vitest';
import { bus } from '../src/core/events.js';
import type { WsEvent } from '@pys/shared';

describe('event bus', () => {
  it('emite y recibe', async () => {
    const got: WsEvent[] = [];
    const off = bus.subscribe((e) => got.push(e));
    bus.publish({ type: 'conversation:updated', conversation: { id: 'c1' } as never });
    off();
    expect(got).toHaveLength(1);
    expect(got[0]?.type).toBe('conversation:updated');
  });
});
