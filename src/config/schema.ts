export interface BotConfig {
  STEAM_PROFILE_URL: string;
  DEEPSEEK_API_KEY: string;
  DEEPSEEK_MODEL: string;
  DEEPSEEK_BASE_URL?: string;

  CHECK_INTERVAL_MIN_SECONDS: number;
  CHECK_INTERVAL_MAX_SECONDS: number;

  DRY_RUN: boolean;

  MAX_REPLIES_PER_HOUR: number;
  MAX_REPLIES_PER_DAY: number;

  MAX_HOLIDAY_MESSAGES_PER_DAY: number;
  HOLIDAY_ACTIVE_DAYS: number;
  HOLIDAY_SEND_START: string; // e.g. "09:00"
  HOLIDAY_SEND_END: string;   // e.g. "22:00"

  DEFAULT_LANGUAGE: 'zh' | 'en' | 'ja';
  TIMEZONE: string;

  MIN_REPLY_DELAY_SECONDS: number;
  MAX_REPLY_DELAY_SECONDS: number;

  AI_REQUEST_DELAY_MS: number;

  // Health and memory thresholds
  MEMORY_WARNING_MB: number;
  MEMORY_CRITICAL_MB: number;

  // Kill Switch / Emergency Controls
  BOT_ENABLED: boolean;
  EMERGENCY_STOP: boolean;
  BOT_MODE?: BotMode;

  // Browser paths / channels / mode
  BROWSER_EXECUTABLE_PATH?: string;
  BROWSER_PATH?: string; // Alias for BROWSER_EXECUTABLE_PATH
  BROWSER_MODE?: 'AUTO' | 'CHROME' | 'EDGE';
  BROWSER_CHANNEL?: string;
  HEADLESS?: boolean;

  // Transport Engine Mode: 'auto' (pure HTTP when steam-session token/cookies available, browser fallback), 'http', or 'browser'
  TRANSPORT_MODE?: 'auto' | 'http' | 'browser';

  // AI Routing Aggressiveness: 'balanced' (save tokens via local phrases) or 'ai_first' (use AI for almost all natural text)
  AI_ROUTING_POLICY?: 'balanced' | 'ai_first';

  // Dual-Model Tiered Routing & Auto-Fallback (e.g. free SiliconFlow primary + DeepSeek flagship backup)
  FALLBACK_AI_API_KEY?: string;
  FALLBACK_AI_BASE_URL?: string;
  FALLBACK_AI_MODEL?: string;
  AI_FALLBACK_POLICY?: 'fallback_only' | 'smart_tier' | 'primary_flagship';

  // Human-Like Living Context Settings
  ALWAYS_ADDRESS_KNOWN_FRIENDS?: boolean;
  FRIEND_GAMES_CONTEXT_ENABLED?: boolean;
  OWN_STEAM_EMOTICONS?: string;

  // Frequent Friend Profile-Wall Nickname Inference Settings
  NICKNAME_INFER_ENABLED?: boolean;
  NICKNAME_INFER_MIN_INTERACTIONS?: number;
  NICKNAME_INFER_AUTO_APPLY?: boolean;
  NICKNAME_INFER_COOLDOWN_DAYS?: number;

  // V2.2 PublishedFile (Artwork/Screenshot) Monitoring & Restricted-Profile Redirect Settings
  MONITOR_OWN_PROFILE?: boolean;
  REDIRECT_RESTRICTED_PROFILE_TO_SHAREDFILE?: boolean;
  REDIRECT_REQUIRE_SAME_OWNER?: boolean;

  // V2.3 Web UI Remote Access & Built-in Authentication (Linux / Docker VPS support)
  WEB_UI_HOST?: string;
  WEB_UI_PORT?: number;
  WEB_UI_PASSWORD?: string;
  WEB_UI_ALLOWED_HOSTS?: string;

  // V2.3 Remote Notification Settings (Webhook / Telegram / Bark)
  NOTIFY_ENABLED?: boolean;
  NOTIFY_WEBHOOK_URL?: string;
  NOTIFY_TELEGRAM_BOT_TOKEN?: string;
  NOTIFY_TELEGRAM_CHAT_ID?: string;
  NOTIFY_BARK_URL?: string;
  NOTIFY_EVENTS?: string;

  // Network & Isolated Proxy Settings (for CN cloud servers without Steam++ GUI)
  CLASH_SUB_ENABLED?: boolean;
  CLASH_SUB_URL?: string;
  CLASH_SUB_SELECTED_NODE?: string;
  STEAM_ACCELERATOR_ENABLED?: boolean;
  STEAM_ACCELERATOR_CUSTOM_IPS?: string;
  PROXY_SERVER?: string;
  PROXY_BYPASS?: string;
  PROXY_USERNAME?: string;
  PROXY_PASSWORD?: string;
  BROWSER_HOST_RESOLVER_RULES?: string;
  STEAM_TIMEOUT_MS?: number;
}

