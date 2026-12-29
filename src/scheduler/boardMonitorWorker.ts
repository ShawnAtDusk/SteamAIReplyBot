import { AppDatabase } from '../db/database';
import { BotConfig } from '../config/schema';
import { CommentsRepository } from '../db/repositories/comments';
import { MonitoredBoardsRepository } from '../db/repositories/monitoredBoards';
import { LocalClassifier } from '../rules/classifier';
import { DiscoveredComment } from '../steam/commentMonitor';
import { CommentSender } from '../steam/commentSender';
import { SteamAuthStore } from '../steam/steamAuthStore';
import { SteamHttpClient } from '../steam/steamHttpClient';
import { SteamSessionManager } from '../steam/session';
import { Logger } from '../utils/logger';
import { CommentDiagnosticInfo } from '../utils/commentDiagnostics';

export interface BoardMonitorWorkerDeps {
  db: AppDatabase;
  config: BotConfig;
  logger: Logger;
  monitoredBoardsRepo: MonitoredBoardsRepository;
  commentsRepo: CommentsRepository;
  httpClient: SteamHttpClient;
  authStore?: SteamAuthStore;
  sessionManager?: SteamSessionManager;
  commentSender?: CommentSender;
  processComment: (
    c: DiscoveredComment,
    index?: number,
    options?: { persistAndDispatch?: boolean }
  ) => Promise<CommentDiagnosticInfo>;
}

/**
 * Scans enabled custom Steam PublishedFile (Artwork / Screenshot) comment boards.
 * Performs atomic baseline import on first scan so existing historical comments never receive mass replies.
 */
