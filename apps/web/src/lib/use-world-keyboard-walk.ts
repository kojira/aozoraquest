import { useEffect, useRef, type MutableRefObject } from 'react';
import { createWalkPacer, type WalkDir } from '@/lib/walk-pace';
import { clearStraySelection } from '@/lib/world-text-select';

const KEY_DIR: Record<string, WalkDir> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };

/**
 * 矢印キーで歩く (PC)。押したままの歩調はスティックと同じ lib/walk-pace (#1066)。
 * OS のキーリピートは歩数に数えない (押したキーを覚えて、同じキーの keydown は捨てる)。
 * 離したら、まだ押しているほかの矢印キー (最後に押したもの) へ切り替え、無ければ止まる。
 * 修飾キー付き (Cmd+← のブラウザ戻る等) は奪わない。
 */
export function useWorldKeyboardWalk({ move, wsRef, battleRef, wipeRef, mapAcquisitionRef, waitForFreshDirectionRef }: {
  move: (dir: WalkDir) => void;
  wsRef: MutableRefObject<unknown>;
  battleRef: MutableRefObject<unknown>;
  wipeRef: MutableRefObject<unknown>;
  mapAcquisitionRef: MutableRefObject<boolean>;
  waitForFreshDirectionRef: MutableRefObject<boolean>;
}): void {
  const moveRef = useRef(move);
  moveRef.current = move;
  useEffect(() => {
    /** いま押している矢印キー (押した順)。 */
    const held: string[] = [];
    const release = () => { held.length = 0; pacer.stop(); };
    const pacer = createWalkPacer((dir) => {
      // 地図の入手や会話の「やめる」のあとは、押しっぱなしのキーでは歩き出さない (新しい押下まで)。
      if (mapAcquisitionRef.current || waitForFreshDirectionRef.current) { release(); return; }
      moveRef.current(dir);
    });
    const follow = (fromRest = false) => {
      const last = held[held.length - 1];
      pacer.setDir(last ? KEY_DIR[last]! : null, fromRest);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const dir = KEY_DIR[e.key];
      if (!dir) return;
      // 文字を書いている欄 (羽ペンの投稿など) の矢印キーは、カーソルを動かすためのもの。歩かない。
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      // 演出 (wipe) 中もキーボード移動を止める (ポインタは overlay が吸うが
      // キーボードは素通りするため。レビュー指摘)
      if (!wsRef.current || battleRef.current || wipeRef.current) return;
      if (held.includes(e.key)) return; // キーリピート
      // 入手前から押しっぱなしのキーは、読了後も新しい押下まで再開しない。
      if (mapAcquisitionRef.current || (waitForFreshDirectionRef.current && e.repeat)) return;
      waitForFreshDirectionRef.current = false;
      clearStraySelection();
      held.push(e.key);
      // 止まっているところからの押下は、すぐ 1 歩 (素早く押し直しても 1 押し 1 歩)。
      follow(held.length === 1);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const i = held.indexOf(e.key);
      if (i < 0) return;
      held.splice(i, 1);
      follow();
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', release);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', release);
      release();
    };
  }, [wsRef, battleRef, wipeRef, mapAcquisitionRef, waitForFreshDirectionRef]);
}
