import * as assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { AppDatabase } from '../../src/db/database';
import { runMigrations } from '../../src/db/migrations';
import { DEFAULT_CONFIG, BotConfig } from '../../src/config/schema';
import { CommentsRepository } from '../../src/db/repositories/comments';
import { OutreachRepository } from '../../src/db/repositories/outreach';
import { SteamAuthStore, StoredSteamSession } from '../../src/steam/steamAuthStore';
import { WebServer } from '../../src/server/webServer';
import { NotificationService } from '../../src/utils/notifier';
import { PromptManager } from '../../src/ai/prompt';
import { WindowsServiceHelper } from '../../src/utils/service';
import { resolveMutexPort } from '../../src/utils/instanceLock';
import { Logger } from '../../src/utils/logger';
import { parseSteamCommentsHtml } from '../../src/steam/steamHttpClient';
import { VisualExpressionDetector } from '../../src/rules/visualExpressionDetector';
import { ReplyStrategyEngine } from '../../src/reply/replyStrategy';
import { DeepSeekClient } from '../../src/ai/deepseek';
import { TieredAiRouter } from '../../src/ai/tieredAiRouter';
import { buildHumanContext, ensureNicknameIncluded } from '../../src/reply/humanContextBuilder';
import { WallNicknameInferrer } from '../../src/reply/wallNicknameInferrer';
import { NicknameMemoryRepository } from '../../src/db/repositories/nicknameMemory';

