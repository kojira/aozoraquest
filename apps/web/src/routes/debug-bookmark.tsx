import { BookmarkAdmin } from '@/components/admin/bookmark-admin';
import { useSession } from '@/lib/session';

/** 節目の画面 (D-BOOKMARK-001)。管理画面に入れないテスト用アカウントのための、dev だけの道。 */
export function DebugBookmark() {
  const { agent, did } = useSession();
  return agent && did ? <BookmarkAdmin agent={agent} did={did} /> : <p>ログインしてください。</p>;
}
