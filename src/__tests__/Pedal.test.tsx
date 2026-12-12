// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Pedal } from '../components/Pedal';

describe('Pedal keyboard steps', () => {
  afterEach(cleanup);

  it('quick arrow presses step from the position asked for, not from the slower applied pedal', () => {
    // The applied pedal (value) lags: it is still 0 while four presses arrive.
    const onChange = vi.fn();
    render(<Pedal kind="throttle" value={0} onChange={onChange} keyHint="" />);
    const pedal = screen.getByRole('slider', { name: 'Throttle' });
    for (let i = 0; i < 4; i++) fireEvent.keyDown(pedal, { key: 'ArrowUp' });
    expect(onChange.mock.calls.map((c) => Math.round(c[0] * 100))).toEqual([10, 20, 30, 40]);
    fireEvent.keyDown(pedal, { key: 'ArrowDown' });
    expect(Math.round(onChange.mock.calls.at(-1)![0] * 100)).toBe(30);
    fireEvent.keyDown(pedal, { key: 'End' });
    fireEvent.keyDown(pedal, { key: 'ArrowDown' });
    expect(Math.round(onChange.mock.calls.at(-1)![0] * 100)).toBe(90);
    fireEvent.keyDown(pedal, { key: 'Home' });
    expect(onChange.mock.calls.at(-1)![0]).toBe(0);
  });

  it('steps land on whole tens from a touch position, and a touch takes over from the keys', () => {
    const onChange = vi.fn();
    const { rerender } = render(<Pedal kind="throttle" value={0.35} onChange={onChange} keyHint="" />);
    const pedal = screen.getByRole('slider', { name: 'Throttle' });
    fireEvent.keyDown(pedal, { key: 'ArrowUp' });
    expect(Math.round(onChange.mock.calls.at(-1)![0] * 100)).toBe(40);
    // Losing focus releases the pedal and forgets the key position.
    fireEvent.blur(window);
    rerender(<Pedal kind="throttle" value={0.2} onChange={onChange} keyHint="" />);
    fireEvent.keyDown(pedal, { key: 'ArrowUp' });
    expect(Math.round(onChange.mock.calls.at(-1)![0] * 100)).toBe(30);
  });
});
