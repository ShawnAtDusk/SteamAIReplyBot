# SteamAIReplyBot

<p align="center">
  <strong>简体中文</strong> | <a href="README.en.md">English</a>
</p>

<p align="center">
  <img src="src/app.ico" alt="SteamAIReplyBot Logo" width="80" height="80" />
</p>

<p align="center">
  <strong>Steam Profile Comment Auto-Reply Bot · 轻量级 Steam 个人资料留言板「活人感」AI 自动互评/回踩机器人</strong><br>
  <em>免费硅基流动 Qwen3 + DeepSeek 双模型智能分层 · 纯 HTTP 无浏览器挂机（~45MB 内存）· 手机扫码登录 · 老友称呼记忆 · 艺术作品板联动 · Windows / Linux / Docker 全平台</em>
</p>

<p align="center">
  <a href="https://github.com/ShawnAtDusk/SteamAIReplyBot/releases/latest"><img src="https://img.shields.io/github/v/release/ShawnAtDusk/SteamAIReplyBot?style=flat-square&logo=github&color=38bdf8" alt="Latest Release" /></a>
  <a href="https://github.com/ShawnAtDusk/SteamAIReplyBot/stargazers"><img src="https://img.shields.io/github/stars/ShawnAtDusk/SteamAIReplyBot?style=flat-square&logo=github&color=f59e0b" alt="GitHub Stars" /></a>
  <a href="https://github.com/ShawnAtDusk/SteamAIReplyBot/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/ShawnAtDusk/SteamAIReplyBot/ci.yml?branch=main&style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="#15-测试与稳定性保证"><img src="https://img.shields.io/badge/Tests-36%2F36%20Passing-22c55e?style=flat-square" alt="Tests" /></a>
  <a href="#10-快速开始"><img src="https://img.shields.io/badge/Platform-Windows%20%7C%20Linux%20%7C%20Docker-0078d4?style=flat-square" alt="Platform" /></a>
  <a href="#方式-c：linux-服务器--docker-挂机部署推荐-vps--nas"><img src="https://img.shields.io/badge/RAM-~45MB%20Pure%20HTTP-8b5cf6?style=flat-square" alt="RAM" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-eab308?style=flat-square" alt="License" /></a>
</p>

---

## 1. 项目一句话定位

**SteamAIReplyBot** 是一款开源、低资源、可自托管（Self-hosted）的 **Steam 社区留言板互暖与自动回踩机器人**（Steam Profile Comment Auto-Reply Bot）。它严格遵循 Steam 社区互评礼仪（**对方来我主页留言 → 机器人前往对方主页回踩**），既支持 **0 Token 纯本地规则运行**，也支持 **免费硅基流动 `Qwen/Qwen3-8B` 主力 + DeepSeek 官方 `deepseek-chat` 高阶升级/双向容灾** 的双模型架构，搭配「活人感」上下文记忆引擎、三合一老友称呼拟定、手机 Steam 扫码登录、纯 HTTP 轻引擎（仅约 **45MB 内存**）和五层防重复发送保护。

