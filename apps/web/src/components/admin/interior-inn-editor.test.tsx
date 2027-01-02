// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { InteriorMap } from '@aozoraquest/core';
import { InteriorInnEditor } from './interior-inn-editor';

afterEach(cleanup);
const map = (inn?: InteriorMap['inn']): InteriorMap => ({ id: 'in-1', name: '村', size: 8, tiles: new Uint8Array(64), ...(inn ? { inn } : {}) });

it('宿屋と温泉を切りかえても場所・値段・名前は残り、宿屋に戻すと kind が消える (D-ONSEN-001)', () => {
  const onChange = vi.fn();
  const inn = { x: 2, y: 3, price: 5, name: '宿' };
  const { rerender } = render(<InteriorInnEditor map={map(inn)} onChange={onChange} />);
  const select = () => screen.getByLabelText(/休む場所/);
  fireEvent.change(select(), { target: { value: 'onsen' } });
  expect(onChange).toHaveBeenLastCalledWith({ ...inn, kind: 'onsen' });
  rerender(<InteriorInnEditor map={map({ ...inn, kind: 'onsen' })} onChange={onChange} />);
  expect(select()).toHaveProperty('value', 'onsen');
  fireEvent.change(select(), { target: { value: 'inn' } });
  expect(onChange.mock.lastCall![0]).toStrictEqual(inn);
});
