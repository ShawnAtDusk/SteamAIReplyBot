import { BotConfig } from '../config/schema';
import { Logger } from '../utils/logger';
import { DeepSeekClient, DeepSeekReplyResponse } from './deepseek';

export type AiFallbackPolicy = 'fallback_only' | 'smart_tier' | 'primary_flagship';

export interface TieredReplyMeta {
  isFavorite?: boolean;
  interactionCount?: number;
  isQuestion?: boolean;
}

export interface TieredReplyResult {
  response: DeepSeekReplyResponse | null;
  modelUsed: string;
  tier: 'primary' | 'fallback' | 'none';
  fellBack: boolean;
}

/**
 * Dual-Model Tiered AI Router & Automatic Failover:
 * - Supports e.g. free SiliconFlow `Qwen/Qwen3-8B` as primary + flagship `deepseek-chat` as backup/upgrade.
 * - `fallback_only`: primary first; fallback ONLY when primary errors, rate-limits, or returns empty.
 * - `smart_tier`: upgrades favorites, 5+ interaction close friends, long comments (>30 chars),
 *   and questions to the flagship model, while keeping short casual replies on the free primary;
 *   automatically fails over in both directions.
 * - `primary_flagship`: flagship first, free primary as fallback if balance runs out or API hiccups.
 */
export class TieredAiRouter {
  private primary: DeepSeekClient;
  private fallback: DeepSeekClient | null = null;
  private policy: AiFallbackPolicy = 'smart_tier';
  private fallbackModelName: string = 'deepseek-chat';
  private primaryModelName: string = 'deepseek-chat';
  private logger: Logger;

  constructor(primary: DeepSeekClient, config: BotConfig, logger: Logger) {
    this.primary = primary;
    this.logger = logger;
    this.updateFromConfig(config);
  }

  public updateFromConfig(config: BotConfig): void {
    this.primaryModelName = String(config.DEEPSEEK_MODEL || 'deepseek-chat').trim();
    const policyRaw = String(config.AI_FALLBACK_POLICY || 'smart_tier').trim().toLowerCase();
    this.policy = ['fallback_only', 'smart_tier', 'primary_flagship'].includes(policyRaw)
      ? (policyRaw as AiFallbackPolicy)
      : 'smart_tier';

    const fbKey = String(config.FALLBACK_AI_API_KEY || '').trim();
    const fbBase = String(config.FALLBACK_AI_BASE_URL || 'https://api.deepseek.com/v1').trim();
    const fbModel = String(config.FALLBACK_AI_MODEL || 'deepseek-chat').trim();
    this.fallbackModelName = fbModel;

    if (fbKey) {
      if (this.fallback) {
        this.fallback.updateConfig({ apiKey: fbKey, model: fbModel, baseUrl: fbBase });
      } else {
        this.fallback = new DeepSeekClient(fbKey, fbModel, fbBase);
      }
    } else {
      this.fallback = null;
    }
  }

  public hasFallback(): boolean {
    return this.fallback !== null;
  }

  public getPolicy(): AiFallbackPolicy {
    return this.policy;
  }

  public getPrimaryClient(): DeepSeekClient {
    return this.primary;
  }

  public setPrimaryClient(client: DeepSeekClient): void {
    this.primary = client;
  }

  public getFallbackClient(): DeepSeekClient | null {
    return this.fallback;
  }

  public choosePreferredTier(commentText: string, meta: TieredReplyMeta = {}): 'primary' | 'fallback' {
    if (!this.fallback) return 'primary';
    if (this.policy === 'primary_flagship') return 'fallback';
    if (this.policy === 'fallback_only') return 'primary';

    // smart_tier upgrade criteria
    const len = Array.from(String(commentText || '').trim()).length;
    const isHighValue =
      Boolean(meta.isFavorite) ||
      Number(meta.interactionCount || 0) >= 5 ||
      len > 30 ||
      Boolean(meta.isQuestion) ||
      /[?？]/.test(commentText || '');

    return isHighValue ? 'fallback' : 'primary';
  }

  public async generateReply(
    commentText: string,
    commenterName?: string,
    extraSystemContext?: string,
    meta: TieredReplyMeta = {}
  ): Promise<TieredReplyResult> {
    const preferred = this.choosePreferredTier(commentText, meta);
    const firstTier: 'primary' | 'fallback' = preferred;
    const secondTier: 'primary' | 'fallback' | null = this.fallback
      ? firstTier === 'primary'
        ? 'fallback'
        : 'primary'
      : null;

    const clientFor = (t: 'primary' | 'fallback'): DeepSeekClient =>
      t === 'fallback' && this.fallback ? this.fallback : this.primary;
    const modelFor = (t: 'primary' | 'fallback'): string =>
      t === 'fallback' ? this.fallbackModelName : this.primaryModelName;

    const firstRes = await clientFor(firstTier).generateReply(commentText, commenterName, extraSystemContext);
    if (firstRes && (firstRes.reply || firstRes.category === 'spam')) {
      return {
        response: firstRes,
        modelUsed: modelFor(firstTier),
        tier: firstTier,
        fellBack: false
      };
    }

    if (secondTier) {
      this.logger.warn('AI_TIER_FAILOVER', {
        fromTier: firstTier,
        fromModel: modelFor(firstTier),
        toTier: secondTier,
        toModel: modelFor(secondTier),
        policy: this.policy
      });
      const secondRes = await clientFor(secondTier).generateReply(commentText, commenterName, extraSystemContext);
      if (secondRes && (secondRes.reply || secondRes.category === 'spam')) {
        return {
          response: secondRes,
          modelUsed: modelFor(secondTier),
          tier: secondTier,
          fellBack: true
        };
      }
    }

    return {
      response: firstRes || null,
      modelUsed: modelFor(firstTier),
      tier: 'none',
      fellBack: Boolean(secondTier)
    };
  }

  /**
   * High-precision chat completion (used for friend nickname inference, profile curation, etc.).
   * Uses flagship fallback client first when configured and policy is smart_tier / primary_flagship.
   */
  public async generateHighPrecisionChat(
    systemPrompt: string,
    userPrompt: string,
    options: { temperature?: number; jsonResponse?: boolean; timeoutMs?: number; maxTokens?: number } = {}
  ): Promise<string | null> {
    const preferFallback = Boolean(this.fallback && this.policy !== 'fallback_only');
    const first = preferFallback ? this.fallback! : this.primary;
    const second = preferFallback ? this.primary : this.fallback;

    const r1 = await first.generateChat(systemPrompt, userPrompt, options);
    if (r1) return r1;
    if (second) {
      return await second.generateChat(systemPrompt, userPrompt, options);
    }
    return null;
  }
}
