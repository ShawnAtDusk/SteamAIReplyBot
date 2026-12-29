# SteamAIReplyBot

<p align="center">
  <a href="README.md">简体中文</a> | <strong>English</strong>
</p>

<p align="center">
  <img src="src/app.ico" alt="SteamAIReplyBot Logo" width="80" height="80" />
</p>

<p align="center">
  <strong>Lightweight, self-hosted Steam Profile Comment Auto-Reply Bot with living-human AI context, dual-model routing (Free Qwen3 + DeepSeek), pure HTTP engine (~45MB RAM), QR login, Web UI & Docker.</strong><br>
  <em>Local-first rules + smart dual-model AI failover + 5-layer anti-duplicate protection + multi-board artwork monitoring.</em>
</p>

<p align="center">
  <a href="https://github.com/ShawnAtDusk/SteamAIReplyBot/releases/latest"><img src="https://img.shields.io/github/v/release/ShawnAtDusk/SteamAIReplyBot?style=flat-square&logo=github&color=38bdf8" alt="Latest Release" /></a>
  <a href="https://github.com/ShawnAtDusk/SteamAIReplyBot/stargazers"><img src="https://img.shields.io/github/stars/ShawnAtDusk/SteamAIReplyBot?style=flat-square&logo=github&color=f59e0b" alt="GitHub Stars" /></a>
  <a href="https://github.com/ShawnAtDusk/SteamAIReplyBot/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ShawnAtDusk/SteamAIReplyBot/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="#testing"><img src="https://img.shields.io/badge/Tests-36%2F36%20Passing-22c55e?style=flat-square" alt="Tests" /></a>
  <a href="#quick-start"><img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux%20%7C%20Docker-0078d4?style=flat-square" alt="Platform" /></a>
  <a href="#option-b-docker--linux-vps-recommended-45mb-ram"><img src="https://img.shields.io/badge/RAM-~45MB%20Pure%20HTTP-8b5cf6?style=flat-square" alt="RAM" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-eab308?style=flat-square" alt="License" /></a>
</p>

---

## Overview

**SteamAIReplyBot** is an open-source **Steam profile comment auto-reply bot** built for authentic Steam community engagement. It strictly follows reciprocity etiquette: **when someone comments on your profile, the bot visits *their* profile (or their linked artwork/screenshot board if their wall is restricted) and leaves a natural reply.**

<p align="center">
  <img src="assets/ui-preview.png" alt="SteamAIReplyBot Web Dashboard" width="900">
</p>

## Key Features

- **Dual-Model Smart AI Routing & Auto-Failover (V2.4)**: Combine a free primary model (e.g., SiliconFlow `Qwen/Qwen3-8B`) with a flagship model (e.g., DeepSeek `deepseek-chat`). Under `smart_tier`, short casual comments stay free while favorites, close friends (5+ interactions), long comments (>30 chars), questions, and nickname inference automatically upgrade to the flagship model—with bidirectional failover.
- **Living-Human Context Engine (V2.4)**: Injects the last 3–4 conversation turns, relationship tier and real days since last interaction, 24h-cached friend recent/in-game titles, an 8-reply anti-repetition window, time-of-day vibe + micro-style variation, and an optional pool of your own Steam native emoticons.
- **3-in-1 AI Nickname Inference (V2.4)**: For friends with 2+ interactions, fuses other visitors' wall comments, profile bio, and display name with anti-hallucination and profanity guards to infer natural nicknames (manual overrides always take precedence), addressing known friends on every reply while preserving multi-line ASCII art indentation.
- **Visual / Braille Art Detection & Upgraded Reply Library (V2.4)**: Recognizes braille-blank + emoji pixel art and responds with curated ASCII, braille, kaomoji, emoji, and Steam emoticon templates.
- **Pure HTTP Engine & Steam QR Login (V2.3)**: Runs at **~40–60 MB RAM** on Linux/Docker/1C1G VPS with zero Chromium overhead; supports terminal and WebUI QR login (~200-day auto-refresh session).
- **Hardened Remote Web UI, Alerts & Backups (V2.3)**: Enforces `WEB_UI_PASSWORD` authentication for non-localhost binding, `Host` allowlists, `no-store` cache headers + cache-busted assets, Webhook (Discord/Slack/Feishu/DingTalk) / Telegram / Bark alerts, trend charts, and hot backup export.
- **Restricted-Profile Redirect, Artwork Boards & Dormant Recall (V2.2)**: Redirects replies to a friend's owned artwork/screenshot when their wall is locked, monitors multiple custom artwork/screenshot boards, and safely reaches out to dormant frequent friends with staggered rate limits.
- **5-Layer Anti-Duplicate Safety**: SQLite `UNIQUE` constraints, one-way state machine, pre-send locking, `MODERATION_PENDING` awareness, and crash-recovery verification prevent accidental double-posting.

