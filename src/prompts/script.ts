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

  // 只保留被引用的 Summary 条目，并压缩内容
  const relevantSummaries = summaries.items
    .filter(item => referencedIds.has(item.id))
    .map(item => {
      // 使用 summary 字段（而非 content）
      const summaryText = item.summary || "";
      return {
        id: item.id,
        headline: item.headline,
        // 截断过长的 summary，保留前 200 字符
        summary: summaryText.length > 200
          ? summaryText.substring(0, 200) + "..."
          : summaryText,
      };
    });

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

# 叙事结构（精简版）
${JSON.stringify({
  storyArc: structure.storyArc,
  hook: structure.hook,
  closing: structure.closing,
  segments: structure.segments.map(seg => ({
    title: seg.title,
    groupIds: seg.groupIds,
    itemIds: seg.itemIds,
    narrativeAngle: seg.narrativeAngle,
  })),
}, null, 2)}

# 写作要求
1. 使用自然、口语化的中文对话。主持人提问转场，嘉宾解释技术细节。
2. 将信息组织成叙事，不要逐条念 PR。重点突出 breaking changes 和高优先级主题。
3. 每个 segment 控制在适合 TTS 的长度。重要变更（优先级≥75）讲 30-60 秒，一般变更（50-75）讲 15-30 秒，次要变更（<50）讲 5-15 秒。

# 停顿规则
intro/outro 段尾 pauseAfter=600；topic 默认 pauseBefore=900, pauseAfter=700；qa 默认 pauseBefore=0, pauseAfter=500。

# 输出格式
严格输出 JSON：
{
  "metadata": { "title": "${repository.split("/").pop() || repository} ${version} 更新解读", "description": "一句话重点", "generatedAt": "ISO时间" },
  "segments": [
    { "type": "intro|topic|qa|outro", "speaker": "host|guest", "text": "脚本", "timing": { "pauseBefore": 0, "pauseAfter": 600, "emphasis": [] }, "metadata": { "category": "主题", "relatedPRs": [], "relatedIssues": [] } }
  ]
}
`.trim();
}
