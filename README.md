# Podcast Generator

自动化播客生成系统，将技术内容（GitHub Release Note、文章等）转换为自然的播客音频。

## 功能特性

- 🎯 自动采集 GitHub Release Note 及关联 PR/Issue 的完整上下文
- 🧠 智能过滤和聚类，突出新功能和重要修复
- 🎙️ 生成问答式播客脚本，符合对话节奏
- 🔊 输出高质量音频，包含合理的停顿和语调

## 架构设计

三阶段流水线：

```
输入源 → [阶段1: 数据采集] → 原始数据 → [阶段2: 内容加工] → 播客脚本 → [阶段3: TTS转换] → 音频文件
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
pnpm dev config set tts.apiKey <your-tts-key>
```

## 使用方法

### 分阶段执行

```bash
# 阶段1: 采集数据
pnpm dev fetch github-release openclaw/openclaw v2026.3.8

# 阶段2: 加工内容
pnpm dev process data/raw/openclaw-v2026.3.8.json

# 阶段3: 合成音频
pnpm dev synthesize data/scripts/openclaw-v2026.3.8-script.json
```

### 一键生成

```bash
pnpm dev generate github-release openclaw/openclaw v2026.3.8
```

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
│   ├── processors/       # 内容加工层
│   ├── synthesizers/     # TTS 转换层
│   ├── types/            # 类型定义
│   └── utils/            # 工具函数
├── data/                 # 数据目录
│   ├── raw/              # 原始数据
│   ├── scripts/          # 播客脚本
│   └── audio/            # 音频文件
└── config/               # 配置文件
```

## License

MIT
