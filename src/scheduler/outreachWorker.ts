import { BotConfig, BotMode } from '../config/schema';
import { OutreachRepository } from '../db/repositories/outreach';
import { InteractionUsersRepository } from '../db/repositories/interactionUsers';
import { DelayQueue } from './delayQueue';
import { RateLimiter } from './rateLimiter';
import { CommentCircuitBreaker } from './commentCircuitBreaker';
import { TransportCircuitBreaker } from '../steam/transport/transportCircuitBreaker';
import { CommentSender } from '../steam/commentSender';
import { Logger } from '../utils/logger';
import { NotificationService } from '../utils/notifier';

export interface OutreachWorkerDeps {
  config: BotConfig;
  effectiveBotMode: BotMode;
  sessionState: string;
  steamRateLimitCooldownUntil: number;
  setSteamRateLimitCooldownUntil: (untilMs: number) => void;
  outreachRepo: OutreachRepository;
  interactionRepo: InteractionUsersRepository;
  delayQueue: DelayQueue;
  rateLimiter: RateLimiter;
  circuitBreaker: CommentCircuitBreaker;
  transportCircuitBreaker: TransportCircuitBreaker;
  commentSender: CommentSender;
  logger: Logger;
  notifier?: NotificationService;
  onSessionInvalid: () => void;
}

/**
 * Gently dispatches at most ONE due dormant-friend outreach task per poll cycle.
 * Strictly lower priority than real-time replies, shares RateLimiter & CircuitBreakers,
 * respects DRY_RUN / EMERGENCY_STOP, inherits restricted-profile artwork redirect,
 * and notifies when a campaign completes.
 */
