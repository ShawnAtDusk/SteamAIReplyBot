export interface ConversationTurn {
  content: string;
  reply: string;
  created_at: string;
  replied_at?: string | null;
}

export interface HumanContextParams {
  commenterName?: string;
  resolvedNickname?: string | null;
  resolvedNicknameSource?: 'manual' | 'wall_inferred' | 'local_rule' | 'none';
  alwaysAddressKnownFriends?: boolean;
  interactionCount?: number;
  isFavorite?: boolean;
  lastInteractionAt?: string | null;
  recentTurns?: ConversationTurn[];
  recentOutgoingReplies?: string[];
  recentGames?: string[];
  inGameNow?: string;
  timezone?: string;
  ownSteamEmoticons?: string;
  formalPersonaContext?: string[];
  relevantKnowledge?: string[];
  now?: Date;
}

const MICRO_STYLES = [
  '【本次微风格】松弛短句风：像顺手敲出来的一句话，清爽不啰嗦。',
  '【本次微风格】幽默接梗风：抓住对方关键词轻松打趣半句，别用力过猛。',
  '【本次微风格】暖心熟人风：温和自然、有人情味，但绝对不要客服腔。',
  '【本次微风格】酷哥随性风：言简意赅、带点 Steam 老玩家的洒脱感。'
];

function getTimeOfDayVibe(timezone: string, now: Date): string {
  try {
    const hourStr = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'Asia/Shanghai',
      hour: '2-digit',
      hour12: false
    }).format(now);
    const hour = parseInt(hourStr, 10) % 24;
    if (hour >= 5 && hour < 9) return `清晨（约 ${hour} 点，可自然轻带早安感，不必硬说）`;
    if (hour >= 9 && hour < 12) return `上午（约 ${hour} 点）`;
    if (hour >= 12 && hour < 14) return `中午（约 ${hour} 点）`;
    if (hour >= 14 && hour < 18) return `下午（约 ${hour} 点）`;
    if (hour >= 18 && hour < 22) return `晚上（约 ${hour} 点，黄金开黑时段）`;
    if (hour >= 22 || hour < 1) return `夜里（约 ${hour} 点，可偶尔轻提还没睡）`;
    return `凌晨（约 ${hour} 点，像夜猫子好友随口回一句）`;
  } catch {
    return '日常时段';
  }
}

function formatDaysAgo(isoStr: string | null | undefined, now: Date): string | null {
  if (!isoStr) return null;
  const ts = new Date(isoStr).getTime();
  if (!Number.isFinite(ts)) return null;
  const diffHours = Math.floor((now.getTime() - ts) / 3600000);
  if (diffHours < 1) return '刚刚';
  if (diffHours < 24) return `${diffHours} 小时前（刚聊过，绝对不要说“好久不见”）`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays <= 3) return `${diffDays} 天前（很近，不要说“好久不见”）`;
  if (diffDays <= 14) return `${diffDays} 天前`;
  return `${diffDays} 天前（有一阵子没互评了，可以自然轻提一句“好久没见”）`;
}

function cleanSnippet(text: string, maxLen: number): string {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(s);
  return chars.length > maxLen ? chars.slice(0, maxLen).join('') + '…' : s;
}

/**
 * Builds the living, human-like system context injected into AI comment replies:
 * - Mandatory natural nickname addressing for known friends
 * - Relationship tier & recency (no goldfish memory, no fake "long time no see")
 * - Last 3-4 conversation turns with this friend
 * - Friend's recent / currently playing games (cached 24h)
 * - Time-of-day vibe + randomized micro-style
 * - Anti-repetition sliding window over recent outgoing replies
 * - Optional own Steam native emoticon pool
 */