项目主页：[https://github.com/ShawnAtDusk/SteamAIReplyBot](https://github.com/ShawnAtDusk/SteamAIReplyBot) ｜ 下载最新版：[GitHub Releases](https://github.com/ShawnAtDusk/SteamAIReplyBot/releases/latest) ｜ Docker 镜像：`ghcr.io/shawnatdusk/steam-ai-reply-bot:latest`

---

## 2. Web UI 控制面板预览

机器人内置了开箱即用的极简深色 Web 管理仪表盘（默认监听本地 `http://127.0.0.1:3000` 或随机端口），提供实时状态监控与便捷运维：

<p align="center">
  <img src="assets/ui-preview.png" alt="SteamAIReplyBot Web UI 控制面板" width="900">
</p>

---

## 3. 项目解决什么问题

1. **解决自言自语与互动方向倒置**：很多自动化脚本错误地在玩家自己的主页回复，造成留言板混乱。本项目严格前往**来访者自己的个人主页**回踩，真正符合 Steam 社区社交礼仪。
2. **解决 Token 与 API 成本浪费**：Steam 社区 90% 以上的留言为日常问候、互踩、脚印、+rep、颜文字或字符画。本项目内置高频短语库与视觉字符库，日常互动 **0 Token 纯本地运行**，无需承担昂贵的 API 账单。
3. **解决网络超时引发的重复发信风控**：Steam 社区服务器在高峰期经常发生 HTTP 504 超时或响应丢包。盲目重试会导致在对方主页连发多条相同内容进而触发封禁。本项目采用五层保守幂等保护，彻底杜绝重复发信。
4. **解决低配云服务器 OOM 崩溃**：针对主流 1 核 1G 内存（1C1G）Windows VPS 进行了深度裁剪优化，主动拦截无头浏览器中的图片视频流与追踪脚本，日常静默挂机内存稳定压降至 **40MB ~ 60MB**。
5. **解决控制台黑框打扰日常使用**：Windows 下双击 EXE 启动默认隐藏控制台黑框，支持系统级计划任务随机器无感开机常驻。

---

## 4. 核心功能

- **双模型智能分层与双向自动容灾 (V2.4)**：支持 `smart_tier` 策略——日常短留言优先走免费主力模型（如 SiliconFlow `Qwen/Qwen3-8B`），星标好友、5 次+ 老友、超过 30 字的长评/玩梗、提问及称呼分析自动升级至高阶模型（如 DeepSeek 官方 `deepseek-chat`）；任意一端限流、超时或报错时自动无缝故障切换。内置 API Key 掩码保护与 WebUI 已配置状态徽章。
- **「活人感」上下文记忆引擎 (V2.4)**：自动注入最近 **3–4 轮**双向对话记忆、关系层级与真实距上次互动天数（杜绝瞎编「好久不见」）、好友 24 小时缓存的最近/正在玩游戏、近 **8 条**发出回复防复读滑动窗口、时段氛围与随机微风格，以及可选的自有 Steam 原生表情池。
- **三合一 AI 老友称呼拟定与自动称呼 (V2.4)**：对互动 **≥2 次**的好友，融合「主页其他访客留言 + 个人简介 Bio + 显示昵称」三方线索，经防幻觉校验与安全词过滤提炼亲切称呼；回复老友时自动自然带入称呼，并保留多行点阵画/字符画缩进。支持手动覆盖优先。
- **点阵画 / 盲文 / 表情画精准识别与高质量回敬 (V2.4)**：修复盲文空白 + Emoji 拼图识别，重绘全套默认 ASCII / 盲文 / 颜文字 / Emoji / Steam 表情素材库，遇到字符画直接以高质量同类作品互动。
- **纯 HTTP 轻引擎 + 手机 Steam 扫码登录 (V2.3)**：彻底告别笨重 Chromium，Linux / Docker / 1C1G VPS 静默挂机内存仅约 **40~60 MB**；支持终端与 WebUI 手机扫码登录（约 200 天自动续期）。
- **公网安全访问、告警推送与热备份 (V2.3)**：绑定非本机地址强制要求 `WEB_UI_PASSWORD` 鉴权、反向代理 `Host` 白名单、静态资源 `no-store` + 版本号防 CDN 脏缓存；支持 Webhook（Discord / 飞书 / 钉钉 / Slack）/ Telegram / iOS Bark 告警与日报，以及一键数据热备份与回复趋势图表。
- **对方主页禁评自动跳转作品板 (V2.2)**：当回访好友关闭个人主页评论时，自动识别其置顶自留评论/简介中的艺术作品或截图链接，经作者归属权与评论开放状态校验后直接前往该作品板留言并核验。
- **自定义艺术作品 / 截图留言板监控 (V2.2)**：支持添加并同时监控自己的一个或多个 Steam 艺术作品 / 截图留言板（首次自动原子导入历史基线防群发），并可按需单独开关个人主页监控。
- **久未光顾老友筛选与防风控错峰召回 (V2.2)**：一键筛选过去常互评但久未光顾的老友，支持多模板池、`{nickname}` 智能称呼插值与可选 AI 轻微润色，低优先级错峰缓发、共享小时/日频控并随时支持暂停/取消。
- **Local-first 规则引擎与 AI 短语自学习**：支持 `balanced`（省 Token 本地优先）与 `ai_first`（免费模型推荐）双策略；AI 提炼出的高频短语经置信度校验后可沉淀为本地免 Token 规则。
- **拟人化随机延迟、硬上限熔断与审核态兼容**：离散发送窗口、小时/日频控硬上限、`MODERATION_PENDING` 待审核防重发保护，以及活跃访客节日温暖问候。
- **Windows 隐形静默运行**：原生 C# 启动器封装，无 CMD 黑框打扰，支持通过 Web 界面或命令行一键开关开机自启。

---

## 5. 三种运行模式

机器人支持在 Web 控制面板或配置文件中随时无感平滑切换：

| 模式名称 | 核心行为 | Token 消耗 | 适用场景 |
| :--- | :--- | :---: | :--- |
| **`LOCAL_ONLY`** | **纯本地免 Token 模式**<br>仅依赖本地短语知识库、日常模板池及视觉字符画回复。 | **恒为 0** | 未购买 DeepSeek API 或希望 100% 零成本长期挂机的用户。 |
| **`AI_ENHANCED`** | **AI 智能增强模式（推荐）**<br>常规留言走本地免 Token 规则；遇到复杂聊天时按需调用大模型精准回复并沉淀短语。 | **极低**<br>(仅复杂对话消耗) | 追求自然对话表现力、多语言精准拟真回复的主页玩家。 |
| **`DISABLED`** | **安全监控模式**<br>保持监听留言板、分析访客与更新统计图表，但不向 Steam 发送任何真实回复。 | **0** | 网络调试、排查访客动态或临时维护期间使用。 |

---

## 6. 工作原理

```text
+-------------------+       +-----------------------+       +-------------------+
|   Steam 访客 A    | ----> |  我的 Steam 个人主页  | ----> |  SteamAIReplyBot  |
| (留下暖贴/脚印/+rep)|       |   (留言板检测到新留言)  |       |   (后台扫描并分类)  |
+-------------------+       +-----------------------+       +-------------------+
                                                                      |
                                                                      v (拟人随机延迟)
+-------------------+                                       +-------------------+
|   Steam 访客 A    | <------------------------------------ | 前往访客 A 的主页  |
| (收到一条温暖回访) |         (向对方留言板发表回复)         |  (完成闭环互暖)   |
+-------------------+                                       +-------------------+
```

1. **轮询监听**：机器人在配置的随机时间间隔内访问您自己的 Steam 主页留言板；
2. **过滤排重**：核对 SQLite 数据库，跳过已回复留言、自己发表的留言与垃圾引流内容；
3. **决策与生成**：根据运行模式决定走本地模板、视觉字符画还是 DeepSeek AI，生成定制回复文本；
4. **延迟入队**：为发信任务分配唯一 `taskId` 并推入拟人随机延迟队列；
5. **对向发信**：延迟到达后，通过本地已认证的 Steam Community 网页会话访问**对方主页留言板**完成评论发送；
6. **验真归档**：确认发信结果，更新任务状态机，写入 SQLite 持久化账本。

---

## 7. 系统架构图

本系统的技术分层完全对应项目源码实现：

```mermaid
flowchart TD
    subgraph SteamNetwork["Steam 社区网络"]
        SteamWeb["Steam 社区网页 (steamcommunity.com)"]
    end

    subgraph SteamLayer["Steam 接入与传输层 (src/steam/)"]
        Browser["Browser Manager (Playwright 无头内核)"]
        Session["Session Manager (steamLoginSecure 凭据维护)"]
        Monitor["Comment Monitor (留言板监听抓取)"]
        Sender["Comment Sender (发信调度)"]
        Transport["Steam Comment Transport (HTTP WebSession 发送)"]
        Verifier["Send Verifier & Moderation Detector (结果校验)"]
    end

    subgraph CoreEngine["调度与规则引擎 (src/scheduler/ & src/rules/)"]
        Scheduler["Task Scheduler (中央调度核心)"]
        Classifier["Classifier & Spam Filter (垃圾过滤与分类)"]
        LocalRules["Local Rules & Template Engine (模板库)"]
        VisualLib["Visual Reply Library (字符艺术库)"]
        DelayQ["Delay Queue (拟人化离散延迟队列)"]
        Limiter["Rate Limiter (小时/天硬上限风控)"]
        Breaker["Comment Circuit Breaker (连续错误熔断)"]
    end

    subgraph AILayer["AI 理解与自学习 (src/ai/)"]
        DeepSeek["DeepSeek Client (结构化 JSON 提示词)"]
        Learner["AI Learner (高频互暖短语提纯沉淀)"]
    end

    subgraph StorageLayer["持久化存储层 (src/db/)"]
        SQLite[(SQLite 数据库 steam-ai-reply.db)]
        RepoComments["Comments Repository"]
        RepoTasks["Reply Tasks Repository"]
        RepoUsers["Interaction Users Repository"]
    end

    subgraph Management["管理与控制层 (src/server/ & src/ui/)"]
        WebServer["Lightweight HTTP Web Server"]
        ApiRouter["RESTful Control API Router"]
        WebUI["Modern Dark Dashboard (HTML/CSS/JS)"]
    end

    %% 数据与控制流向
    SteamWeb <-->|Steam Community 网页交互| Browser
    Browser --> Session
    Session --> Monitor
    Monitor -->|新留言元数据| Scheduler

    Scheduler --> Classifier
    Classifier -->|日常问候/字符画| LocalRules
    Classifier -->|视觉表情| VisualLib
    Classifier -->|复杂对话按需调用| DeepSeek
    DeepSeek -.->|沉淀通用短语| Learner
    Learner -.->|更新本地规则| LocalRules

    Scheduler --> DelayQ
    DelayQ --> Limiter
    Limiter --> Breaker
    Breaker --> Sender

    Sender --> Transport
    Transport -->|携带认证 Cookie 发信| SteamWeb
    Transport --> Verifier
    Verifier -->|确认送达 / 审核保护| Scheduler

    Scheduler <--> StorageLayer
    WebServer --> ApiRouter
    ApiRouter <--> Scheduler
    ApiRouter <--> StorageLayer
    WebUI <-->|轮询控制与状态呈现| WebServer
```

---

## 8. 回复生命周期状态机

每一个检测到的留言都会经历严格的状态机流转。在任何环节遭遇未决异常，系统都会实行安全收敛，**绝不盲目重发**：

```mermaid
stateDiagram-v2
    [*] --> Detected: 监听器在个人主页扫描到新留言
    Detected --> Skipped: 命中黑名单 / Spam 广告 / 自身留言
    Skipped --> [*]

    Detected --> Classified: 规则引擎判定类别与回复语言
    Classified --> Scheduled: 生成回复文本并排入延迟队列
    
    Scheduled --> Waiting: 拟人随机延迟倒计时等待 (60s ~ 240s)
    
    Waiting --> PreSendCheck: 出库前事务重验 (唯一锁与发信限额查验)
    PreSendCheck --> Skipped: 超过每日上限 / 触发紧急熔断
    
    PreSendCheck --> Sending: 通过 WebSession 向目标主页发起 POST 评论
    
    Sending --> Replied: HTTP 200 且目标主页反查确认可见
    Sending --> ModerationPending: 目标开启留言审核 (Steam 返回审核占位符)
    Sending --> ConfirmedNotSent: 明确失败 (HTTP 429 / 对方隐私完全封闭)
    Sending --> Uncertain: 网络超时 / 断电崩溃 / 状态未知
    
    ModerationPending --> Replied: 目标审核通过后反查识别自动标记
    
    ConfirmedNotSent --> Waiting: 未达重试上限，指数退避安全重试
    ConfirmedNotSent --> Failed: 达到最大重试次数，终止任务
    
    Uncertain --> UncertainProtected: 写入 uncertain_send_state 冻结
    UncertainProtected --> Replied: 进程重启后赴对方主页反查比对成功
    UncertainProtected --> [*]: 对方主页不可查时坚决不自动重发 (零风控)
    
    Replied --> [*]
    Failed --> [*]
```

> **特别提示**：当任务进入 `UNCERTAIN`（例如发信过程中发生网络拔线或服务器断电），重启后系统会自动前往对方主页比对内容相似度与时间戳。**若因对方主页私密设置等原因无法 100% 确认是否已发信，系统将严格保持冻结状态，绝不自动重试**。

---

## 9. 安全与防重复发送机制

为保护账号免受社区留言刷屏惩罚，本项目构建了 **5 层纵深防重机制**：

1. **第 1 层：数据库物理级唯一约束**  
   SQLite 表结构中对 `steam_comment_id` 和任务索引强制配置 `UNIQUE` 约束，同一条留言物理层面无法插入第二次。
2. **第 2 层：单向不可逆状态流转**  
   状态机单向流转：一旦置为 `replied`，全局代码逻辑永久禁止对其发起发信操作。
3. **第 3 层：出库微秒级事务锁**  
   在调用网络发送接口的微秒前，再次加锁查验数据库，彻底隔绝任何多协程冲撞。
4. **第 4 层：Steam 待审核状态自愈识别**  
   针对开启“留言审核”的 Steam 主页，检测到审核提示文本时，标记为 `MODERATION_PENDING` 予以保护，不误判为发信失败。
5. **第 5 层：断电自愈反查算法**  
   若程序在发信瞬间遭遇掉电，重启后自动回访对方留言板进行文本相似度比对。确认存在则补标为已回复，无法确认则标记为不确定并坚决停发。

---

## 10. 快速开始

### 方式 A：预编译免安装版（推荐）

最终用户解压即可运行，无需预装 Node.js 或编译环境：

1. 前往 [Releases 页面](https://github.com/ShawnAtDusk/SteamAIReplyBot/releases) 下载最新版本的 Windows 便携包（如 `SteamAIReplyBot-v2.4.0-windows-x64.zip`）；
2. 解压缩至任意目录（建议使用无空格的纯英文路径）；
3. 复制 `config.example.json` 为 `config.json`，填入您的 Steam 个人主页链接：
   ```json
   {
     "STEAM_PROFILE_URL": "https://steamcommunity.com/id/YOUR_STEAM_ID/",
     "DEEPSEEK_API_KEY": "YOUR_DEEPSEEK_API_KEY",
     "DRY_RUN": false
   }
   ```
   > *注：如仅使用纯本地 `LOCAL_ONLY` 模式，`DEEPSEEK_API_KEY` 保持原样或留空即可。*
4. **首次登录向导**：在解压目录下打开终端（PowerShell 或 CMD）执行：
   ```powershell
   .\SteamAIReplyBot.exe --login
   ```
   在弹出的 Chromium 浏览器窗口中于 Steam 社区官方登录界面输入账号密码并完成令牌确认，登录成功后窗口自动安全关闭；
5. **启动后台常驻**：直接双击 `SteamAIReplyBot.exe`（默认隐藏控制台黑框）或执行 `start-background.vbs`；
6. 在浏览器中打开 `http://localhost:3000` 进入 Web 控制面板。

---

### 方式 B：开发者源码运行

开发者可在 TypeScript 源码环境下调试与打包：

```bash
# 1. 克隆本仓库
git clone https://github.com/ShawnAtDusk/SteamAIReplyBot.git
cd SteamAIReplyBot

# 2. 安装依赖
npm install

# 3. 编译 TypeScript 代码
node scripts/build.js

# 4. 执行全量 36 项自动化测试套件
node tests/runAllTests.js

# 5. 首次 Steam 登录向导
node dist/index.js --login

# 6. 开发者模式启动 (演练不真实发信)
node dist/index.js --dry-run

# 7. 打包输出 Windows 独立可执行程序
node scripts/package.js
```

---

### 方式 C：Linux 服务器 / Docker 挂机部署（推荐 VPS / NAS）

纯 HTTP 轻引擎无需 Chromium 浏览器，常驻内存仅约 **40~60 MB**：

```bash
# 方式 1：直接拉取官方多架构镜像（linux/amd64 & linux/arm64）
docker pull ghcr.io/shawnatdusk/steam-ai-reply-bot:latest

# 方式 2：克隆仓库使用 docker-compose 一键启动
git clone https://github.com/ShawnAtDusk/SteamAIReplyBot.git
cd SteamAIReplyBot
mkdir -p data

# 修改 docker-compose.yml 中的 WEB_UI_PASSWORD（公网绑定必须设置密码）后启动
docker compose up -d

# 终端直接扫码登录 Steam（约 200 天自动无感续期）
docker exec -it steam-ai-reply-bot node dist/index.js --login-qr
```

> **推荐双模型低成本配置**：在 WebUI「AI 设置」中，主模型选择 **硅基流动 `Qwen/Qwen3-8B`**（免费、响应约 3~4s，`AI_ROUTING_POLICY` 设为 `ai_first`），备用/高阶模型填入 **DeepSeek 官方 `deepseek-chat`** 并将策略设为 `smart_tier`。日常短评 0 成本，老友/长评/称呼分析自动享受旗舰文笔与双向容灾。

如需在裸机 Linux 使用 `systemd` 守护，可参考 [deploy/linux/steam-ai-reply-bot.service](deploy/linux/steam-ai-reply-bot.service)；如在境内 Linux 服务器需要内置 Clash/Mihomo 加速，可运行：

```bash
bash deploy/linux/install-mihomo.sh
```

> **安全提示**：当 `WEB_UI_HOST` 设为非本机地址（如 `0.0.0.0`）时，必须同时配置 `WEB_UI_PASSWORD`，否则服务会自动回退至 `127.0.0.1` 拒绝未授权公网暴露。反向代理部署时可在 `WEB_UI_ALLOWED_HOSTS` 中填写域名（逗号分隔）。

---

## 11. 配置说明

配置支持通过 `config.json` 或环境变量 `.env` 进行配置，优先级为：**系统环境变量 > config.json > 内置默认值**。

| 字段名称 | 默认推荐值 | 作用说明 |
| :--- | :--- | :--- |
| `STEAM_PROFILE_URL` | `必填` | 您的 Steam 个人主页链接（用于监听谁来留了言） |
| `DEEPSEEK_API_KEY` | `选填` | DeepSeek API 密钥（`AI_ENHANCED` 模式必需，纯本地模式可留空） |
| `DEEPSEEK_MODEL` | `deepseek-chat` | 调用的模型名称 |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com/v1` | 主模型 API 基础地址（兼容硅基流动 / OpenAI / OpenRouter / Ollama） |
| `AI_ROUTING_POLICY` | `balanced` | AI 触发积极度：`balanced`（省 Token 本地优先）或 `ai_first`（免费模型推荐） |
| `AI_FALLBACK_POLICY` | `smart_tier` | 双模型策略：`smart_tier`（智能分层+兜底）/ `fallback_only` / `primary_flagship` |
| `FALLBACK_AI_API_KEY` | `空` | 备用/高阶模型 API Key（如 DeepSeek 官方 Key，配置后自动启用双模型） |
| `FALLBACK_AI_MODEL` | `deepseek-chat` | 备用/高阶模型名称 |
| `FALLBACK_AI_BASE_URL` | `https://api.deepseek.com/v1` | 备用/高阶模型 API 基础地址 |
| `NICKNAME_INFER_MIN_INTERACTIONS` | `2` | 自动执行三合一 AI 称呼分析的最低互动次数门槛 |
| `ALWAYS_ADDRESS_KNOWN_FRIENDS` | `true` | 对已有专属/拟定称呼的老友每次回复自动自然带入称呼 |
| `FRIEND_GAMES_CONTEXT_ENABLED` | `true` | 读取并 24h 缓存好友在玩/最近游玩游戏，增强活人感聊天语境 |
| `OWN_STEAM_EMOTICONS` | `空` | 可选填写你账号拥有的 Steam 原生表情（如 `:steamhappy:,:csgo:`） |
| `CHECK_INTERVAL_MIN_SECONDS` | `90` | 扫描自己留言板的最小随机间隔（秒） |
| `CHECK_INTERVAL_MAX_SECONDS` | `180` | 扫描自己留言板的最大随机间隔（秒） |
| `MIN_REPLY_DELAY_SECONDS` | `60` | 检测到新留言后，前往对方主页回复的最小随机延迟（秒） |
| `MAX_REPLY_DELAY_SECONDS` | `240` | 前往对方主页回复的最大随机延迟（秒） |
| `DRY_RUN` | `true` | 是否为试运行演练模式（`true` 时不向 Steam 真实发送评论） |
| `MAX_REPLIES_PER_HOUR` | `10` | 每小时发信硬上限（防限流风控） |
| `MAX_REPLIES_PER_DAY` | `50` | 每天发信硬上限 |
| `MEMORY_WARNING_MB` | `450` | 内存清理预警阈值（触发清理悬挂页面） |
| `MEMORY_CRITICAL_MB` | `700` | 内存自愈重建阈值（平滑重启 Context，不杀主进程） |
| `WEB_UI_HOST` | `127.0.0.1` | Web 面板监听地址（Linux/Docker 可设为 `0.0.0.0`） |
| `WEB_UI_PORT` | `3000` | Web 面板监听端口 |
| `WEB_UI_PASSWORD` | `空` | Web 面板登录密码（绑定非本机地址时**必填**） |
| `WEB_UI_ALLOWED_HOSTS` | `空` | 反向代理允许的 Host 域名白名单（逗号分隔） |
| `NOTIFY_ENABLED` | `false` | 是否启用远程告警与日报通知 |
| `NOTIFY_WEBHOOK_URL` | `空` | 支持 Discord / 飞书 / 钉钉 / Slack / 通用 JSON Webhook |
| `NOTIFY_TELEGRAM_BOT_TOKEN` | `空` | Telegram Bot Token（可选） |
| `NOTIFY_TELEGRAM_CHAT_ID` | `空` | Telegram Chat ID（可选） |
| `NOTIFY_BARK_URL` | `空` | iOS Bark 推送地址（可选） |
| `NOTIFY_EVENTS` | `session_invalid,circuit_open,outreach_completed,daily_summary` | 启用的推送事件列表 |
| `BOT_ENABLED` | `true` | 机器人总发信开关 |
| `EMERGENCY_STOP` | `false` | 紧急熔断开关（为 `true` 时立即清空待发队列） |

---

## 12. Windows 后台运行与开机自启动

### 1. 默认隐藏黑框控制台
直接双击 `SteamAIReplyBot.exe`，程序启动器会自动使用静默标志运行核心服务，不弹出任何黑色 CMD 窗口。如需查看控制台输出排查问题，只需附加任意参数运行即可（例如 `.\SteamAIReplyBot.exe --status`）。

### 2. Windows 系统计划任务（开机静默常驻）
程序内置了与 Windows Task Scheduler 深度集成的服务控制能力：
- **通过 Web UI 设置**：进入控制面板的“系统控制”面板，一键开启“开机自启动”开关；
- **通过命令行安装**：
  ```powershell
  .\SteamAIReplyBot.exe --install-service
  ```
- **通过命令行卸载**：
  ```powershell
  .\SteamAIReplyBot.exe --uninstall-service
  ```

---

## 13. AI 与 DeepSeek 深度结合（可选）

本项目绝不强制绑定商业 AI 服务：

- **0 Token 独立可用**：在 `LOCAL_ONLY` 模式下，程序完全依靠本地内置的短语知识库与视觉素材库运行，不发起任何 AI 网络请求，零成本永久运行。
- **高情商 AI 理解**：开启 `AI_ENHANCED` 后，遇到真正复杂的个性化留言（如询问游戏心得、探讨展示柜设计）时，调用 DeepSeek 大模型输出极具玩家真实感的回应，拒绝机械客服腔。
- **严格自学习机制**：AI 提炼出的常用互暖词语不会直接写入规则库，而是经过多轮不同访客场景的置信度检验后，才沉淀为稳定的免 Token 规则，防止规则库被污染。

---

## 14. 项目目录结构

```text
SteamAIReplyBot/
├── .env.example                 # 环境变量模板
├── .gitignore                   # Git 提交忽略规则
├── LICENSE                      # MIT 授权协议
├── README.md                    # 中文文档
├── README.en.md                 # English Documentation
├── deploy/                      # Linux systemd 与 Mihomo 安装脚本
├── bootstrap.js                 # 运行时环境引导
├── config.example.json          # 核心配置文件模板
├── package.json                 # 依赖清单与脚本定义
├── patch-fs.js                  # Windows 路径与沙箱拦截补丁
├── runtime-control.example.json # 运行时模式与状态机控制模板
├── start-background.vbs         # VBS 脚本静默启动器
├── tsconfig.json                # TypeScript 编译选项
├── prompts/
│   └── reply-system.txt         # AI 活人感回复系统提示词模板
├── scripts/
│   ├── build.js                 # TypeScript 编译构建脚本
│   ├── package.js               # Windows 可执行程序打包脚本
│   └── login.js                 # 交互式 Steam 登录脚本
├── src/
│   ├── index.ts                 # 主程序入口与 CLI 调度器
│   ├── launcher.cs              # 原生 Windows C# 无黑框静默启动器源码
│   ├── ai/                      # DeepSeek/兼容客户端、双模型分层路由 tieredAiRouter、短语自学习器
│   ├── config/                  # 配置加载、类型校验与运行时控制状态机
│   ├── db/                      # SQLite 数据库引擎与 Repositories 仓储层
│   ├── reply/                   # 问候策略、活人感上下文 humanContextBuilder、三合一称呼拟定、视觉库
│   ├── rules/                   # 分类器、Spam 过滤器、字符画与审核探测器
│   ├── scheduler/               # 任务调度器、延迟队列、频控器、熔断器
│   ├── server/                  # 轻量 HTTP 控制服务器（含防缓存头）与 RESTful API 路由
│   ├── steam/                   # 纯 HTTP 客户端、浏览器回退、会话生命周期、发信传输与反查
│   ├── ui/                      # 极简现代化深色 Web 仪表盘源码 (HTML/CSS/JS)
│   └── utils/                   # 诊断日志、服务注册、单实例互斥锁、路径解析
├── templates/
│   ├── blacklist.example.json   # 初始黑名单规则模板
│   ├── favorites.example.json   # 初始特别关注好友模板
│   ├── phrases.json             # 初始高频互暖短语知识库
│   ├── reply-templates.json     # 分类问候与夸奖模板库
│   └── visual-replies/          # 视觉字符艺术分类库 (ASCII/Braille/Emoji/Kaomoji/Steam)
└── tests/
    ├── runAllTests.js           # 自动化测试总运行器
    └── unit/                    # 36 个核心架构自动化单元测试套件
```

---

## 15. 测试与稳定性保证

本项目坚持高质量交付，所有核心架构、状态机流转与边界安全均由自动化测试套件覆盖：

```powershell
node tests/runAllTests.js
```

```text
====================================================
Summary: 36/36 test suites PASSED
====================================================
[PASS] Suite 1:  Local Classifier & Rule Heuristics
...
[PASS] Suite 31: Poll Decoupling, Incremental Catch-up & Diagnostics
[PASS] Suite 32: Long-Run Stability, Timeout Guards & Recovery
[PASS] Suite 33: V2.0 Overhaul Acceptance (Security, Pure HTTP, AI Guard & Rules)
[PASS] Suite 34: Profile-Wall Nickname Inference & Refactored Web UI
[PASS] Suite 35: V2.2 Artwork Redirect, Monitored Boards & Dormant Recall Outreach
[PASS] Suite 36: V2.3 Linux Server, Auth, Notifications, Trends, Backup & Revisit
```

---

## 16. 常见问题 (FAQ)

- **使用自动回复机器人会导致 Steam 封号吗？**  
  本工具仅操作公开的个人主页/作品板留言接口，不碰触钱包、交易、库存或 API Key；同时内置随机拟人延迟、小时/日发信硬上限、五层防重发与熔断保护。建议保持合理的频率上限（如每小时 8~10 条、每日 40~50 条）。
- **没有付费 DeepSeek API 也能用吗？怎么搭配最划算？**  
  完全可以。可以选择 `LOCAL_ONLY` 纯本地 0 Token 运行，也可以接入免费的硅基流动 `Qwen/Qwen3-8B` 作为主力；如果手里还有少量 DeepSeek 余额，建议填入 `FALLBACK_AI_API_KEY` 并开启 `smart_tier` 智能分层——日常短评免费跑，老友/长评/称呼分析自动调用 DeepSeek 兜底升级。
- **1 核 1G 的低配 Linux VPS 能长期挂机吗？**  
  可以。V2.3+ 默认启用纯 HTTP 轻引擎（无需 Chromium），常驻内存仅约 **40~60 MB**，CPU 平时几乎为 0%，并支持直接 `docker compose up -d` 或 `systemd` 部署。
- **怎么安全地把 WebUI 挂到公网域名上访问？**  
  设置 `WEB_UI_PASSWORD` 强密码并在 `WEB_UI_ALLOWED_HOSTS` 中填入你的域名，配合 Caddy / Nginx 反代与 Cloudflare HTTPS；静态资源已返回 `Cache-Control: no-store, private`，避免 CDN 缓存旧前端导致配置显示异常。

---

## 17. 隐私与安全注意事项

1. **绝对不收集、不上报任何敏感数据**：本程序除直接与 Steam Community 网页端（进行留言板读写）及 DeepSeek API（生成回复文本）通信外，**不存在任何第三方服务器通信、遥测或后门**。
2. **账号与资产绝对安全**：
   - 登录过程使用 Playwright 启动 Chromium 访问 Steam Community 官方网页登录页面完成，账号密码直接提交至 Steam，本程序不截获、不保存、不上报您的凭证；
   - 本程序不具备任何涉及 Steam 钱包、交易报价、API Key 或饰品库存的权限与功能，所有逻辑仅限于公开社区主页留言板。
3. **数据完全归用户本地所有**：所有的运行数据（SQLite 数据库、Cookie 会话、短语库、日志）全部保存在用户本地的 `data/` 目录中，随时可由用户备份或彻底销毁。

---

## 18. 更新日志 (Changelog)

### v2.4.0 (最新更新)
- **双模型智能分层与双向自动容灾 (`TieredAiRouter`)**：支持免费主力模型（如 SiliconFlow `Qwen/Qwen3-8B`）+ 高阶旗舰模型（如 DeepSeek 官方 `deepseek-chat`）组合；提供 `smart_tier` / `fallback_only` / `primary_flagship` 三种策略，老友/星标/长评/提问/称呼分析自动升级，单侧故障自动无缝切换。
- **「活人感」上下文记忆引擎 (`humanContextBuilder`)**：注入最近 3–4 轮对话记忆、关系层级与真实距上次天数、24h 缓存的好友最近/在玩游戏、近 8 条回复防复读窗口、时段氛围与随机微风格，以及可选的自有 Steam 原生表情池。
- **三合一 AI 老友称呼拟定**：默认触发门槛降至互动 ≥2 次，综合「主页访客留言 + 个人简介 Bio + 显示昵称」并加强防幻觉校验；已知老友回复自动自然带入称呼，且保留多行字符画缩进。
- **点阵画识别与视觉素材库全面重绘**：修复盲文空白 + Emoji 心形/拼图误判，升级全部 5 类默认字符画库；`Qwen3/3.5` 默认关闭冗余思考链并过滤 `<think>` 标签。
- **WebUI 防脏缓存与密钥状态徽章**：静态资源返回 `Cache-Control: no-store, no-cache, must-revalidate, private` + 版本号查询参数，彻底避免 Cloudflare 等 CDN 缓存旧版 `app.js`；主/备 API Key 标题旁新增脱敏 `已配置` 状态徽章。
- **双语文档与 GitHub 检索优化**：新增完整英文文档 [README.en.md](README.en.md)，升级动态徽章、FAQ、配置说明与 `package.json` 关键词。

### v2.3.0
- **Linux 服务器 / Docker 多架构挂机支持**：新增官方 GHCR 多架构镜像（`linux/amd64`、`linux/arm64`）、`systemd` 服务模板与纯 HTTP 轻引擎（常驻内存约 40~60 MB），支持手机 Steam 扫码登录。
- **远程安全访问与运维增强**：强制非本机绑定密码鉴权、反向代理 `Host` 白名单、Webhook / Telegram / Bark 告警与日报、回复趋势图表与数据热备份导出，修复 Steam HTTP 评论作者名解析及扫码登录弹窗重复提示。

### v2.2.0
- **禁评主页自动跳转作品板**：当好友关闭个人主页评论时，自动识别其置顶自留/简介中的艺术作品或截图链接并校验归属后回踩留言。
- **多作品/截图留言板监控 & 久未光顾老友召回**：支持同时监控多个自定义作品板，以及一键筛选久未互动老友并错峰安全问候。

### v2.0.0
- **安全与纯 HTTP 架构重构**：引入 `steam-session` 纯 HTTP 轻引擎、五层防重发幂等与 SQLite 仓储加固，全面重构深色 WebUI，新增好友主页称呼拟定（V2.1）及安全审计脚本。

### v1.0.3
- **内置 Clash 订阅一键加速（嵌入式 Mihomo 内核）**：Web UI 新增「Clash 订阅加速」卡片，支持直接粘贴 Clash / Mihomo 订阅链接或原始节点内容（YAML / Base64 / URI），一键解析节点、测速优选、切换节点与后台开关，仅代理机器人内置浏览器，不影响宿主机全局网络；同时保留内置轻量 Steam 加速（IPv6/IPv4 双栈直连）与手动 `PROXY_SERVER` 选项。
- **官方 `/comment/Profile/render/` 即时核验与空 DOM 防误重发**：发信后优先通过同源 `XMLHttpRequest` 查询 Steam 官方留言渲染接口秒级核验，并对整页 HTML 返回空/异常 DOM 严格标记 `VERIFY_FAILED` 而非 `NOT_FOUND`，彻底杜绝高流量主页或代理 HTML 波动下的误判 `FAILED` 与重复回复。
- **HTTP 406 兼容回退、地区受限精准分类与 CDN 超时自愈**：新增 `minimal_fetch` / 原生表单回退、Steam 地区受限（`REGION_BLOCKED`）显式分类（不再误触网络熔断或死循环）、慢速 CDN 超时快速 HTML 会话恢复，以及 Web UI 侧边栏与文档仓库链接更新至 `ShawnAtDusk/SteamAIReplyBot`。
- **长稳运行、浏览器会话与内存泄漏根治**：增加 Playwright 上下文并发互斥锁（`inFlightGetContext` / `inFlightReset` / `inFlightClose`）、活动页面防误杀保护、Target closed/CDN 资源阻塞降级自动重试，以及启动阶段非阻塞异步恢复，彻底避免长挂机内存增长或静默停发问题。
- **登录态同步与 Web 控制面板增强**：修复未真正获取会话结果时误判在线的漏洞与登录完成后会话刷新延迟；任务队列页新增「立即扫描留言」「刷新队列」及「最近抓取留言」视图，支持一键恢复 `DISABLED` 状态。
- **现代 Steam 留言文化与素材重构**：全面更新提示词（`prompts/reply-system.txt`）、本地模板与视觉素材库（`templates/`），移除陈旧文案，替换为贴合现代 Steam 个人主页社区氛围的互动表达与字符画。
- **Poll 与 Recovery 完全解耦 + 增量追赶**：解决 Recovery 阻塞 Monitor Poll 轮询的问题，支持 `lastSeenCommentId` 增量分页追赶、发送失败精细分类安全重试、`UNCERTAIN` 多因子核验保护，以及启动器隐形打包升级。

### v1.0.2
- **Browser lifecycle recovery**: 增加 Browser Profile 启动前健康检查，自动检测并安全清理孤立 `SingletonLock` / `lockfile` 残留，智能识别活跃 Edge 进程；Playwright 启动失败增加 3 级弹性退避重试（5s / 10s / 30s）。
- **Windows autostart stability improvements**: Windows 开机自启任务计划默认由 `ONSTART`（Session 0）全面优化为 `ONLOGON`（用户登录后以桌面会话运行），并加入 30 秒开机环境沉降等待窗口，彻底解决系统早期引导时 Edge `exitCode=1002` 问题。
- **Graceful shutdown support**: Web 控制面板顶部全新增加「退出程序」交互按钮，支持由前端通过 `POST /api/bot/exit` 优雅注销调度器、关闭浏览器内核、释放实例互斥锁与数据连接并完全退出进程。
- **Queue diagnostics improvements**: 持续优化控制台运行诊断输出，结构化输出 `[BROWSER_BOOT_CHECK]` 诊断指标，增强熔断状态与队列最老任务追踪展示。

---

## 19. 开源协议

本项目基于 [MIT License](LICENSE) 授权开源，欢迎提交 Issue 与 Pull Request 共同改进！
