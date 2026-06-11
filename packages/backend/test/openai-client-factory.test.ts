import { describe, it, expect } from 'vitest';
import { createOpenAiClientWith } from '../src/ai/openai-client.js';

describe('createOpenAiClientWith', () => {
  it('devuelve un AiClient con los metodos del contrato', () => {
    const client = createOpenAiClientWith({ apiKey: 'sk-test', model: 'gpt-4o' });
    expect(typeof client.classify).toBe('function');
    expect(typeof client.transcribe).toBe('function');
    expect(typeof client.describeImage).toBe('function');
  });
});
