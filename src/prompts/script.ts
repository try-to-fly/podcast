import {
  GroupedStageResult,
  NarrativeStructureStageResult,
  SummaryStageResult,
} from "../types/processing.js";

export const SCRIPT_SYSTEM_PROMPT =
  "你是一位专业中文科技播客编剧，擅长把结构化技术信息写成自然、准确、有节奏的主持人/嘉宾对话。请严格输出 JSON。";

export function buildScriptPrompt(
  repository: string,
  version: string,
  summaries: SummaryStageResult,
  grouped: GroupedStageResult,
  structure: NarrativeStructureStageResult,
): string {
  // 收集 Structure 中实际引用的所有条目 ID
  const referencedIds = new Set<string>();
  for (const segment of structure.segments) {
    if (segment.itemIds) {
      for (const itemId of segment.itemIds) {
        referencedIds.add(itemId);
      }
    }
  }

  // 只保留被引用的 Summary 条目
  const relevantSummaries = summaries.items.filter(item =>
    referencedIds.has(item.id)
  );

  // 精简 Grouped 数据，移除冗余字段
  const simplifiedGroups = grouped.groups.map(group => ({
    title: group.title,
    category: group.theme,  // 使用 theme 作为 category
    priority: group.priorityScore,
    itemIds: group.itemIds,  // 保留 ID 引用
  }));

  return `
请根据现有的摘要、主题分组和叙事结构，生成最终的播客脚本。

# Release 信息
- 项目: ${repository}
- 版本: ${version}

# 相关摘要（仅包含结构中引用的 ${relevantSummaries.length} 条）
${JSON.stringify(relevantSummaries, null, 2)}

# 主题分组（精简版）
${JSON.stringify(simplifiedGroups, null, 2)}

# 叙事结构
${JSON.stringify({
  storyArc: structure.storyArc,
  hook: structure.hook,
  closing: structure.closing,
  segments: structure.segments,
}, null, 2)}

# 写作要求
1. 全文使用自然、流畅、口语化的中文。
2. 主持人负责提问和转场；嘉宾负责解释原因、影响和技术亮点。
3. 不要逐条照念 PR 标题，要把信息组织成听众能理解的叙事。
4. 对 breaking changes、高优先级主题要明确点出来。
5. 每个 segment 的 text 控制在适合 TTS 播报的长度，避免过长长句。

# 播客长度指导原则
- 每个重要变更（priorityScore ≥ 75）至少讲解 30-60 秒
- 每个一般变更（priorityScore 50-75）讲解 15-30 秒
- 每个次要变更（priorityScore < 50）讲解 5-15 秒
- 不要为了凑时长而重复或注水
- 不要为了压缩时长而省略关键细节
- 最终时长由内容自然决定，预计范围：3-15 分钟

# 停顿规则
- intro/outro 的段尾 pauseAfter 建议 600
- topic 默认 pauseBefore 900, pauseAfter 700
- qa 默认 pauseBefore 0, pauseAfter 500
- 主题切换时可提高 pauseBefore

# 输出格式
请严格输出如下 JSON：
{
  "metadata": {
    "title": "${repository.split("/").pop() || repository} ${version} 更新解读",
    "description": "一句话说明本期重点",
    "generatedAt": "ISO 时间"
  },
  "segments": [
    {
      "type": "intro",
      "speaker": "host",
      "text": "脚本文案",
      "timing": {
        "pauseBefore": 0,
        "pauseAfter": 600,
        "emphasis": ["可选"]
      },
      "metadata": {
        "category": "主题名",
        "relatedPRs": [123],
        "relatedIssues": [99]
      }
    }
  ]
}
`.trim();
}
