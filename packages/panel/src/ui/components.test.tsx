import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { Tag, ChannelTag } from './components.js';

describe('ui', () => {
  it('Tag renderiza children', () => { render(<Tag>Hola</Tag>); expect(screen.getByText('Hola')).toBeInTheDocument(); });
  it('ChannelTag muestra el canal', () => { render(<ChannelTag channel="whatsapp" />); expect(screen.getByText(/whatsapp/i)).toBeInTheDocument(); });
});