## Quick Start

### Option A: Windows Portable Release (No Node.js Required)

1. Download `SteamAIReplyBot-v2.4.0-windows-x64.zip` from [GitHub Releases](https://github.com/ShawnAtDusk/SteamAIReplyBot/releases/latest) and extract it.
2. Copy `config.example.json` to `config.json` and set your `STEAM_PROFILE_URL` (leave AI keys blank for 0-token local mode).
3. Run `.\SteamAIReplyBot.exe --login` to sign in via Steam, then launch `SteamAIReplyBot.exe` (runs silently in background with Web UI at `http://127.0.0.1:3000`).

### Option B: Docker / Linux VPS (Recommended, ~45MB RAM)

```bash
# Multi-arch image: linux/amd64 & linux/arm64
docker pull ghcr.io/shawnatdusk/steam-ai-reply-bot:latest

# Or clone and start via docker-compose
git clone https://github.com/ShawnAtDusk/SteamAIReplyBot.git
cd SteamAIReplyBot
mkdir -p data
# Set WEB_UI_PASSWORD in docker-compose.yml before exposing publicly
docker compose up -d

# Sign in via Steam mobile QR code
docker exec -it steam-ai-reply-bot node dist/index.js --login-qr
```

For bare-metal Linux `systemd` deployment, see `deploy/linux/steam-ai-reply-bot.service`.

### Option C: From Source

```bash
git clone https://github.com/ShawnAtDusk/SteamAIReplyBot.git
cd SteamAIReplyBot
npm install
npm run build
npm test
node dist/index.js --dry-run
```

## Key Configuration

| Key | Default | Description |
| :--- | :--- | :--- |
| `STEAM_PROFILE_URL` | *required* | Your Steam profile URL |
| `DEEPSEEK_API_KEY` | *optional* | Primary OpenAI-compatible API key (DeepSeek / SiliconFlow / OpenAI / OpenRouter) |
| `DEEPSEEK_MODEL` | `deepseek-chat` | Primary model name (e.g., free `Qwen/Qwen3-8B` on SiliconFlow) |
| `AI_ROUTING_POLICY` | `balanced` | `balanced` (local-first) or `ai_first` (recommended for free models) |
| `AI_FALLBACK_POLICY` | `smart_tier` | `smart_tier` / `fallback_only` / `primary_flagship` |
| `FALLBACK_AI_API_KEY` | *(empty)* | Secondary/flagship API key for automatic upgrade & failover |
| `NICKNAME_INFER_MIN_INTERACTIONS` | `2` | Minimum interactions to trigger 3-in-1 AI nickname inference |
| `ALWAYS_ADDRESS_KNOWN_FRIENDS` | `true` | Naturally address known friends in every reply |
| `FRIEND_GAMES_CONTEXT_ENABLED` | `true` | Include 24h-cached recent/in-game titles for natural replies |
| `WEB_UI_HOST` / `WEB_UI_PORT` | `127.0.0.1` / `3000` | Web dashboard bind address and port |
| `WEB_UI_PASSWORD` | *(empty)* | Required when binding `WEB_UI_HOST` to non-localhost (e.g., `0.0.0.0`) |
| `DRY_RUN` | `true` | Safe simulation mode (no real Steam comments sent) |

## Testing

```bash
npm run typecheck
npm run build
node tests/runAllTests.js   # 36/36 test suites passing
```

## FAQ

- **Is it safe for my Steam account?** It only interacts with public profile/artwork comment endpoints—never wallet, trades, inventory, or Steam API keys—and enforces randomized delays, hourly/daily hard caps, and 5-layer anti-duplicate protection.
- **Can I run it completely free?** Yes: use `LOCAL_ONLY` mode (0 tokens) or pair a free SiliconFlow `Qwen/Qwen3-8B` key with `ai_first`.
- **Will it fit on a 1 vCPU / 1 GB VPS?** Yes. With the pure HTTP engine, steady-state RAM usage is ~40–60 MB.

## License

Released under the [MIT License](LICENSE). Contributions, issues, and stars are welcome!
