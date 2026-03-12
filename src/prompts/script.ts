import {
  GroupedStageResult,
  NarrativeStructureStageResult,
  PreprocessedReleaseData,
  SummaryStageResult,
} from "../types/processing.js";

export const SCRIPT_SYSTEM_PROMPT =
  "你是一位专业中文科技播客编剧，擅长把结构化技术信息写成自然、准确、有节奏的主持人/嘉宾对话。请严格输出 JSON。";

export function buildScriptPrompt(
  input: PreprocessedReleaseData,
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

  const sourceItemsById = new Map(input.items.map((item) => [item.id, item]));

  const truncate = (text: string, maxLength = 240): string =>
    text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;

  // 只保留被引用的 Summary 条目，但保留更完整的官方来源信息，帮助脚本更贴近 release note
  const relevantItems = summaries.items
    .filter((item) => referencedIds.has(item.id))
    .map((item) => {
      const sourceItem = sourceItemsById.get(item.id);
      return {
        id: item.id,
        headline: item.headline,
        summary: truncate(item.summary || ""),
        userImpact: truncate(item.userImpact || ""),
        technicalHighlights: item.technicalHighlights,
        category: item.category,
        changeType: item.changeType,
        breakingChange: item.breakingChange,
        priorityScore: item.priorityScore,
        releaseSection: sourceItem?.releaseSection || "unknown",
        sourceType: sourceItem?.sourceType || "unknown",
        releaseNoteText: truncate(
          sourceItem?.sourceReferences.releaseNoteText || "",
          280,
        ),
        relatedPRs: sourceItem?.sourceReferences.relatedPRs || [],
        relatedIssues: sourceItem?.sourceReferences.relatedIssues || [],
      };
    });

  // 精简 Grouped 数据，同时保留 highlights/narrativeGoal 方便写作时把握主题意图
  const simplifiedGroups = grouped.groups.map((group) => ({
    title: group.title,
    theme: group.theme,
    priority: group.priorityScore,
    itemIds: group.itemIds,
    highlights: group.highlights,
    narrativeGoal: group.narrativeGoal,
  }));

  return `
请根据现有的摘要、主题分组和叙事结构，生成最终的播客脚本。

# Release 信息
- 项目: ${repository}
- 版本: ${version}

# 相关条目（仅包含结构中引用的 ${relevantItems.length} 条）
${JSON.stringify(relevantItems, null, 2)}

# 主题分组（精简版）
${JSON.stringify(simplifiedGroups, null, 2)}

# 叙事结构（精简版）
${JSON.stringify({
  storyArc: structure.storyArc,
  hook: structure.hook,
  closing: structure.closing,
  segments: structure.segments.map((seg) => ({
    id: seg.id,
    type: seg.type,
    speaker: seg.speaker,
    topicId: seg.topicId,
    title: seg.title,
    objective: seg.objective,
    itemIds: seg.itemIds,
    keyPoints: seg.keyPoints,
    emphasis: seg.emphasis,
  })),
}, null, 2)}

# 写作要求
1. 使用自然、口语化的中文对话。主持人提问转场，嘉宾解释技术细节。
2. 将信息组织成叙事，不要逐条念 PR。重点突出 breaking changes 和高优先级主题。
3. 每个 segment 控制在适合 TTS 的长度。重要变更（优先级≥75）讲 30-60 秒，一般变更（50-75）讲 15-30 秒，次要变更（<50）讲 5-15 秒。
4. 讲解时优先依据 \`releaseNoteText\` 和 \`userImpact\` 来表达“官方这条更新到底想强调什么”，避免被零散实现细节带偏。
5. \`relatedPRs\` 和 \`relatedIssues\` 必须输出为数字数组，例如 \`[35094, 39241]\`，不要输出 \`"pr-35094"\` 这种字符串。

# 停顿规则
intro/outro 段尾 pauseAfter=600；topic 默认 pauseBefore=900, pauseAfter=700；qa 默认 pauseBefore=0, pauseAfter=500。

# 输出格式
严格输出 JSON：
{
  "metadata": { "title": "${repository.split("/").pop() || repository} ${version} 更新解读", "description": "一句话重点", "duration": 480, "generatedAt": "ISO时间" },
  "segments": [
    { "type": "intro|topic|qa|outro", "speaker": "host|guest", "text": "脚本", "timing": { "pauseBefore": 0, "pauseAfter": 600, "emphasis": [] }, "metadata": { "category": "主题", "relatedPRs": [], "relatedIssues": [] } }
  ]
}
`.trim();
}
