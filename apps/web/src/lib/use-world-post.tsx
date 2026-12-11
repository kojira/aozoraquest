/**
 * ワールドの ことだまの羽ペン (D-WORLD-POST-001)。world.tsx はこの hook を呼んで、
 * どうぐ の行・窓・届いたときの 1 行を描くだけ。
 *
 * - 「かく」で開くとき、いまの けしき (マップの SVG) をすぐ写す (写している間も書ける)。
 * - 「とどける」で lib/self-post が投稿 → すぐ申告。返ってきたパワーで HUD の P を合わせる。
 * - 届いたら会話データ `power.posted` の行をマップの上に出す (データが無ければ P だけが増える)。
 * - 前に とどけてから 15 秒は使えない (画面のきまり。D)。早すぎたら物語のことばで 1 行。
 */
import { useCallback, useRef, useState, type RefObject } from 'react';
import type { Agent } from '@atproto/api';
import { interiorById, terrainAt, townAt, withCharacterNames, type Terrain } from '@aozoraquest/core';
import { DialogueWindow } from '@/components/dialogue-window';
import { WorldPostSheet, WORLD_POST_TAG, type WorldPostDraft } from '@/components/world-post-sheet';
import { sceneDialogue } from './scene-dialogue';
import { sendSelfPost } from './self-post';
import { captureWorldShot } from './world-screenshot';
import type { Vitals } from './world-view';

export const WORLD_POST_COOLDOWN_MS = 15_000;
/** 早すぎたときの 1 行 (シートは開かない)。 */
export const WORLD_POST_TOO_SOON = '（羽ペンのインクが、まだかわいていない。すこし待ってから書こう）';

const TERRAIN_WORDS: Partial<Record<Terrain, string>> = {
  plains: '草原', grove: '林', forest: '森', bridge: '橋', snowfield: '雪原', desert: '砂漠',
};

/** いまいる所の名前 (説明文と最初の 1 行に使う)。内部マップ → その名前、街 → 街の名前、フィールド → 地形。 */
export function worldPlaceName(ws: Pick<Vitals, 'x' | 'y' | 'mapId'> | null): string {
  if (!ws) return 'そら';
  const inside = ws.mapId ? interiorById(ws.mapId) : undefined;
  if (inside) return withCharacterNames(inside.name);
  const town = townAt(ws.x, ws.y);
  if (town) return withCharacterNames(town.name);
  return TERRAIN_WORDS[ws.mapId ? 'plains' : terrainAt(ws.x, ws.y)] ?? 'そら';
}

export function useWorldPost({ agent, did, mapSvgRef, ws, setServerPower }: {
  agent: Agent | null | undefined;
  did: string | null | undefined;
  mapSvgRef: RefObject<SVGSVGElement | null>;
  ws: Pick<Vitals, 'x' | 'y' | 'mapId'> | null;
  setServerPower: (power: number) => void;
}) {
  const placeName = worldPlaceName(ws);
  const [open, setOpen] = useState(false);
  const [shot, setShot] = useState<Blob | null | undefined>(undefined);
  const [lines, setLines] = useState<{ text: string }[] | null>(null);
  const lastSentRef = useRef(0);
  const shotTokenRef = useRef(0);

  /** どうぐ の「かく」。早すぎたら 1 行を返す (どうぐの窓に出す)。 */
  const openPen = useCallback((): string | void => {
    if (Date.now() - lastSentRef.current < WORLD_POST_COOLDOWN_MS) return WORLD_POST_TOO_SOON;
    setShot(undefined);
    setOpen(true);
    const token = ++shotTokenRef.current;
    const svg = mapSvgRef.current;
    if (!svg) { setShot(null); return; }
    captureWorldShot(svg).then(
      (b) => { if (shotTokenRef.current === token) setShot(b); },
      (e) => { console.warn('world shot failed', e); if (shotTokenRef.current === token) setShot(null); },
    );
  }, [mapSvgRef]);

  const close = useCallback(() => { shotTokenRef.current++; setOpen(false); setShot(undefined); }, []);

  const send = useCallback(async (draft: WorldPostDraft) => {
    if (!agent) throw new Error('サインインしていない');
    const r = await sendSelfPost(agent, did, { text: draft.text, ...(draft.shot ? { images: [draft.shot] } : {}) });
    lastSentRef.current = Date.now();
    close();
    const claimed = await r.claimed;
    if (claimed) setServerPower(claimed.power);
    if (claimed && claimed.granted > 0) {
      const l = sceneDialogue('power.posted');
      if (l.length) setLines(l);
    }
  }, [agent, did, close, setServerPower]);

  const sheet = open ? (
    <WorldPostSheet
      initialText={`${placeName}にて。\n${WORLD_POST_TAG}`}
      defaultAlt={`あおぞらワールドの ${placeName} にて`}
      shot={shot}
      onSend={send}
      onClose={close}
    />
  ) : null;
  const postedLine = lines ? <DialogueWindow anchor="map" lines={lines} onDone={() => setLines(null)} /> : null;

  return { penOpen: open, openPen, sheet, postedLine, postedLineOpen: lines !== null };
}
