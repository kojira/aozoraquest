/**
 * 節目に移る・戻すことを、同じブラウザのほかのタブに知らせる (D-BOOKMARK-001)。
 * 開いたままのワールドは、古い場所のまま動き、古い地図のメモを保存してしまう。
 */
import { useEffect } from 'react';

const CHANNEL = 'aq-bookmark';

export function announceBookmarkChange(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage('changed');
  channel.close();
}

/** ワールドの画面で使う。知らせが来たらホームを読みこみ直す (ページごと替えるので、待っていた保存は走らない)。 */
export function useLeaveWorldOnBookmark(): void {
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = () => window.location.replace('/');
    return () => channel.close();
  }, []);
}
