/** 節目 (D-BOOKMARK-001) の画面を出すのは dev とローカルだけ。サーバーも dev 以外では 404 を返す。
 *  ビルドのときに決まる形で書く (本番のビルドに画面のコードを入れない)。 */
export const BOOKMARK_ENABLED = import.meta.env.DEV || import.meta.env.VITE_NSID_ENV === 'dev';
