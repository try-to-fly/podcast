// LLM Prompt 模板

import { RawReleaseData } from '../../types/raw-data.js';
import { PodcastScript } from '../../types/podcast-script.js';

export function buildScriptGenerationPrompt(data: RawReleaseData): string {
  const { metadata, releaseNote, details } = data;

  // 构建条目列表
  const items = [
    ...releaseNote.categories.changes,
    ...releaseNote.categories.breaking,
    ...releaseNote.categories.fixes
  ];

  // 构建详情摘要
  const detailsSummary = Object.entries(details).map(([key, detail]) => {
    if (detail.type === 'pr') {
      return `PR #${detail.number}: ${detail.title}\n  标签: ${detail.labels.join(', ')}\n  描述: ${detail.body.substring(0, 200)}...`;
    } else {
      return `Issue #${detail.number}: ${detail.title}\n  标签: ${detail.labels.join(', ')}\n  描述: ${detail.body.substring(0, 200)}...`;
    }
  }).join('\n\n');

  return `
你是一位播客编剧，需要将技术 Release Note 转换为自然的对话脚本。

# 输入数据

## Release 信息
- 项目: ${metadata.repository}
- 版本: ${metadata.version}
- 发布时间: ${metadata.publishedAt}

## Release Note 条目（共 ${items.length} 条）
${items.map(item => `- ${item.text}`).join('\n')}

## PR/Issue 详情
${detailsSummary}

# 任务要求

## 1. 过滤规则
移除以下类型的条目：
- 依赖包更新（如 "chore(deps): bump xxx"）
- CI/CD 配置调整（如 ".github/workflows"）
- 文档修正（typo、格式调整）
- 测试代码调整（仅测试文件修改）
- 构建配置调整（webpack、vite 等配置）

## 2. 聚类规则
按功能域分组，合并相关条目：
- 根据分类前缀（CLI/、macOS/、Telegram/ 等）
- 根据 labels（如 channel: telegram）
- 语义相似的功能合并为一个主题

## 3. 脚本生成规则

### 结构
1. **开场**（intro）：主持人介绍本期 Release 版本和核心亮点（2-3 句话）
2. **主体**（topic + qa）：每个主题一组问答
   - 主持人提问（topic）："本期 XXX 有哪些改进？"
   - 嘉宾回答（qa）：逐一讲解，包含问题背景和解决方案
3. **结尾**（outro）：主持人总结和展望（1-2 句话）

### 语言风格
- 使用自然的口语化表达，避免生硬的技术术语堆砌
- 主持人：好奇、引导性的提问
- 嘉宾：专业但易懂的解释，适当使用类比
- 避免过长的句子，保持节奏感

### 停顿规则
- 句子结束：pauseAfter = 300ms
- 段落结束：pauseAfter = 600ms
- 话题切换：pauseBefore = 1000ms
- 问答间隔：pauseBefore = 800ms

## 4. 输出格式

请严格按照以下 TypeScript 接口输出 JSON：

\`\`\`typescript
interface PodcastScript {
  metadata: {
    title: string;           // 如 "OpenClaw v2026.3.8 更新解读"
    description: string;     // 简短描述（1-2 句话）
    duration: number;        // 预估时长（秒）
    generatedAt: string;     // ISO 8601 格式
  };
  segments: Segment[];
}

interface Segment {
  type: 'intro' | 'topic' | 'qa' | 'outro';
  speaker: 'host' | 'guest';
  text: string;
  timing: {
    pauseBefore: number;
    pauseAfter: number;
    emphasis?: string[];     // 需要强调的词（可选）
  };
  metadata?: {
    relatedPRs?: number[];
    relatedIssues?: number[];
    category?: string;
  };
}
\`\`\`

# 示例输出

\`\`\`json
{
  "metadata": {
    "title": "OpenClaw v2026.3.8 更新解读",
    "description": "本期重点介绍 Telegram 功能改进和 CLI 增强",
    "duration": 180,
    "generatedAt": "2026-03-10T12:00:00Z"
  },
  "segments": [
    {
      "type": "intro",
      "speaker": "host",
      "text": "大家好，欢迎收听本期播客。今天我们来聊聊 OpenClaw 的 v2026.3.8 版本，这个版本主要带来了 Telegram 功能的重大改进和 CLI 工具的增强。",
      "timing": { "pauseBefore": 0, "pauseAfter": 600 }
    },
    {
      "type": "topic",
      "speaker": "host",
      "text": "首先，我注意到这个版本对 Telegram 做了不少改进，能详细说说吗？",
      "timing": { "pauseBefore": 1000, "pauseAfter": 800 },
      "metadata": { "category": "Telegram" }
    },
    {
      "type": "qa",
      "speaker": "guest",
      "text": "是的，这次主要解决了两个问题。第一个是 DM 路由的优化，之前用户在私聊时可能会遇到消息无法正确路由的情况。第二个是流式传输的改进，现在支持实时推送长消息，用户体验更流畅了。",
      "timing": { "pauseBefore": 0, "pauseAfter": 600 },
      "metadata": { "relatedPRs": [123, 124], "category": "Telegram" }
    }
  ]
}
\`\`\`

请开始生成播客脚本。
`.trim();
}

export function buildFilterPrompt(items: string[]): string {
  return `
请分析以下 Release Note 条目，判断哪些是工程性更新（应该过滤掉），哪些是用户关心的功能/修复（应该保留）。

# 条目列表
${items.map((item, i) => `${i + 1}. ${item}`).join('\n')}

# 过滤规则
移除以下类型：
- 依赖包更新
- CI/CD 配置
- 文档修正
- 测试代码调整
- 构建配置

# 输出格式
返回 JSON 数组，包含应该保留的条目索引（从 1 开始）：
\`\`\`json
[1, 3, 5, 7]
\`\`\`
`.trim();
}
