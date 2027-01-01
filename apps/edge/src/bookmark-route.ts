/**
 * 節目の道 (D-BOOKMARK-001)。**dev だけ** (`ADMIN_NSID_ENV === 'dev'`)。本番では道ごと無いのと同じ 404。
 * - `POST /api/bookmark/list` / `status` / `apply {id}` / `restore`
 * 使えるのは管理者か、env `BOOKMARK_DIDS` (カンマ区切り) の人。対象はいつも本人 (body で他人を指せない)。
 */
import { BookmarkError, bookmarkWorldIssue, LXM, validateBookmarks, type BookmarkDef } from '@aozoraquest/core';
import { applyBookmark, bookmarkStatus, restoreBookmark } from './bookmark';
import { migrateInitState, readDiagnosis, ResolverError, type ResolverEnv } from './battle-resolver';
import { isEdgeAdmin, type OAuthEnv } from './oauth-config';
import { ServiceAuthError, verifyServiceAuth } from './service-auth';
import { ensureAuthoredWorld, readOnDemandRecord, type WorldAuthoringEnv } from './world-authoring';

const PATHS: Record<string, string> = {
  '/api/bookmark/list': LXM.bookmarkList,
  '/api/bookmark/status': LXM.bookmarkStatus,
  '/api/bookmark/apply': LXM.bookmarkApply,
  '/api/bookmark/restore': LXM.bookmarkRestore,
};

type BookmarkEnv = ResolverEnv & WorldAuthoringEnv & OAuthEnv & { WORKER_DID?: string; BOOKMARK_DIDS?: string };

const allowed = (env: BookmarkEnv, did: string): boolean =>
  isEdgeAdmin(env, did) || (env.BOOKMARK_DIDS ?? '').split(',').map((s) => s.trim()).filter(Boolean).includes(did);

async function readBookmarks(env: BookmarkEnv): Promise<BookmarkDef[]> {
  const value = (await readOnDemandRecord(env, 'bookmarks')) as { bookmarks?: unknown } | null;
  if (!value) return [];
  try { validateBookmarks(value.bookmarks); } catch (e) {
    if (e instanceof BookmarkError) throw new ResolverError(`節目のデータが壊れています: ${e.message}`, 409, 'bookmark_invalid');
    throw e;
  }
  return value.bookmarks;
}

/** /api/bookmark/* を受ける。この道でない・dev でないなら null (router の 404 になる)。 */
export async function handleBookmarkRoute(req: Request, url: URL, env: BookmarkEnv, now: number, ns: string, respond: (body: unknown, status?: number) => Response, onError: (e: unknown) => Response): Promise<Response | null> {
  const lxm = req.method === 'POST' && env.ADMIN_NSID_ENV === 'dev' ? PATHS[url.pathname] : undefined;
  if (!lxm) return null;
  const token = /^Bearer\s+(.+)$/i.exec(req.headers.get('authorization') ?? '')?.[1];
  if (!token) return respond({ error: 'missing_token' }, 401);
  let did: string;
  try {
    ({ iss: did } = await verifyServiceAuth(token, { audience: env.WORKER_DID ?? 'did:web:edge.aozoraquest.app', lxm }));
  } catch (e) {
    return respond({ error: 'unauthorized', reason: e instanceof ServiceAuthError ? e.message : 'verify_failed' }, 401);
  }
  if (!allowed(env, did)) return respond({ error: 'forbidden' }, 403);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  try {
    switch (url.pathname) {
      case '/api/bookmark/status': return respond(await bookmarkStatus(env, did));
      case '/api/bookmark/restore': return respond(await restoreBookmark(env, did, now));
      case '/api/bookmark/list':
        return respond({ bookmarks: (await readBookmarks(env)).map(({ id, name, description, level, gearGrade }) => ({ id, name, description, level, gearGrade })) });
      default: {
        const def = (await readBookmarks(env)).find((b) => b.id === body.id);
        if (!def) throw new ResolverError('その節目はありません', 404, 'bookmark_not_found');
        await ensureAuthoredWorld(env, now);
        const issue = bookmarkWorldIssue(def);
        if (issue) throw new ResolverError(`いまのワールドに合わない節目です: ${issue}`, 409, 'bookmark_invalid');
        const { archetype } = await readDiagnosis(did, ns);
        return respond(await applyBookmark(env, did, def, archetype, now, (d, iso) => migrateInitState(d, iso, ns)));
      }
    }
  } catch (e) {
    return onError(e);
  }
}