export async function executeMonitoredBoardsScan(
  deps: BoardMonitorWorkerDeps,
  onlyBoardKey?: string
): Promise<{
  scannedBoards: number;
  newComments: number;
  baselineImported: number;
  errors: number;
}> {
  const result = { scannedBoards: 0, newComments: 0, baselineImported: 0, errors: 0 };
  if (!deps.monitoredBoardsRepo || !deps.httpClient) return result;

  const boards = onlyBoardKey
    ? [deps.monitoredBoardsRepo.findByKey(onlyBoardKey)].filter((b): b is NonNullable<typeof b> => Boolean(b))
    : deps.monitoredBoardsRepo.listEnabled();

  if (boards.length === 0) return result;

  const botSteamId =
    deps.authStore?.load()?.steamId64 ||
    deps.sessionManager?.getCachedSessionInfo()?.steamId64 ||
    (deps.config.STEAM_PROFILE_URL?.match(/\/profiles\/(\d{17})/)?.[1] ?? '');

  const allPendingModeration =
    typeof deps.commentsRepo.getPendingModerationIncomingComments === 'function'
      ? deps.commentsRepo.getPendingModerationIncomingComments(24, 50)
      : [];

  for (const board of boards) {
    result.scannedBoards++;
    const idPrefix = `pf_${board.published_file_id}_`;
    const pendingRawIds = allPendingModeration
      .filter((r) => r.steam_comment_id.startsWith(idPrefix))
      .map((r) => r.steam_comment_id.slice(idPrefix.length));

    try {
      const fetched = await deps.httpClient.fetchPublishedFileCommentsCatchup(
        board.owner_steam_id,
        board.published_file_id,
        board.baseline_completed ? (board.last_seen_comment_id || null) : null,
        200,
        pendingRawIds
      );

      const boardTitle = board.title || `作品 #${board.published_file_id}`;

      // Atomic baseline protection on first scan of this board
      if (!board.baseline_completed) {
        const now = new Date().toISOString();
        const topRawId = fetched.comments[0]?.commentId || null;
        deps.db.transaction(() => {
          for (const c of fetched.comments) {
            if (!c.commentId) continue;
            deps.commentsRepo.insert({
              steam_comment_id: `${idPrefix}${c.commentId}`,
              commenter_steam_id: c.commenterSteamId || '',
              commenter_name: c.commenterName || 'Steam User',
              commenter_profile_url: c.commenterProfileUrl || '',
              content: c.content || '',
              language: LocalClassifier.detectLanguage(c.content || ''),
              classification: 'baseline_import',
              classification_confidence: 1.0,
              reply_source: 'IMPORT_EXISTING',
              reply: '[Monitored Board Baseline Imported - Duplicate Reply Protection]',
              status: 'replied',
              source_board_key: board.board_key,
              source_board_title: boardTitle,
              created_at: now,
              updated_at: now,
              replied_at: now
            });
          }
          deps.monitoredBoardsRepo.markBaselineCompleted(board.board_key, topRawId, fetched.totalCount);
        })();
        result.baselineImported += fetched.comments.length;
        deps.logger.info('MONITORED_BOARD_BASELINE_IMPORTED', {
          boardKey: board.board_key,
          publishedFileId: board.published_file_id,
          title: boardTitle,
          importedCount: fetched.comments.length,
          totalCount: fetched.totalCount
        });
        continue;
      }

      let boardErrors = 0;
      let idx = 0;
      for (const rawComment of fetched.comments) {
        idx++;
        if (!rawComment.commentId) continue;
        // Ignore bot's own replies/comments posted on its own artwork board
        if (botSteamId && rawComment.commenterSteamId === botSteamId) {
          continue;
        }

        const namespacedComment: DiscoveredComment = {
          ...rawComment,
          commentId: `${idPrefix}${rawComment.commentId}`,
          sourceBoardKey: board.board_key,
          sourceBoardTitle: boardTitle
        };

        try {
          if (
            !namespacedComment.commenterSteamId &&
            namespacedComment.commenterProfileUrl &&
            typeof deps.commentSender?.resolveSteamIdFromProfile === 'function'
          ) {
            const resolvedId = await deps.commentSender
              .resolveSteamIdFromProfile(namespacedComment.commenterProfileUrl)
              .catch(() => null);
            if (resolvedId) {
              namespacedComment.commenterSteamId = resolvedId;
            }
          }
          if (botSteamId && namespacedComment.commenterSteamId === botSteamId) {
            continue;
          }

          const diag = await deps.processComment(namespacedComment, idx, { persistAndDispatch: true });
          if (diag.action === 'REPLY_LOCAL' || diag.action === 'REPLY_AI') {
            result.newComments++;
          }
        } catch (itemErr: any) {
          boardErrors++;
          result.errors++;
          deps.logger.error('MONITORED_BOARD_COMMENT_ERROR', {
            boardKey: board.board_key,
            commentId: namespacedComment.commentId,
            error: itemErr?.message || String(itemErr)
          });
        }
      }

      const topRawId = fetched.comments[0]?.commentId;
      const isOnlyRecheckedPending = Boolean(
        topRawId &&
        board.last_seen_comment_id &&
        pendingRawIds.includes(topRawId) &&
        topRawId !== board.last_seen_comment_id
      );
      const nextCursor = fetched.complete && boardErrors === 0 && !isOnlyRecheckedPending ? topRawId : undefined;

      deps.monitoredBoardsRepo.recordPollResult(board.board_key, {
        lastSeenCommentId: nextCursor,
        totalCommentsCount: fetched.totalCount,
        lastError: boardErrors > 0 ? `${boardErrors} comment(s) failed during processing` : null
      });

      deps.logger.info('MONITORED_BOARD_SCANNED', {
        boardKey: board.board_key,
        title: boardTitle,
        fetchedCount: fetched.comments.length,
        totalCount: fetched.totalCount,
        newRepliesQueued: result.newComments
      });
    } catch (err: any) {
      result.errors++;
      const errMsg = err?.message || String(err);
      deps.monitoredBoardsRepo.recordPollResult(board.board_key, { lastError: errMsg });
      deps.logger.warn('MONITORED_BOARD_SCAN_ERROR', {
        boardKey: board.board_key,
        publishedFileId: board.published_file_id,
        error: errMsg
      });
    }
  }

  return result;
}