export async function executeOutreachDispatch(
  deps: OutreachWorkerDeps
): Promise<{ dispatched: boolean; status?: string; taskId?: string }> {
  if (!deps.outreachRepo) return { dispatched: false };
  if (deps.effectiveBotMode === 'DISABLED' || deps.config.EMERGENCY_STOP) return { dispatched: false };
  if (deps.sessionState === 'waiting_for_login') return { dispatched: false };
  if (deps.circuitBreaker.isOpen() || deps.transportCircuitBreaker.isOpen()) return { dispatched: false };
  if (Date.now() < deps.steamRateLimitCooldownUntil) return { dispatched: false };

  // Always prioritize real-time comment replies over batch outreach
  if (deps.delayQueue.getReadyTasks().length > 0) {
    return { dispatched: false, status: 'DEFERRED_REALTIME_PRIORITY' };
  }

  const nowIso = new Date().toISOString();
  const task = deps.outreachRepo.getNextDueTask(nowIso);
  if (!task) return { dispatched: false };

  const finalizeCampaignCheck = (campaignId: string) => {
    const justCompleted = deps.outreachRepo.syncCampaignCompletion(campaignId);
    if (justCompleted && deps.notifier) {
      const camp = deps.outreachRepo.getCampaignById(campaignId);
      deps.notifier
        .notify('outreach_completed', {
          title: '老友召回批次已完成',
          message: `批次「${camp?.name || campaignId}」（共 ${camp?.total_count || 0} 位老友）已全部处理完毕，可前往面板查看发送与回访情况。`,
          details: { campaignId, name: camp?.name, totalCount: camp?.total_count }
        })
        .catch(() => {});
    }
  };

  // Safety check: cancel immediately if user was blacklisted after campaign creation
  if (deps.interactionRepo && deps.interactionRepo.isBlacklisted(task.steam_id)) {
    deps.outreachRepo.updateTaskStatus(task.task_id, 'cancelled', {
      errorMessage: 'USER_BLACKLISTED'
    });
    finalizeCampaignCheck(task.campaign_id);
    return { dispatched: false, status: 'CANCELLED_BLACKLISTED', taskId: task.task_id };
  }

  // Shared anti-ban hourly/daily budget check
  const rateCheck = deps.rateLimiter.canSendReply();
  if (!rateCheck.allowed) {
    deps.logger.info('OUTREACH_RATE_LIMIT_DEFER', {
      taskId: task.task_id,
      reason: rateCheck.reason
    });
    return { dispatched: false, status: 'RATE_LIMITED', taskId: task.task_id };
  }

  // DRY_RUN simulation
  if (deps.config.DRY_RUN) {
    const sentAt = new Date().toISOString();
    deps.logger.info('DRY_RUN_OUTREACH_SIMULATED', {
      taskId: task.task_id,
      campaignId: task.campaign_id,
      steamId: task.steam_id,
      profileUrl: task.profile_url,
      messageText: task.message_text
    });
    deps.outreachRepo.updateTaskStatus(task.task_id, 'sent', {
      sentAt,
      resolvedTargetUrl: task.profile_url,
      resolvedTargetType: 'profile'
    });
    deps.interactionRepo.markOutreachContacted(task.steam_id, sentAt);
    finalizeCampaignCheck(task.campaign_id);
    return { dispatched: true, status: 'DRY_RUN_SENT', taskId: task.task_id };
  }

  // Live send via CommentSender (automatically uses restricted-profile PublishedFile redirect when needed!)
  deps.outreachRepo.updateTaskStatus(task.task_id, 'sending');
  const sendResult = await deps.commentSender.sendReply(task.profile_url, task.message_text, task.steam_id);
  const doneAt = new Date().toISOString();

  if (sendResult.status === 'SUCCESS' || sendResult.status === 'ALREADY_SENT') {
    deps.transportCircuitBreaker.recordSuccess();
    deps.outreachRepo.updateTaskStatus(task.task_id, 'sent', {
      sentAt: doneAt,
      errorMessage: null,
      resolvedTargetUrl: sendResult.resolvedTargetUrl || task.profile_url,
      resolvedTargetType: sendResult.resolvedTargetType || 'profile',
      resolvedTargetTitle: sendResult.resolvedTargetTitle
    });
    deps.interactionRepo.markOutreachContacted(task.steam_id, doneAt);
    deps.logger.info('OUTREACH_TASK_SENT', {
      taskId: task.task_id,
      campaignId: task.campaign_id,
      steamId: task.steam_id,
      displayName: task.display_name,
      resolvedTargetType: sendResult.resolvedTargetType || 'profile',
      resolvedTargetUrl: sendResult.resolvedTargetUrl || task.profile_url
    });
  } else if (
    sendResult.status === 'MODERATION_PENDING' ||
    sendResult.confirmationStatus === 'SENT_MODERATION_PENDING'
  ) {
    deps.outreachRepo.updateTaskStatus(task.task_id, 'submitted_moderation_pending', {
      sentAt: doneAt,
      errorMessage: sendResult.message || 'Submitted and awaiting Steam content moderation',
      resolvedTargetUrl: sendResult.resolvedTargetUrl || task.profile_url,
      resolvedTargetType: sendResult.resolvedTargetType || 'profile',
      resolvedTargetTitle: sendResult.resolvedTargetTitle
    });
    deps.interactionRepo.markOutreachContacted(task.steam_id, doneAt);
  } else if (sendResult.status === 'SESSION_INVALID') {
    deps.outreachRepo.updateTaskStatus(task.task_id, 'scheduled', {
      errorMessage: sendResult.message || 'Paused: Steam login required'
    });
    deps.onSessionInvalid();
  } else if (sendResult.status === 'RATE_LIMITED' || sendResult.failureClass === 'RATE_LIMIT') {
    deps.setSteamRateLimitCooldownUntil(Date.now() + 5 * 60 * 1000);
    const deferredAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();
    deps.outreachRepo.updateTaskStatus(task.task_id, 'scheduled', {
      scheduledAt: deferredAt,
      errorMessage: sendResult.message || 'Deferred 5m due to Steam rate limit'
    });
  } else if (
    sendResult.status === 'UNCERTAIN' ||
    sendResult.confirmationStatus === 'SEND_RESULT_UNCERTAIN' ||
    sendResult.failureClass === 'TRANSPORT_POST_ATTEMPTED_UNKNOWN'
  ) {
    deps.outreachRepo.updateTaskStatus(task.task_id, 'uncertain_send_state', {
      errorMessage: sendResult.message || 'Uncertain send state; auto-resend blocked',
      resolvedTargetUrl: sendResult.resolvedTargetUrl,
      resolvedTargetType: sendResult.resolvedTargetType,
      resolvedTargetTitle: sendResult.resolvedTargetTitle
    });
  } else {
    deps.outreachRepo.updateTaskStatus(task.task_id, 'failed', {
      errorMessage: sendResult.message || sendResult.status
    });
  }

  finalizeCampaignCheck(task.campaign_id);
  return { dispatched: true, status: sendResult.status, taskId: task.task_id };
}
