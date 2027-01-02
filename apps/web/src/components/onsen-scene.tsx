import { useCallback, useEffect, useState } from 'react';
import type { DialogueChoice } from '@/lib/dialogue';
import { soundPlayer } from '@/lib/sound/sound-player';
import type { InnTalk } from '@/lib/use-inn-talk';
import { AllyFace } from './ally-face/ally-face';
import { DialogueWindow } from './dialogue-window';
import type { FieldMember } from './field-skill-modal';
import { pixelTile } from './world-tiles';

/** styles/onsen-scene.css の湯気の時間と一致させる。 */
const STEAM_MS = 1200;
/** 場面が出てから鹿威しが鳴るまで。湯気が晴れ、最初の文を読み終えて、ゆっくりしている頃。 */
const SHISHIODOSHI_MS = 3500;

interface OnsenSceneProps {
  talk: InnTalk;
  /** 主人公 (id = 'hero') と仲間。倒れた仲間は湯船に出さない。 */
  members: readonly FieldMember[];
  avatarUrl: string | null;
  onDone: (talk: InnTalk) => void;
}

/** 宿屋・ほこら・温泉の会話。温泉で休めたあとだけ、湯につかる場面になる。 */
export function InnScene({ busy, choices, ...scene }: OnsenSceneProps & { busy: boolean; choices: DialogueChoice[] | undefined }) {
  const { talk, onDone } = scene;
  if (talk.bathing) return <OnsenScene {...scene} />;
  return <DialogueWindow conversationStep={talk} anchor="map" lines={talk.lines} busy={busy} choices={choices} onDone={() => onDone(talk)} />;
}

/**
 * 温泉につかる場面 (D-ONSEN-001): 湯気が広がる → 湯船 → 読み終えたタップで上がる → 湯気が引いて地図。
 * 湯気が引き終わるまで onDone を呼ばないので、そのあいだは会話中と同じく歩けない。
 */
function OnsenScene({ talk, members, avatarUrl, onDone }: OnsenSceneProps) {
  const [leaving, setLeaving] = useState(false);
  const leave = useCallback(() => setLeaving(true), []);
  useEffect(() => {
    soundPlayer.quietBgm(true); // 鹿威しの余韻が聞こえるように
    return () => soundPlayer.quietBgm(false);
  }, []);
  useEffect(() => {
    if (leaving) return; // 先に上がったら鳴らさない
    const t = setTimeout(() => soundPlayer.playSe('shishiodoshi'), SHISHIODOSHI_MS);
    return () => clearTimeout(t);
  }, [leaving]);
  useEffect(() => {
    if (!leaving) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => onDone(talk), still ? 0 : STEAM_MS);
    return () => clearTimeout(t);
  }, [leaving, talk, onDone]);
  const bathers = members.filter((m) => m.id === 'hero' || m.c.hp > 0);
  return (
    <>
      {!leaving && <DialogueWindow anchor="map" lines={talk.lines} onDone={leave} />}
      <div data-onsen-scene={leaving ? 'leaving' : 'bathing'} aria-hidden className={`onsen-scene${leaving ? ' onsen-scene-leaving' : ''}`}>
        <div className="onsen-bath">
          <BathArt />
          <div className="onsen-bathers">
            {bathers.map((m) => (
              <div key={m.id} data-onsen-bather={m.id} className="onsen-bather">
                <div className="onsen-bather-above">
                  {m.id === 'hero' && avatarUrl
                    ? <img src={avatarUrl} alt="" className="onsen-photo" />
                    : <AllyFace name={m.faceName} archetype={m.c.job?.archetype ?? 'novice'} size={72} />}
                </div>
                <div className="onsen-waterline" />
              </div>
            ))}
          </div>
          <div className="onsen-steam"><i /><i /><i /><i /></div>
        </div>
        {/* 幕は出るときと上がるときで作り直す (key)。同じ要素だと湯気が再生されない。 */}
        <div key={String(leaving)} className="onsen-curtain" />
      </div>
    </>
  );
}

const ROCKS = [...Array.from({ length: 9 }, (_, x) => [x, 2]), ...[3, 4, 5, 6, 7, 8].flatMap((y) => [[0, y], [8, y]])];
const RIPPLES = [[52, 118, 30], [150, 108, 22], [214, 126, 26], [44, 176, 24], [118, 186, 34], [200, 178, 30]];

/** 湯船。岩は地図と同じ絵を使う。 */
function BathArt() {
  return (
    <svg viewBox="0 0 288 288" preserveAspectRatio="xMidYMin slice" className="onsen-art">
      <defs><g id="onsen-scene-rock">{pixelTile('onsen-rock')}</g></defs>
      <rect width={288} height={288} fill="#b9b2a4" />
      <rect width={288} height={60} fill="#4d463f" />
      <path d="M0 20H288M0 40H288M0 60H288" stroke="#3a342f" strokeWidth={2} />
      <rect x={28} y={88} width={232} height={200} fill="#4fb3a6" />
      <rect x={28} y={88} width={232} height={8} fill="#3b978d" />
      {RIPPLES.map(([x, y, w]) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={2} fill="#7fd0c2" />)}
      {ROCKS.map(([x, y]) => <use key={`${x}-${y}`} href="#onsen-scene-rock" x={x! * 32} y={y! * 32} />)}
    </svg>
  );
}
