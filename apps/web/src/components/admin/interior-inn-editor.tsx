import type { InteriorMap } from '@aozoraquest/core';

type Inn = NonNullable<InteriorMap['inn']>;

/** 内部マップの休む場所 (1 つのマップに 1 つ): 宿屋か温泉 (D-ONSEN-001)。位置・値段の確かめは保存のとき setInteriors がする。 */
export function InteriorInnEditor({ map, onChange }: { map: InteriorMap; onChange: (inn: Inn | undefined) => void }) {
  const { inn } = map;
  const pick = (value: string) => {
    if (value === '') { onChange(undefined); return; }
    const center = Math.floor(map.size / 2);
    const { kind: _kind, ...base } = inn ?? { x: center, y: center, price: 0 };
    onChange(value === 'onsen' ? { ...base, kind: 'onsen' } : base);
  };
  const number = (key: 'x' | 'y' | 'price', label: string) => inn && (
    <label>{label} <input type="number" min={0} value={inn[key]} onChange={(e) => onChange({ ...inn, [key]: Number(e.target.value) })} style={{ width: '4.5em' }} /></label>
  );
  return (
    <div style={{ display: 'flex', gap: '0.4em', alignItems: 'center', flexWrap: 'wrap', fontSize: '0.8em' }}>
      <label>
        休む場所{' '}
        <select value={inn ? inn.kind ?? 'inn' : ''} onChange={(e) => pick(e.target.value)}>
          <option value="">なし</option>
          <option value="inn">宿屋</option>
          <option value="onsen">温泉</option>
        </select>
      </label>
      {number('x', 'x')}
      {number('y', 'y')}
      {number('price', 'パワー')}
    </div>
  );
}
