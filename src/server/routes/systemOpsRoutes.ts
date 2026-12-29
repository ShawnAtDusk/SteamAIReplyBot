import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AppDatabase } from '../../db/database';
import { BotConfig } from '../../config/schema';
import { CommentsRepository } from '../../db/repositories/comments';
import { TaskScheduler } from '../../scheduler/taskScheduler';
import { PromptManager } from '../../ai/prompt';
import { DeepSeekClient } from '../../ai/deepseek';
import { NotificationService } from '../../utils/notifier';
import { WindowsServiceHelper } from '../../utils/service';
import { createZipArchive, ZipEntry } from '../../utils/zip';
import {
  getAppRoot,
  getConfigPath,
  getDatabasePath,
  getPhrasesPath,
  getRuntimeControlPath
} from '../../utils/paths';
import { RouteResponse } from './managementRoutes';

export interface SystemOpsContext {
  db: AppDatabase;
  config: BotConfig;
  logger: any;
  scheduler?: TaskScheduler;
  commentsRepo: CommentsRepository;
  sanitizeConfigForClient: (cfg: BotConfig) => Record<string, any>;
}

function getAppVersion(): string {
  try {
    const pkgPath = path.join(getAppRoot(), 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg?.version) return String(pkg.version);
    }
  } catch {}
  return '2.2.0';
}

function isMaskedValue(val: any): boolean {
  if (typeof val !== 'string') return false;
  return val.includes('****') || val.includes('***');
}

/**
 * Handles V2.3 System Operations & Analytics routes:
 *  - GET  /api/stats/trend
 *  - GET/POST /api/ai/prompt
 *  - POST /api/ai/test
 *  - POST /api/notifications/test
 *  - GET  /api/backup/export
 *  - GET/POST /api/autostart/*
 */
