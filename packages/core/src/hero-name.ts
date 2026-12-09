/**
 * 主人公の名前 (戦闘の文・味方の段・HUD)。Bluesky のハンドル全体 (「alice.bsky.social」) は長く、
 * 390px で戦闘の文が折り返していた (D-EARLY-003 I-04)。表示名があればそれ、無ければハンドルの最初の部分。
 * DID (ハンドルが引けなかったとき) は出さず「あなた」。
 */
export function heroDisplayName(handle: string, displayName?: string | null): string {
  const shown = displayName?.trim();
  if (shown) return shown;
  if (!handle || handle.startsWith('did:')) return 'あなた';
  return handle.split('.')[0] || handle;
}