export function buildHumanContext(params: HumanContextParams): string {
  const now = params.now || new Date();
  const parts: string[] = [];

  // 1. Persona & relevant knowledge (existing profile-analysis data)
  if (params.formalPersonaContext && params.formalPersonaContext.length > 0) {
    parts.push(...params.formalPersonaContext);
  }
  if (params.relevantKnowledge && params.relevantKnowledge.length > 0) {
    parts.push(`【相关主页事实与推断】\n${params.relevantKnowledge.join('\n')}`);
  }

  // 2. Relationship tier & recency
  const count = Math.max(0, Number(params.interactionCount || 0));
  const isFav = Boolean(params.isFavorite);
  let tierLabel = '新访客（首次互动，保持礼貌清爽、不自来熟）';
  if (isFav || count >= 5) {
    tierLabel = `铁哥们 / 星标常客（累计互动 ${count} 次，可以熟络随意、轻松互损接梗）`;
  } else if (count >= 2) {
    tierLabel = `熟面孔老友（累计互动 ${count} 次，语气可以更亲近放松）`;
  }
  const recencyText = formatDaysAgo(params.lastInteractionAt, now);
  parts.push(`【关系与距离感】${tierLabel}${recencyText ? `；上次互动：${recencyText}` : ''}`);

  // 3. Mandatory natural nickname addressing
  if (params.resolvedNickname) {
    const srcText =
      params.resolvedNicknameSource === 'manual'
        ? '你手动备注'
        : params.resolvedNicknameSource === 'wall_inferred'
          ? 'AI 根据对方主页/留言拟定'
          : '常用简短称呼';
    if (params.alwaysAddressKnownFriends !== false) {
      parts.push(
        `【必带称呼要求】这位好友的专属称呼是「${params.resolvedNickname}」（来源：${srcText}）。本次回复**必须自然地带上这个称呼**（放句首或句中皆可，别生硬重复）。`
      );
    } else {
      parts.push(
        `【好友称呼提示】这位好友常用称呼是「${params.resolvedNickname}」（来源：${srcText}），可自然使用。`
      );
    }
  }

  // 4. Recent conversation memory with this friend
  if (params.recentTurns && params.recentTurns.length > 0) {
    const turnLines = params.recentTurns.slice(0, 4).map((t, idx) => {
      const c = cleanSnippet(t.content, 55);
      const r = t.reply ? cleanSnippet(t.reply, 55) : '（未回复）';
      return `${idx + 1}. TA说：「${c}」 → 你回：「${r}」`;
    });
    parts.push(`【你们最近的历史互动（用于保持连贯记忆，不要生硬复读旧话）】\n${turnLines.join('\n')}`);
  }

  // 5. Friend's recent / currently playing games
  if (params.inGameNow || (params.recentGames && params.recentGames.length > 0)) {
    const gameBits: string[] = [];
    if (params.inGameNow) gameBits.push(`此刻正在玩《${cleanSnippet(params.inGameNow, 30)}》`);
    if (params.recentGames && params.recentGames.length > 0) {
      gameBits.push(`近期常玩：${params.recentGames.slice(0, 3).map((g) => `《${cleanSnippet(g, 28)}》`).join('、')}`);
    }
    parts.push(`【对方游戏动态（仅在话题相关时顺嘴提一句，不相关就别硬提）】${gameBits.join('；')}`);
  }

  // 6. Time-of-day vibe + randomized micro-style
  parts.push(`【当前时间氛围】${getTimeOfDayVibe(params.timezone || 'Asia/Shanghai', now)}`);
  const styleIdx = Math.floor(Math.random() * MICRO_STYLES.length);
  parts.push(MICRO_STYLES[styleIdx]);

  // 7. Anti-repetition sliding window over recent outgoing replies
  if (params.recentOutgoingReplies && params.recentOutgoingReplies.length > 0) {
    const recentList = params.recentOutgoingReplies
      .slice(0, 8)
      .map((r) => `- ${cleanSnippet(r, 42)}`)
      .join('\n');
    parts.push(`【防复读清单（以下句式你刚发过，本次尽量换一种新说法和收尾，不要每条都说“有空一起开黑”）】\n${recentList}`);
  }

  // 8. Own Steam native emoticons pool
  const emotes = String(params.ownSteamEmoticons || '')
    .split(/[\s,，]+/)
    .map((e) => e.trim())
    .filter((e) => /^:[a-zA-Z0-9_+-]{2,32}:$/.test(e));
  if (emotes.length > 0 && Math.random() < 0.35) {
    const picked = emotes[Math.floor(Math.random() * emotes.length)];
    parts.push(`【Steam 原生表情】如语气契合，可在句尾自然带上 1 个表情代码 \`${picked}\`；严禁照抄陌生访客发来的未知 :emoticon: 代码。`);
  } else {
    parts.push('【表情提示】不要在回复里原样照抄对方留言中的 `:xxx:` 未知代码（除非你确定是通用词）。');
  }

  return parts.join('\n');
}

/**
 * Gentle post-check for plain-text AI replies: when ALWAYS_ADDRESS_KNOWN_FRIENDS is enabled
 * and the AI forgot to include the friend's confirmed nickname, prepend it naturally.
 */
export function ensureNicknameIncluded(
  replyText: string,
  nickname: string | null | undefined,
  language: string = 'zh'
): string {
  const raw = String(replyText || '');
  // Never touch multi-line art replies (preserve leading whitespace/indentation verbatim)
  if (raw.includes('\n')) return raw;
  const cleanReply = raw.trim();
  const cleanNick = String(nickname || '').trim();
  if (!cleanReply || !cleanNick) return cleanReply;
  if (/^(unknown|玩家|匿名|user)$/i.test(cleanNick)) return cleanReply;

  const lowReply = cleanReply.toLowerCase();
  const lowNick = cleanNick.toLowerCase();
  if (lowReply.includes(lowNick)) return cleanReply;

  const coreStem = lowNick.replace(/^[老小阿大]/, '').replace(/(?:哥|姐|宝|宝子|酱|桑|君|老师|さん|ちゃん|くん)$/, '');
  if (coreStem.length >= 2 && lowReply.includes(coreStem)) return cleanReply;

  const prefix = language === 'en' ? `${cleanNick}, ` : `${cleanNick}，`;
  const combined = `${prefix}${cleanReply}`;
  return Array.from(combined).length <= 220 ? combined : cleanReply;
}