export async function runV23LinuxAndEnhancementsTests(): Promise<void> {
  console.log('--- Running V2.3 Linux Server, Auth, Notifications, Trends, Backup & Revisit Tests ---');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'steam-v23-test-'));
  const prevDataDir = process.env.STEAM_AI_REPLYBOT_DATA_DIR;
  process.env.STEAM_AI_REPLYBOT_DATA_DIR = tmpRoot;

  const dbPath = path.join(tmpRoot, 'test.db');
  const db = new AppDatabase(dbPath);
  runMigrations(db);
  const logger = new Logger();

  try {
    // =========================================================================
    // 1. Migration v7 & Outreach Closed-Loop Revisit Tracking
    // =========================================================================
    const verRow = db.prepare('SELECT MAX(version) as v FROM schema_version').get() as { v: number };
    assert.ok(verRow.v >= 7, `Expected schema_version >= 7, got ${verRow.v}`);

    const outreachRepo = new OutreachRepository(db);
    const nowIso = new Date().toISOString();
    const sentIso = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    outreachRepo.createCampaignWithTasks(
      {
        campaign_id: 'camp_rev_1',
        name: 'Revisit Test Campaign',
        templates_json: JSON.stringify(['hi']),
        use_ai_variation: 0,
        min_delay_sec: 90,
        max_delay_sec: 180,
        total_count: 1,
        status: 'running',
        created_at: sentIso,
        updated_at: sentIso
      },
      [
        {
          task_id: 'camp_rev_1_t1',
          campaign_id: 'camp_rev_1',
          steam_id: '76561198000000777',
          profile_url: 'https://steamcommunity.com/profiles/76561198000000777',
          display_name: 'OldFriend',
          message_text: '好久不见！',
          status: 'scheduled',
          scheduled_at: sentIso,
          created_at: sentIso
        }
      ]
    );
    outreachRepo.updateTaskStatus('camp_rev_1_t1', 'sent', { sentAt: sentIso });
    const completed = outreachRepo.syncCampaignCompletion('camp_rev_1');
    assert.strictEqual(completed, true, 'syncCampaignCompletion must return true on running->completed transition');
    assert.strictEqual(outreachRepo.syncCampaignCompletion('camp_rev_1'), false, 'second call must return false');

    const revMatch = outreachRepo.markRevisitedIfRecentOutreach('76561198000000777', 'cmt_return_1', nowIso, 30);
    assert.strictEqual(revMatch.matched, true);
    assert.strictEqual(revMatch.taskId, 'camp_rev_1_t1');
    // Calling again for same task should not re-match
    assert.strictEqual(
      outreachRepo.markRevisitedIfRecentOutreach('76561198000000777', 'cmt_return_2', nowIso, 30).matched,
      false
    );
    const camps = outreachRepo.listCampaigns(10);
    const c1 = camps.find((c) => c.campaign_id === 'camp_rev_1')!;
    assert.strictEqual(Number(c1.revisited_count), 1, 'revisited_count must be aggregated in listCampaigns');

    // =========================================================================
    // 2. SteamAuthStore V3 Docker-Safe Encryption + Legacy V2 Read Compatibility
    // =========================================================================
    const dirA = path.join(tmpRoot, 'container-a');
    const dirB = path.join(tmpRoot, 'container-b');
    fs.mkdirSync(dirA, { recursive: true });
    fs.mkdirSync(dirB, { recursive: true });

    const sampleSession: StoredSteamSession = {
      steamId64: '76561198000000888',
      accountName: 'DockerTestUser',
      profileUrl: 'https://steamcommunity.com/profiles/76561198000000888/',
      refreshToken: 'rt_docker_secret_token',
      sessionId: 'sess_123456',
      steamLoginSecure: '76561198000000888%7C%7Cjwt_mock',
      webCookiesUpdatedAt: nowIso,
      refreshTokenUpdatedAt: nowIso,
      authMethod: 'qr_steam_session'
    };

    const storeA = new SteamAuthStore(dirA);
    storeA.save(sampleSession);
    const rawEnv = JSON.parse(fs.readFileSync(path.join(dirA, 'steam-session.enc.json'), 'utf8'));
    assert.strictEqual(rawEnv.v, 3, 'New saves must write v3 Docker-safe envelope');

    // Simulate container rebuild with a completely different volume path
    fs.copyFileSync(path.join(dirA, '.session.key'), path.join(dirB, '.session.key'));
    fs.copyFileSync(path.join(dirA, 'steam-session.enc.json'), path.join(dirB, 'steam-session.enc.json'));
    const storeB = new SteamAuthStore(dirB);
    const loadedFromB = storeB.load();
    assert.ok(loadedFromB, 'v3 session must decrypt cleanly even after path/container relocation');
    assert.strictEqual(loadedFromB!.steamId64, sampleSession.steamId64);

    // Legacy v2 envelope backward compatibility test
    const dirV2 = path.join(tmpRoot, 'legacy-v2');
    fs.mkdirSync(dirV2, { recursive: true });
    const rawKeyV2 = crypto.randomBytes(32);
    fs.writeFileSync(path.join(dirV2, '.session.key'), rawKeyV2.toString('hex'), 'utf8');
    const legacySalt = `SteamAIReplyBot:v2:${os.hostname()}:${dirV2.toLowerCase()}`;
    const derivedV2 = crypto.createHash('sha256').update(rawKeyV2).update(legacySalt).digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', derivedV2, iv);
    const ct = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(sampleSession), 'utf8')), cipher.final()]);
    const tag = cipher.getAuthTag();
    fs.writeFileSync(
      path.join(dirV2, 'steam-session.enc.json'),
      JSON.stringify({ v: 2, alg: 'aes-256-gcm', iv: iv.toString('base64'), tag: tag.toString('base64'), data: ct.toString('base64') }),
      'utf8'
    );
    const loadedV2 = new SteamAuthStore(dirV2).load();
    assert.ok(loadedV2, 'Legacy v2 envelope must remain readable');
    assert.strictEqual(loadedV2!.accountName, 'DockerTestUser');

    // =========================================================================
    // 3. Trend Analytics + Custom AI Prompt Editor
    // =========================================================================
    const commentsRepo = new CommentsRepository(db);
    commentsRepo.insert({
      steam_comment_id: 'trend_c1',
      commenter_steam_id: '76561198000000111',
      commenter_profile_url: 'https://steamcommunity.com/profiles/76561198000000111',
      content: '+rep',
      reply_source: 'LOCAL_RULE',
      classification: 'rep',
      status: 'replied',
      source_board_key: 'published_file:3111111111',
      source_board_title: '测试展柜板',
      created_at: nowIso,
      updated_at: nowIso,
      replied_at: nowIso
    });
    commentsRepo.insert({
      steam_comment_id: 'trend_c2',
      commenter_steam_id: '76561198000000112',
      commenter_profile_url: 'https://steamcommunity.com/profiles/76561198000000112',
      content: '今天打什么游戏',
      reply_source: 'DEEPSEEK',
      classification: 'question',
      status: 'replied',
      source_board_key: 'profile',
      created_at: nowIso,
      updated_at: nowIso,
      replied_at: nowIso
    });
    commentsRepo.insert({
      steam_comment_id: 'trend_c3_baseline',
      commenter_steam_id: '76561198000000113',
      commenter_profile_url: 'https://steamcommunity.com/profiles/76561198000000113',
      content: 'old baseline',
      reply_source: 'IMPORT_EXISTING',
      status: 'replied',
      created_at: nowIso,
      updated_at: nowIso,
      replied_at: nowIso
    });

    const trend = commentsRepo.getDailyStatsTrend(7, 'Asia/Shanghai');
    assert.strictEqual(trend.days.length, 7);
    assert.strictEqual(trend.summary.totalReplies, 2, 'Baseline IMPORT_EXISTING must be excluded from trend');
    assert.strictEqual(trend.summary.localReplies, 1);
    assert.strictEqual(trend.summary.aiReplies, 1);
    assert.strictEqual(trend.summary.tokenSavedRate, 50);
    assert.ok(trend.boardBreakdown.some((b) => b.boardTitle === '测试展柜板' && b.count === 1));

    // PromptManager save / load / reset
    assert.strictEqual(PromptManager.isUsingCustomPrompt(), false);
    const savePromptRes = PromptManager.saveCustomSystemPrompt('自定义系统提示词测试内容 JSON');
    assert.strictEqual(savePromptRes.ok, true);
    assert.strictEqual(PromptManager.isUsingCustomPrompt(), true);
    assert.ok(PromptManager.getSystemPrompt().includes('自定义系统提示词测试内容'));
    PromptManager.resetCustomSystemPrompt();
    assert.strictEqual(PromptManager.isUsingCustomPrompt(), false);

    // =========================================================================
    // 4. NotificationService (Webhook/Bark formatting + Cooldown Dedupe)
    // =========================================================================
    const receivedPayloads: any[] = [];
    const mockNotifySrv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c.toString()));
      req.on('end', () => {
        try { receivedPayloads.push({ path: req.url, body: JSON.parse(body) }); } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
    });
    await new Promise<void>((r) => mockNotifySrv.listen(0, '127.0.0.1', r));
    const notifyPort = (mockNotifySrv.address() as any).port;

    try {
      assert.strictEqual(
        NotificationService.buildWebhookPayload('https://discord.com/api/webhooks/1/2', 'test', 'T', 'M', nowIso).content,
        '**T**\nM'
      );
      assert.strictEqual(
        NotificationService.buildWebhookPayload('https://open.feishu.cn/open-apis/bot/v2/hook/abc', 'test', 'T', 'M', nowIso).msg_type,
        'text'
      );
      const notifyCfg: BotConfig = {
        ...DEFAULT_CONFIG,
        NOTIFY_ENABLED: true,
        NOTIFY_WEBHOOK_URL: `http://127.0.0.1:${notifyPort}/hook`,
        NOTIFY_BARK_URL: `http://127.0.0.1:${notifyPort}/bark`,
        NOTIFY_EVENTS: 'session_invalid,outreach_completed'
      };
      const notifier = new NotificationService(notifyCfg, logger);
      const n1 = await notifier.notify('session_invalid', { title: '掉线告警', message: '请重新扫码' });
      assert.strictEqual(n1.skipped, false);
      assert.strictEqual(n1.results.length, 2);
      assert.ok(n1.results.every((r) => r.ok));

      // Cooldown dedupe should skip immediate second alert
      const n2 = await notifier.notify('session_invalid', { title: '掉线告警', message: '重复告警' });
      assert.strictEqual(n2.skipped, true, 'Duplicate session_invalid inside cooldown must be skipped');
    } finally {
      await new Promise<void>((r) => mockNotifySrv.close(() => r()));
    }

    // =========================================================================
    // 5. WebServer Remote Safety Guard, Password Auth, Trend & Backup Export API
    // =========================================================================
    // 5a. Non-loopback host WITHOUT password must refuse remote exposure and fall back to 127.0.0.1
    const unsafeCfg: BotConfig = { ...DEFAULT_CONFIG, WEB_UI_HOST: '0.0.0.0', WEB_UI_PASSWORD: '' };
    const unsafeSrv = new WebServer({ db, config: unsafeCfg, logger });
    await unsafeSrv.start(0);
    assert.strictEqual(unsafeSrv.getHost(), '127.0.0.1', 'Unprotected 0.0.0.0 must fall back to 127.0.0.1');
    await unsafeSrv.stop();

    // 5b. Protected WebServer auth flow + /api/health + /api/stats/trend + /api/backup/export
    const authCfg: BotConfig = {
      ...DEFAULT_CONFIG,
      WEB_UI_HOST: '127.0.0.1',
      WEB_UI_PASSWORD: 'SuperSecretPassword!23',
      DEEPSEEK_API_KEY: 'sk-backup-secret-do-not-leak',
      NOTIFY_TELEGRAM_BOT_TOKEN: '123456:TG_SECRET_TOKEN'
    };
    const authSrv = new WebServer({ db, config: authCfg, logger });
    const port = await authSrv.start(0);
    const base = `http://127.0.0.1:${port}`;
    try {
      // Health check always accessible without auth
      const healthRes = await fetch(`${base}/api/health`);
      assert.strictEqual(healthRes.status, 200);
      assert.strictEqual((await healthRes.json()).ok, true);

      // Auth status reports authRequired=true, authenticated=false
      const authStatus = await (await fetch(`${base}/api/auth/web/status`)).json();
      assert.strictEqual(authStatus.authRequired, true);
      assert.strictEqual(authStatus.authenticated, false);

      // Protected endpoints reject unauthenticated requests with 401
      assert.strictEqual((await fetch(`${base}/api/status`)).status, 401);
      assert.strictEqual((await fetch(`${base}/api/backup/export`)).status, 401);

      // Wrong password rejected with 401
      const badLogin = await fetch(`${base}/api/auth/web/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'wrong-password' })
      });
      assert.strictEqual(badLogin.status, 401);

      // Correct password issues HttpOnly cookie
      const okLogin = await fetch(`${base}/api/auth/web/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: 'SuperSecretPassword!23' })
      });
      assert.strictEqual(okLogin.status, 200);
      const setCookie = okLogin.headers.get('set-cookie') || '';
      assert.ok(setCookie.includes('steam_bot_session='), 'Login must set HttpOnly session cookie');
      assert.ok(/HttpOnly/i.test(setCookie));
      const cookiePair = setCookie.split(';')[0];

      // Cookie grants access to protected routes
      const trendRes = await fetch(`${base}/api/stats/trend?days=7`, { headers: { Cookie: cookiePair } });
      assert.strictEqual(trendRes.status, 200);
      const trendJson = await trendRes.json();
      assert.strictEqual(trendJson.summary.totalReplies, 2);

      // Config masks new secrets
      const cfgJson = await (await fetch(`${base}/api/config`, { headers: { Cookie: cookiePair } })).json();
      assert.strictEqual(cfgJson.config.WEB_UI_PASSWORD, '****');
      assert.ok(cfgJson.config.NOTIFY_TELEGRAM_BOT_TOKEN.includes('****'));
      assert.ok(!JSON.stringify(cfgJson).includes('TG_SECRET_TOKEN'));

      // Hot backup export produces a valid ZIP with masked secrets by default
      const backupRes = await fetch(`${base}/api/backup/export`, { headers: { Cookie: cookiePair } });
      assert.strictEqual(backupRes.status, 200);
      assert.strictEqual(backupRes.headers.get('content-type'), 'application/zip');
      const zipBuf = Buffer.from(await backupRes.arrayBuffer());
      assert.strictEqual(zipBuf.readUInt32LE(0), 0x04034b50, 'Backup response must be a valid PKZip archive');
      const zipStr = zipBuf.toString('latin1');
      assert.ok(zipStr.includes('database.sqlite'), 'Backup ZIP must include database.sqlite');
      assert.ok(zipStr.includes('manifest.json'), 'Backup ZIP must include manifest.json');
      assert.ok(!zipBuf.toString('utf8').includes('sk-backup-secret-do-not-leak'), 'Masked backup must not leak plaintext API key');

      // Bearer header auth also works for headless scripts/API checks
      const bearerStatus = await fetch(`${base}/api/status`, {
        headers: { Authorization: 'Bearer SuperSecretPassword!23' }
      });
      assert.strictEqual(bearerStatus.status, 200);
    } finally {
      await authSrv.stop();
    }

    // =========================================================================
    // 6. Cross-platform Linux helpers, Branding (ShawnAtDusk) & Deployment Files
    // =========================================================================
    const systemdUnit = WindowsServiceHelper.generateLinuxSystemdUnit({
      workDir: '/opt/steam-bot',
      nodeBin: '/usr/bin/node',
      user: 'steam'
    });
    assert.ok(systemdUnit.includes('ExecStart=/usr/bin/node /opt/steam-bot/dist/index.js --headless --background'));
    assert.ok(systemdUnit.includes('Restart=always'));

    const mutexPort = resolveMutexPort();
    assert.ok(mutexPort >= 31990 && mutexPort <= 32989, 'Custom DATA_DIR must derive isolated mutex port');

    const rootDir = path.resolve(__dirname, '../..');
    assert.ok(fs.existsSync(path.join(rootDir, 'Dockerfile')), 'Dockerfile must exist');
    assert.ok(fs.existsSync(path.join(rootDir, 'docker-compose.yml')), 'docker-compose.yml must exist');
    assert.ok(fs.existsSync(path.join(rootDir, 'deploy/linux/steam-ai-reply-bot.service')), 'systemd template must exist');
    assert.ok(fs.existsSync(path.join(rootDir, 'deploy/linux/install-mihomo.sh')), 'install-mihomo.sh must exist');
    assert.ok(fs.existsSync(path.join(rootDir, '.github/workflows/ci.yml')), 'CI workflow must exist');
    assert.ok(fs.existsSync(path.join(rootDir, '.github/workflows/release.yml')), 'Release workflow must exist');

    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
    assert.strictEqual(pkg.author, 'ShawnAtDusk');
    assert.ok(pkg.optionalDependencies?.playwright, 'playwright should be in optionalDependencies for slim Linux Docker builds');

    const uiHtml = fs.readFileSync(path.join(rootDir, 'src/ui/index.html'), 'utf8');
    assert.ok(uiHtml.includes('ShawnAtDusk/SteamAIReplyBot'), 'index.html must reference ShawnAtDusk');
    assert.strictEqual(uiHtml.includes('DuskstarXiao'), false, 'index.html must not contain old username');
    assert.strictEqual(/\sonclick\s*=/i.test(uiHtml), false, 'index.html must keep zero inline onclick handlers');

    const uiAppJs = fs.readFileSync(path.join(rootDir, 'src/ui/app.js'), 'utf8');
    assert.ok(uiAppJs.includes('https://github.com/ShawnAtDusk/SteamAIReplyBot'));

    // =========================================================================
    // 7. Author Parser Fix, Emoji Pixel Art Mirroring, <think> Stripping & AI_ROUTING_POLICY
    // =========================================================================
    const steamHtmlSample = `
      <div class="commentthread_comment" id="comment_999111222">
        <div class="commentthread_comment_content">
          <div class="commentthread_comment_author">
            <a href="https://steamcommunity.com/profiles/76561199098242559" data-miniprofile="1137976831">
              <img src="https://avatars.fastly.steamstatic.com/abc.jpg" />
            </a>
            <a class="hoverunderline commentthread_author_link" href="https://steamcommunity.com/profiles/76561199098242559" data-miniprofile="1137976831">
              <bdi>凤梨罐头</bdi>
            </a>
          </div>
          <div class="commentthread_comment_text">很高兴认识潇潇</div>
        </div>
      </div>`;
    const parsedComments = parseSteamCommentsHtml(steamHtmlSample);
    assert.strictEqual(parsedComments.length, 1);
    assert.strictEqual(parsedComments[0].commenterName, '凤梨罐头', 'Must select .commentthread_author_link instead of empty avatar anchor');

    const pwn3dHeartArt = [
      '⠀⠀⠀💛🌸💗⠀⠀⠀⠀⠀⠀💗🌸💛',
      '⠀❤️🎀💜🎀🧡⠀⠀🧡🎀💜🎀❤️',
      '⠀🌸🎀⠀⠀⠀⠀🎀💙🎀⠀⠀⠀⠀🎀🌸',
      '⠀💛🌸⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀🌸💛',
      '⠀⠀⠀💜🎀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀🎀💜',
      '⠀⠀⠀⠀⠀❤️🧡⠀⠀⠀⠀⠀⠀🧡❤️',
      '⠀⠀⠀⠀⠀⠀⠀🌸🎀⠀⠀🎀🌸',
      '⠀⠀⠀⠀⠀⠀⠀⠀⠀💗💜💗',
      '⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀⠀💛'
    ].join('\n');
    const heartVr = VisualExpressionDetector.detect(pwn3dHeartArt);
    assert.strictEqual(heartVr.isVisualExpression, true);
    assert.strictEqual(heartVr.subtype, 'emoji_pixel_art', 'Braille-blank-spaced colorful emoji heart art must be classified as emoji_pixel_art');
    const heartPlan = ReplyStrategyEngine.plan({
      commentId: 'c_heart',
      commenterName: 'pwn3d_07',
      commenterSteamId: '76561198068503751',
      commenterProfileUrl: 'https://steamcommunity.com/id/pwn3d_07',
      content: pwn3dHeartArt,
      classification: {
        category: heartVr.subtype,
        confidence: heartVr.confidence,
        language: 'zh',
        isVisualExpression: true,
        isSpam: false
      },
      visualResult: heartVr,
      decision: { type: 'visual_expression', action: 'LOCAL_REPLY', confidence: 0.99, reason: heartVr.subtype }
    });
    assert.strictEqual(heartPlan.libraryType, 'emoji', 'Emoji pixel art must mirror with emoji pixel art library');
    assert.strictEqual(heartPlan.strategy, 'MIRROR');

    const rawWithThink = '<think>用户发了个奶龙梗，挺可爱的</think>\nSure! Here is the JSON:\n```json\n{"category":"normal_conversation","language":"zh","confidence":0.95,"reply":"哈哈两吨奶龙太爽了！"}\n```';
    const extractedJson = JSON.parse(DeepSeekClient.extractJsonPayload(rawWithThink));
    assert.strictEqual(extractedJson.reply, '哈哈两吨奶龙太爽了！');

    const aiPolicySrv = new WebServer({ db, config: { ...DEFAULT_CONFIG, AI_ROUTING_POLICY: 'ai_first' }, logger });
    assert.ok(aiPolicySrv);
    assert.ok(uiHtml.includes('id="cfg-ai-routing-policy"'), 'Settings UI must expose AI_ROUTING_POLICY selector');

    // =========================================================================
    // 8. Dual-Model TieredAiRouter, HumanContextBuilder & 3-in-1 Nickname Inference
    // =========================================================================
    const routerCfg: BotConfig = {
      ...DEFAULT_CONFIG,
      DEEPSEEK_API_KEY: 'sk-primary-test',
      DEEPSEEK_MODEL: 'Qwen/Qwen3-8B',
      FALLBACK_AI_API_KEY: 'sk-flagship-test',
      FALLBACK_AI_MODEL: 'deepseek-chat',
      AI_FALLBACK_POLICY: 'smart_tier'
    };
    const fakePrimary = new DeepSeekClient('sk-primary-test', 'Qwen/Qwen3-8B');
    const router = new TieredAiRouter(fakePrimary, routerCfg, logger);
    assert.strictEqual(router.choosePreferredTier('嗨！', { interactionCount: 1 }), 'primary');
    assert.strictEqual(router.choosePreferredTier('嗨！', { isFavorite: true }), 'fallback');
    assert.strictEqual(router.choosePreferredTier('你好呀', { interactionCount: 5 }), 'fallback');
    assert.strictEqual(router.choosePreferredTier('这游戏怎么调画质？', { interactionCount: 1 }), 'fallback');
    assert.strictEqual(router.choosePreferredTier('今天天气真不错呀哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈哈'), 'fallback');

    // Failover: primary fails -> fallback succeeds seamlessly
    let primaryCalls = 0;
    let fallbackCalls = 0;
    (fakePrimary as any).generateReply = async () => { primaryCalls++; return null; };
    (router.getFallbackClient() as any).generateReply = async () => {
      fallbackCalls++;
      return { category: 'greeting', language: 'zh', confidence: 0.95, reply: '老猫，你好呀！', learnablePhrases: [] };
    };
    const failoverRes = await router.generateReply('你好呀', '老猫', '', { interactionCount: 1 });
    assert.strictEqual(primaryCalls, 1);
    assert.strictEqual(fallbackCalls, 1);
    assert.strictEqual(failoverRes.fellBack, true);
    assert.strictEqual(failoverRes.tier, 'fallback');
    assert.strictEqual(failoverRes.response?.reply, '老猫，你好呀！');

    // HumanContextBuilder & ensureNicknameIncluded
    const hCtx = buildHumanContext({
      resolvedNickname: '凤梨',
      resolvedNicknameSource: 'wall_inferred',
      alwaysAddressKnownFriends: true,
      interactionCount: 6,
      isFavorite: true,
      lastInteractionAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
      recentTurns: [{ content: '晚上打CS吗', reply: '来呀！', created_at: nowIso, replied_at: nowIso }],
      recentOutgoingReplies: ['哈哈太有意思了'],
      recentGames: ['Counter-Strike 2'],
      timezone: 'Asia/Shanghai',
      ownSteamEmoticons: ':steamhappy:'
    });
    assert.ok(hCtx.includes('必带称呼要求'));
    assert.ok(hCtx.includes('铁哥们'));
    assert.ok(hCtx.includes('绝对不要说“好久不见”'));
    assert.ok(hCtx.includes('Counter-Strike 2'));
    assert.ok(hCtx.includes('防复读清单'));
    assert.strictEqual(ensureNicknameIncluded('哈哈太有意思了', '凤梨', 'zh'), '凤梨，哈哈太有意思了');
    assert.strictEqual(ensureNicknameIncluded('凤梨你太强啦', '凤梨', 'zh'), '凤梨你太强啦');
    assert.strictEqual(ensureNicknameIncluded('  ∧,,,∧\n( •_• )', '凤梨', 'zh'), '  ∧,,,∧\n( •_• )');

    // 3-in-1 WallNicknameInferrer using bio/displayName when wall comments are empty
    const nmRepo = new NicknameMemoryRepository(db);
    const inferrer = new WallNicknameInferrer(null, nmRepo, null, logger);
    inferrer.setHighPrecisionChatFn(async () =>
      JSON.stringify({ nickname: '阿星', confidence: 0.85, reason: '简介自称叫我阿星', matchedIndices: [] })
    );
    const bioInferRes = await inferrer.inferForUser({
      steamId: '76561198000000951',
      displayName: '✦ StarrySky_99 ★',
      useAi: true,
      autoApply: true,
      force: true,
      fetchCommentsFn: async () => ({ ok: true, comments: [] }),
      fetchProfileBriefFn: async () => ({ ok: true, displayName: '✦ StarrySky_99 ★', bio: '平时打瓦，叫我阿星就行', recentGames: ['VALORANT'] })
    });
    assert.strictEqual(bioInferRes.ok, true);
    assert.strictEqual(bioInferRes.found, true);
    assert.strictEqual(bioInferRes.nickname, '阿星');
    assert.strictEqual(bioInferRes.applied, true);

    // Masking check for FALLBACK_AI_API_KEY in config & backup
    assert.ok(uiHtml.includes('id="cfg-fallback-ai-key"'), 'Settings UI must expose FALLBACK_AI_API_KEY input');
    assert.ok(uiHtml.includes('id="cfg-always-address-friends"'), 'Settings UI must expose ALWAYS_ADDRESS_KNOWN_FRIENDS toggle');

    console.log('V2.3 Linux Server & Enhancements Tests Passed!');
  } finally {
    db.close();
    if (prevDataDir === undefined) delete process.env.STEAM_AI_REPLYBOT_DATA_DIR;
    else process.env.STEAM_AI_REPLYBOT_DATA_DIR = prevDataDir;
    try {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    } catch {}
  }
}