export type BotMode = 'LOCAL_ONLY' | 'AI_ENHANCED' | 'DISABLED';
export type BotLifecycleState = 'STARTING' | 'RUNNING' | 'WAITING' | 'STOPPING' | 'STOPPED' | 'ERROR';

export const DEFAULT_CONFIG: BotConfig = {
  STEAM_PROFILE_URL: '',
  DEEPSEEK_API_KEY: '',
  DEEPSEEK_MODEL: 'deepseek-chat',
  DEEPSEEK_BASE_URL: 'https://api.deepseek.com/v1',

  CHECK_INTERVAL_MIN_SECONDS: 90,
  CHECK_INTERVAL_MAX_SECONDS: 180,

  DRY_RUN: true,

  MAX_REPLIES_PER_HOUR: 10,
  MAX_REPLIES_PER_DAY: 50,

  MAX_HOLIDAY_MESSAGES_PER_DAY: 5,
  HOLIDAY_ACTIVE_DAYS: 30,
  HOLIDAY_SEND_START: '09:00',
  HOLIDAY_SEND_END: '22:00',

  DEFAULT_LANGUAGE: 'zh',
  TIMEZONE: 'Asia/Tokyo',

  MIN_REPLY_DELAY_SECONDS: 60,
  MAX_REPLY_DELAY_SECONDS: 240,

  AI_REQUEST_DELAY_MS: 2000,

  MEMORY_WARNING_MB: 450,
  MEMORY_CRITICAL_MB: 700,

  BOT_ENABLED: false,
  EMERGENCY_STOP: false,
  BOT_MODE: 'AI_ENHANCED',

  BROWSER_MODE: 'AUTO',
  HEADLESS: true,
  TRANSPORT_MODE: 'auto',
  AI_ROUTING_POLICY: 'balanced',

  FALLBACK_AI_API_KEY: '',
  FALLBACK_AI_BASE_URL: 'https://api.deepseek.com/v1',
  FALLBACK_AI_MODEL: 'deepseek-chat',
  AI_FALLBACK_POLICY: 'smart_tier',

  ALWAYS_ADDRESS_KNOWN_FRIENDS: true,
  FRIEND_GAMES_CONTEXT_ENABLED: true,
  OWN_STEAM_EMOTICONS: '',

  NICKNAME_INFER_ENABLED: true,
  NICKNAME_INFER_MIN_INTERACTIONS: 2,
  NICKNAME_INFER_AUTO_APPLY: true,
  NICKNAME_INFER_COOLDOWN_DAYS: 14,

  MONITOR_OWN_PROFILE: true,
  REDIRECT_RESTRICTED_PROFILE_TO_SHAREDFILE: true,
  REDIRECT_REQUIRE_SAME_OWNER: true,

  WEB_UI_HOST: '127.0.0.1',
  WEB_UI_PORT: 3000,
  WEB_UI_PASSWORD: '',
  WEB_UI_ALLOWED_HOSTS: '',

  NOTIFY_ENABLED: false,
  NOTIFY_WEBHOOK_URL: '',
  NOTIFY_TELEGRAM_BOT_TOKEN: '',
  NOTIFY_TELEGRAM_CHAT_ID: '',
  NOTIFY_BARK_URL: '',
  NOTIFY_EVENTS: 'session_invalid,circuit_open,outreach_completed,daily_summary',

  CLASH_SUB_ENABLED: false,
  CLASH_SUB_URL: '',
  CLASH_SUB_SELECTED_NODE: 'STEAM_AUTO',
  STEAM_ACCELERATOR_ENABLED: false,
  STEAM_ACCELERATOR_CUSTOM_IPS: '',
  PROXY_SERVER: '',
  PROXY_BYPASS: '127.0.0.1,localhost,*.deepseek.com',
  PROXY_USERNAME: '',
  PROXY_PASSWORD: '',
  BROWSER_HOST_RESOLVER_RULES: '',
  STEAM_TIMEOUT_MS: 35000
};
