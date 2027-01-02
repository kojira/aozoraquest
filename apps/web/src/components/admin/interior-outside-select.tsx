import { isInteriorOutsidePart, type InteriorMap } from '@aozoraquest/core';

/** 内部マップの外側 (範囲外のマス) の絵 (D-CASTLE-002)。歩けないパーツだけを選べる。省略 = 山。専用パーツの無いマップでは使えないので出さない。 */
export function InteriorOutsideSelect({ map, onChange }: { map: InteriorMap; onChange: (map: InteriorMap) => void }) {
  if (!map.parts) return null;
  return (
    <label>
      外側の絵{' '}
      <select
        value={map.outside ?? ''}
        onChange={(e) => {
          const { outside: _outside, ...rest } = map;
          onChange(e.target.value === '' ? rest : { ...rest, outside: Number(e.target.value) });
        }}
      >
        <option value="">山 (既定)</option>
        {map.parts.map((part, i) => isInteriorOutsidePart(map, i) && <option key={i} value={i}>{i}: {part.name}</option>)}
      </select>
    </label>
  );
}