export async function handleSystemOpsRoutes(
  ctx: SystemOpsContext,
  reqUrl: URL,
  method: string,
  body?: any
): Promise<RouteResponse | null> {
  const pathname = reqUrl.pathname;

  // 1. Trend Analytics: GET /api/stats/trend?days=14
  if (pathname === '/api/stats/trend' && method === 'GET') {
    const rawDays = parseInt(reqUrl.searchParams.get('days') || '14', 10);
    const days = Number.isFinite(rawDays) ? Math.max(7, Math.min(30, rawDays)) : 14;
    const trend = ctx.commentsRepo.getDailyStatsTrend(days, ctx.config.TIMEZONE);
    return {
      status: 200,
      data: {
        success: true,
        daysRange: days,
        timezone: ctx.config.TIMEZONE || 'Asia/Shanghai',
        ...trend
      }
    };
  }

  // 2. Custom AI System Prompt Editor: GET/POST /api/ai/prompt
  if (pathname === '/api/ai/prompt' && method === 'GET') {
    return {
      status: 200,
      data: {
        success: true,
        content: PromptManager.getSystemPrompt(),
        defaultContent: PromptManager.getDefaultSystemPrompt(),
        isCustom: PromptManager.isUsingCustomPrompt()
      }
    };
  }

  if (pathname === '/api/ai/prompt' && method === 'POST') {
    if (body?.reset) {
      PromptManager.resetCustomSystemPrompt();
      ctx.logger.info('AI_PROMPT_RESET_VIA_API');
      return {
        status: 200,
        data: {
          success: true,
          isCustom: false,
          content: PromptManager.getDefaultSystemPrompt(),
          message: '已恢复默认系统提示词'
        }
      };
    }

    const res = PromptManager.saveCustomSystemPrompt(body?.content || '');
    if (!res.ok) {
      return { status: 400, data: { success: false, error: res.error } };
    }
    ctx.logger.info('AI_PROMPT_UPDATED_VIA_API', { length: String(body?.content || '').length });
    return {
      status: 200,
      data: {
        success: true,
        isCustom: true,
        content: PromptManager.getSystemPrompt(),
        message: '自定义系统提示词已保存并实时生效'
      }
    };
  }

  // 3. AI Provider Connectivity & Sample Reply Test: POST /api/ai/test
  if (pathname === '/api/ai/test' && method === 'POST') {
    const rawKey = typeof body?.DEEPSEEK_API_KEY === 'string' ? body.DEEPSEEK_API_KEY.trim() : '';
    const apiKey = rawKey && !isMaskedValue(rawKey) ? rawKey : (ctx.config.DEEPSEEK_API_KEY || '');
    const model =
      (typeof body?.DEEPSEEK_MODEL === 'string' && body.DEEPSEEK_MODEL.trim()) ||
      ctx.config.DEEPSEEK_MODEL ||
      'deepseek-chat';
    const baseUrl =
      (typeof body?.DEEPSEEK_BASE_URL === 'string' && body.DEEPSEEK_BASE_URL.trim()) ||
      ctx.config.DEEPSEEK_BASE_URL ||
      'https://api.deepseek.com/v1';
    const sampleComment =
      (typeof body?.sampleComment === 'string' && body.sampleComment.trim()) ||
      '+rep 好久不见，最近在玩什么游戏呀？';

    const isLocalOllama = /127\.0\.0\.1|localhost|ollama/i.test(baseUrl);
    if (!apiKey && !isLocalOllama) {
      return { status: 400, data: { success: false, error: '请先填写 API Key（本地 Ollama 可留空）' } };
    }

    if (!/^https?:\/\//i.test(baseUrl)) {
      return { status: 400, data: { success: false, error: 'API Base URL 必须以 http:// 或 https:// 开头' } };
    }

    const tempClient = new DeepSeekClient(apiKey || 'ollama', model, baseUrl);
    const t0 = Date.now();
    try {
      const resp = await tempClient.generateReply(sampleComment, '测试好友');
      const latencyMs = Date.now() - t0;
      if (!resp || !resp.reply) {
        return {
          status: 502,
          data: {
            success: false,
            latencyMs,
            error: 'AI 接口未返回有效回复，请检查 Base URL、模型名称、API Key 与网络连通性'
          }
        };
      }
      return {
        status: 200,
        data: {
          success: true,
          latencyMs,
          model,
          baseUrl,
          reply: resp.reply,
          category: resp.category,
          language: resp.language
        }
      };
    } catch (err: any) {
      return {
        status: 502,
        data: {
          success: false,
          latencyMs: Date.now() - t0,
          error: err?.message || String(err)
        }
      };
    }
  }

  // 4. Remote Notification Test: POST /api/notifications/test
  if (pathname === '/api/notifications/test' && method === 'POST') {
    const notifier = ctx.scheduler?.notifier || new NotificationService(ctx.config, ctx.logger);
    const overrideConfig: Record<string, string> = {};
    if (typeof body?.NOTIFY_WEBHOOK_URL === 'string' && !isMaskedValue(body.NOTIFY_WEBHOOK_URL)) {
      overrideConfig.NOTIFY_WEBHOOK_URL = body.NOTIFY_WEBHOOK_URL.trim();
    }
    if (typeof body?.NOTIFY_TELEGRAM_BOT_TOKEN === 'string' && !isMaskedValue(body.NOTIFY_TELEGRAM_BOT_TOKEN)) {
      overrideConfig.NOTIFY_TELEGRAM_BOT_TOKEN = body.NOTIFY_TELEGRAM_BOT_TOKEN.trim();
    }
    if (typeof body?.NOTIFY_TELEGRAM_CHAT_ID === 'string') {
      overrideConfig.NOTIFY_TELEGRAM_CHAT_ID = body.NOTIFY_TELEGRAM_CHAT_ID.trim();
    }
    if (typeof body?.NOTIFY_BARK_URL === 'string' && !isMaskedValue(body.NOTIFY_BARK_URL)) {
      overrideConfig.NOTIFY_BARK_URL = body.NOTIFY_BARK_URL.trim();
    }

    const res = await notifier.sendTest(overrideConfig);
    if (res.skipped || res.results.length === 0) {
      return {
        status: 400,
        data: {
          success: false,
          error: '请至少填写一个通知通道（Webhook URL、Telegram Bot Token + Chat ID 或 Bark URL）'
        }
      };
    }
    const anyOk = res.results.some((r) => r.ok);
    return {
      status: anyOk ? 200 : 502,
      data: {
        success: anyOk,
        results: res.results,
        message: anyOk
          ? `测试通知发送成功（${res.results.filter((r) => r.ok).map((r) => r.channel).join(', ')}）`
          : `所有通道发送失败：${res.results.map((r) => `${r.channel}: ${r.error || r.statusCode}`).join('; ')}`
      }
    };
  }

  // 5. Hot Data Backup Export: GET /api/backup/export?includeSecrets=0
  if (pathname === '/api/backup/export' && method === 'GET') {
    const includeSecrets = reqUrl.searchParams.get('includeSecrets') === '1';
    const entries: ZipEntry[] = [];
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'steam-bot-backup-'));
    const snapshotDbPath = path.join(tmpDir, 'database.sqlite');

    try {
      // Hot consistent SQLite snapshot using VACUUM INTO (fallback to checkpoint + file copy)
      let dbExported = false;
      try {
        const escapedSqlPath = snapshotDbPath.replace(/'/g, "''");
        ctx.db.exec(`VACUUM INTO '${escapedSqlPath}';`);
        if (fs.existsSync(snapshotDbPath)) {
          entries.push({ path: 'database.sqlite', content: fs.readFileSync(snapshotDbPath) });
          dbExported = true;
        }
      } catch {
        // Fallback: checkpoint WAL and copy live DB file if VACUUM INTO unsupported or blocked
        try {
          if (typeof (ctx.db as any).checkpointWal === 'function') {
            (ctx.db as any).checkpointWal();
          }
          const liveDbPath = getDatabasePath();
          if (liveDbPath !== ':memory:' && fs.existsSync(liveDbPath)) {
            entries.push({ path: 'database.sqlite', content: fs.readFileSync(liveDbPath) });
            dbExported = true;
          }
        } catch {}
      }

      // Config (masked unless includeSecrets=1)
      const cfgContent = includeSecrets ? ctx.config : ctx.sanitizeConfigForClient(ctx.config);
      entries.push({
        path: 'config.json',
        content: JSON.stringify(cfgContent, null, 2)
      });

      // Optional phrases, runtime-control, custom prompt
      const phrasesPath = getPhrasesPath();
      if (fs.existsSync(phrasesPath)) {
        entries.push({ path: 'phrases.json', content: fs.readFileSync(phrasesPath) });
      }
      const rcPath = getRuntimeControlPath();
      if (fs.existsSync(rcPath)) {
        entries.push({ path: 'runtime-control.json', content: fs.readFileSync(rcPath) });
      }
      const customPromptPath = PromptManager.getCustomPromptPath();
      if (fs.existsSync(customPromptPath)) {
        entries.push({ path: 'reply-system.txt', content: fs.readFileSync(customPromptPath) });
      }

      entries.push({
        path: 'manifest.json',
        content: JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            version: getAppVersion(),
            platform: process.platform,
            arch: process.arch,
            nodeVersion: process.version,
            includeSecrets,
            dbExported,
            configPath: path.basename(getConfigPath()),
            files: entries.map((e) => e.path)
          },
          null,
          2
        )
      });

      const zipBuf = createZipArchive(entries);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      const filename = `steam-bot-backup-${stamp}.zip`;
      ctx.logger.info('BACKUP_EXPORTED', { filename, includeSecrets, sizeBytes: zipBuf.length });

      return {
        status: 200,
        data: null,
        rawBody: zipBuf,
        headers: {
          'Content-Type': 'application/zip',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(zipBuf.length)
        }
      };
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      } catch {}
    }
  }

  // 6. Autostart Endpoints (cross-platform aware: Windows Task Scheduler / Linux systemd guide)
  if (pathname === '/api/autostart/status' && method === 'GET') {
    const status = WindowsServiceHelper.getAutostartStatus();
    return {
      status: 200,
      data: {
        success: true,
        platform: process.platform,
        ...status
      }
    };
  }

  if (pathname === '/api/autostart/enable' && method === 'POST') {
    const trigger = body?.trigger === 'ONLOGON' ? 'ONLOGON' : 'ONSTART';
    const result = WindowsServiceHelper.enableAutostart({ trigger });
    return {
      status: result.success ? 200 : (result.unsupportedPlatform ? 400 : 500),
      data: { platform: process.platform, ...result }
    };
  }

  if (pathname === '/api/autostart/disable' && method === 'POST') {
    const result = WindowsServiceHelper.disableAutostart();
    return {
      status: result.success ? 200 : (result.unsupportedPlatform ? 400 : 500),
      data: { platform: process.platform, ...result }
    };
  }

  return null;
}
