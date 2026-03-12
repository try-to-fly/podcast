# Podcast Generator

自动化播客生成系统，将技术内容（GitHub Release Note、文章等）转换为自然的播客音频。

## 功能特性

- 🎯 自动采集 GitHub Release Note 及关联 PR/Issue 的完整上下文
- 🧠 智能过滤和聚类，突出新功能和重要修复
- 🎙️ 生成问答式播客脚本，符合对话节奏
- 🔊 使用 Edge TTS 输出双人播客音频，包含合理的停顿和语调

## 架构设计

增强后的流水线：

```
输入源
  → [阶段1: 数据采集] → data/{prefix}/raw.json
  → [阶段1.5: 数据预处理] → data/{prefix}/preprocessed.json
  → [阶段2: 多阶段 LLM 加工]
      → 摘要 data/{prefix}/summary.json
      → 分组 data/{prefix}/grouped.json
      → 结构 data/{prefix}/structure.json
      → 脚本 data/{prefix}/script.json
  → [阶段3: TTS 转换] → data/{prefix}/audio.mp3
```

## 数据目录结构

数据按期号组织，每一期有独立的目录：

```
data/
├── openclaw-v2026.3.8/          # 期号目录（{repo}-{version}）
│   ├── raw.json                 # 原始数据
│   ├── preprocessed.json        # 预处理结果
│   ├── summary.json             # 摘要
│   ├── grouped.json             # 分组
│   ├── structure.json           # 结构
│   ├── script.json              # 脚本
│   ├── audio.mp3                # 最终音频
│   └── temp/                    # 临时文件（自动清理）
└── cache/                       # 全局缓存（跨期共享）
    └── tts/                     # TTS 音频片段缓存
        └── {hash}.mp3
```

## 安装

```bash
pnpm install
```

## 配置

```bash
# 初始化配置
pnpm dev config init

# 设置 API 密钥
pnpm dev config set llm.apiKey <your-openai-key>

# 设置 LLM 模型
pnpm dev config set llm.model gpt-5.2

# 如需走代理（可选）
pnpm dev config set tts.proxy http://127.0.0.1:7890

# 配置最终音频的欢迎语和结束语（可选）
pnpm dev config set audio.transition.introText 欢迎收听本期节目，我们先用一分钟进入状态。
pnpm dev config set audio.transition.outroText 以上就是本期内容，感谢你的收听，我们下期再见。
```

如果要使用 `gpt-4-turbo-preview`，需要显式写入配置：

```bash
pnpm dev config set llm.model gpt-4-turbo-preview
```

默认 TTS 音色为“女主持提问 + 男嘉宾回答”：

- `host`: `zh-CN-XiaoxiaoNeural`
- `guest`: `zh-CN-YunxiNeural`

最终音频支持在正文前后额外插入过渡语：

- `audio.transition.introText`: 正文开始前的欢迎语
- `audio.transition.outroText`: 正文结束后的收尾语

## 使用方法

### 分阶段执行

```bash
# 阶段1: 采集数据
pnpm dev fetch github-release openclaw/openclaw v2026.3.8

# 阶段1.5: 预处理原始数据
pnpm dev process preprocess openclaw/openclaw v2026.3.8

# 阶段2: 多阶段 LLM 生成脚本
pnpm dev process generate-script openclaw/openclaw v2026.3.8

# 如果只想重跑后半段，可强制指定阶段
pnpm dev process generate-script openclaw/openclaw v2026.3.8 --force structure

# 如需完全跳过缓存
pnpm dev process generate-script openclaw/openclaw v2026.3.8 --no-cache

# 可调 LLM 并发与重试（默认并发 3，总尝试 3 次；并发仅摘要阶段生效）
pnpm dev process generate-script openclaw/openclaw v2026.3.8 --concurrency 3 --retries 3

# 阶段3: 合成音频
pnpm dev synthesize data/scripts/openclaw-v2026.3.8-script.json

# 默认启用 TTS 片段缓存（支持断点续跑），缓存目录: data/cache/tts
# 如需禁用缓存（每次都重新合成）
pnpm dev synthesize data/scripts/openclaw-v2026.3.8-script.json --no-tts-cache
# 如需强制重合成并覆盖缓存
pnpm dev synthesize data/scripts/openclaw-v2026.3.8-script.json --force-tts
```

说明：

- 阶段 2 的 `summary`、`grouped`、`structure`、`script` 都会在完成后立即写盘
- 再次运行时会自动复用缓存；如果 prompt 或输入变化，缓存会自动失效
- `--force summary|grouped|structure|script` 会从指定阶段开始重跑，并级联重跑下游阶段

### 一键生成

```bash
pnpm dev generate github-release openclaw/openclaw v2026.3.8

# 与 process generate-script 使用同一组 LLM 阶段配置
pnpm dev generate github-release openclaw/openclaw v2026.3.8 --concurrency 3 --retries 3
```

说明：

- `generate github-release` 与 `process generate-script` 默认共用同一组阶段产物文件：`summary.json`、`grouped.json`、`structure.json`、`script.json`
- 因此可以先分阶段执行，再切回一键执行继续复用已有阶段结果

## 依赖要求

- Node.js 18+
- FFmpeg（用于音频处理）
- GitHub CLI（用于数据采集）

## 项目结构

```
podcast/
├── src/
│   ├── cli/              # CLI 入口和命令
│   ├── fetchers/         # 数据采集层
│   ├── processors/       # LLM 客户端等底层处理组件
│   ├── prompts/          # 多阶段 LLM Prompt
│   ├── services/         # 预处理与 LLM 管道服务
│   ├── synthesizers/     # TTS 转换层
│   ├── types/            # 类型定义
│   └── utils/            # 工具函数
├── data/                 # 数据目录
│   ├── raw/              # 原始数据
│   ├── preprocessed/     # 预处理结果
│   ├── processed/        # 摘要/分组/结构等中间产物
│   ├── scripts/          # 播客脚本
│   └── audio/            # 音频文件
└── config/               # 配置文件
```

## License

MIT
