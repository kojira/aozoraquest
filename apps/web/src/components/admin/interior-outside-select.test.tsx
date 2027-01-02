// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { InteriorMap } from '@aozoraquest/core';
import { InteriorOutsideSelect } from './interior-outside-select';

afterEach(cleanup);
const castle: InteriorMap = { id: 'castle', name: '城', size: 4, tiles: new Uint8Array(16), parts: [{ terrain: 'castle-floor', name: '床', walkable: true }, { terrain: 'castle-wall', name: '壁', walkable: false }] };

it('歩けないパーツだけを選べて、山に戻すと項目が消える (D-CASTLE-002)', () => {
  const onChange = vi.fn();
  const { rerender } = render(<InteriorOutsideSelect map={castle} onChange={onChange} />);
  const select = () => screen.getByLabelText<HTMLSelectElement>('外側の絵');
  expect([...select().options].map((o) => o.value)).toEqual(['', '1']);
  fireEvent.change(select(), { target: { value: '1' } });
  expect(onChange).toHaveBeenLastCalledWith({ ...castle, outside: 1 });
  rerender(<InteriorOutsideSelect map={{ ...castle, outside: 1 }} onChange={onChange} />);
  expect(select().value).toBe('1');
  fireEvent.change(select(), { target: { value: '' } });
  expect(onChange.mock.lastCall![0]).toStrictEqual(castle);
});
