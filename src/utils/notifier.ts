import * as http from 'http';
import * as https from 'https';
import { BotConfig } from '../config/schema';
import { Logger } from './logger';

export type NotifyEventType =
  | 'session_invalid'
  | 'circuit_open'
  | 'outreach_completed'
  | 'daily_summary'
  | 'test';

export interface NotifyChannelResult {
  channel: 'webhook' | 'telegram' | 'bark';
  ok: boolean;
  statusCode?: number;
  error?: string;
}

export interface NotifySendOptions {
  title: string;
  message: string;
  details?: Record<string, any>;
  bypassEnabled?: boolean;
  overrideConfig?: Partial<
    Pick<
      BotConfig,
      'NOTIFY_WEBHOOK_URL' | 'NOTIFY_TELEGRAM_BOT_TOKEN' | 'NOTIFY_TELEGRAM_CHAT_ID' | 'NOTIFY_BARK_URL'
    >
  >;
}

const DEFAULT_COOLDOWN_MS: Record<NotifyEventType, number> = {
  session_invalid: 15 * 60 * 1000,
  circuit_open: 15 * 60 * 1000,
  outreach_completed: 0,
  daily_summary: 12 * 60 * 60 * 1000,
  test: 0
};

/**
 * Zero-dependency remote notification dispatcher for headless Linux/Docker deployments.
 * Supports Webhook (Discord, Feishu/Lark, DingTalk, Slack, generic JSON), Telegram Bot, and iOS Bark.
 */
export class NotificationService {
  private lastSentAt: Map<NotifyEventType, number> = new Map();

  constructor(private config: BotConfig, private logger: Logger) {}

  public updateConfig(nextConfig: BotConfig): void {
    this.config = nextConfig;
  }

  public getEnabledEvents(): Set<string> {
    const raw = String(this.config.NOTIFY_EVENTS || 'session_invalid,circuit_open,outreach_completed,daily_summary');
    return new Set(
      raw
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    );
  }

  public shouldNotify(event: NotifyEventType, bypassEnabled: boolean = false): boolean {
    if (event === 'test' || bypassEnabled) return true;
    if (!this.config.NOTIFY_ENABLED) return false;
    const allowed = this.getEnabledEvents();
    if (allowed.size > 0 && !allowed.has(event)) return false;

    const cooldown = DEFAULT_COOLDOWN_MS[event] ?? 0;
    if (cooldown > 0) {
      const prev = this.lastSentAt.get(event) || 0;
      if (Date.now() - prev < cooldown) return false;
    }
    return true;
  }

  public static buildWebhookPayload(
    webhookUrl: string,
    event: NotifyEventType,
    title: string,
    message: string,
    timestamp: string,
    details?: Record<string, any>
  ): Record<string, any> {
    const low = webhookUrl.toLowerCase();
    const combined = `${title}\n${message}`;
    if (low.includes('discord.com/api/webhooks') || low.includes('discordapp.com/api/webhooks')) {
      return { content: `**${title}**\n${message}` };
    }
    if (low.includes('feishu.cn') || low.includes('larksuite.com')) {
      return { msg_type: 'text', content: { text: combined } };
    }
    if (low.includes('oapi.dingtalk.com')) {
      return { msgtype: 'text', text: { content: combined } };
    }
    if (low.includes('hooks.slack.com')) {
      return { text: `*${title}*\n${message}` };
    }
    return {
      event,
      title,
      message,
      timestamp,
      details: details || {}
    };
  }

  private postJson(urlStr: string, payload: Record<string, any>, timeoutMs: number = 8000): Promise<{ ok: boolean; statusCode: number; error?: string }> {
    return new Promise((resolve) => {
      let parsed: URL;
      try {
        parsed = new URL(urlStr);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          resolve({ ok: false, statusCode: 0, error: 'Unsupported URL protocol' });
          return;
        }
      } catch {
        resolve({ ok: false, statusCode: 0, error: 'Invalid URL' });
        return;
      }

      const body = JSON.stringify(payload);
      const client = parsed.protocol === 'https:' ? https : http;
      const req = client.request(
        {
          protocol: parsed.protocol,
          hostname: parsed.hostname,
          port: parsed.port || undefined,
          path: parsed.pathname + parsed.search,
          method: 'POST',
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(body)
          },
          timeout: timeoutMs
        },
        (res) => {
          res.resume();
          const code = res.statusCode || 0;
          if (code >= 200 && code < 300) {
            resolve({ ok: true, statusCode: code });
          } else {
            resolve({ ok: false, statusCode: code, error: `HTTP_${code}` });
          }
        }
      );

      req.on('error', (err) => {
        resolve({ ok: false, statusCode: 0, error: err.message });
      });
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, statusCode: 0, error: 'TIMEOUT' });
      });

      req.write(body);
      req.end();
    });
  }

  public async notify(
    event: NotifyEventType,
    opts: NotifySendOptions
  ): Promise<{ skipped: boolean; results: NotifyChannelResult[] }> {
    if (!this.shouldNotify(event, Boolean(opts.bypassEnabled))) {
      return { skipped: true, results: [] };
    }

    const effWebhook = (opts.overrideConfig?.NOTIFY_WEBHOOK_URL ?? this.config.NOTIFY_WEBHOOK_URL ?? '').trim();
    const effTgToken = (opts.overrideConfig?.NOTIFY_TELEGRAM_BOT_TOKEN ?? this.config.NOTIFY_TELEGRAM_BOT_TOKEN ?? '').trim();
    const effTgChat = (opts.overrideConfig?.NOTIFY_TELEGRAM_CHAT_ID ?? this.config.NOTIFY_TELEGRAM_CHAT_ID ?? '').trim();
    const effBark = (opts.overrideConfig?.NOTIFY_BARK_URL ?? this.config.NOTIFY_BARK_URL ?? '').trim();

    const timestamp = new Date().toISOString();
    const tasks: Array<Promise<NotifyChannelResult>> = [];

    if (effWebhook) {
      const payload = NotificationService.buildWebhookPayload(
        effWebhook,
        event,
        opts.title,
        opts.message,
        timestamp,
        opts.details
      );
      tasks.push(
        this.postJson(effWebhook, payload).then((r) => ({
          channel: 'webhook',
          ok: r.ok,
          statusCode: r.statusCode,
          error: r.error
        }))
      );
    }

    if (effTgToken && effTgChat) {
      const tgUrl = `https://api.telegram.org/bot${effTgToken}/sendMessage`;
      tasks.push(
        this.postJson(tgUrl, {
          chat_id: effTgChat,
          text: `${opts.title}\n${opts.message}`,
          disable_web_page_preview: true
        }).then((r) => ({
          channel: 'telegram',
          ok: r.ok,
          statusCode: r.statusCode,
          error: r.error
        }))
      );
    }

    if (effBark) {
      const cleanBark = effBark.replace(/\/+$/, '');
      tasks.push(
        this.postJson(cleanBark, {
          title: opts.title,
          body: opts.message,
          group: 'SteamAIReplyBot'
        }).then((r) => ({
          channel: 'bark',
          ok: r.ok,
          statusCode: r.statusCode,
          error: r.error
        }))
      );
    }

    if (tasks.length === 0) {
      return { skipped: true, results: [] };
    }

    const results = await Promise.all(tasks);
    const anyOk = results.some((r) => r.ok);
    if (anyOk && event !== 'test') {
      this.lastSentAt.set(event, Date.now());
    }

    if (anyOk) {
      this.logger.info('NOTIFICATION_SENT', {
        event,
        title: opts.title,
        channels: results.filter((r) => r.ok).map((r) => r.channel)
      });
    } else {
      this.logger.warn('NOTIFICATION_FAILED', {
        event,
        title: opts.title,
        errors: results.map((r) => `${r.channel}:${r.error || r.statusCode}`)
      });
    }

    return { skipped: false, results };
  }

  public async sendTest(
    overrideConfig?: NotifySendOptions['overrideConfig']
  ): Promise<{ skipped: boolean; results: NotifyChannelResult[] }> {
    return this.notify('test', {
      title: 'SteamAIReplyBot 测试通知',
      message: '如果您收到这条消息，说明远程告警推送通道已配置成功！',
      bypassEnabled: true,
      overrideConfig
    });
  }
}
