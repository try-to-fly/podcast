import { GroupedStageResult, SummaryStageResult } from "../types/processing.js";

export const STRUCTURE_SYSTEM_PROMPT =
  "你是一位科技播客总编导，擅长把技术更新组织成有起承转合的播客结构。请严格输出 JSON。";

export function buildStructurePrompt(
  repository: string,
  version: string,
  grouped: GroupedStageResult,
  summaries: SummaryStageResult,
): string {
  return `
请基于主题分组结果，为这一期技术播客设计叙事结构。

# Release 信息
- 项目: ${repository}
- 版本: ${version}

# 主题分组
${JSON.stringify(grouped.groups, null, 2)}

# 摘要条目
${JSON.stringify(summaries.items, null, 2)}

# 任务
1. 设计清晰的 storyArc，确保顺序从“版本总览”到“重点变化”再到“结论/展望”。
2. 必须包含 intro 和 outro。
3. 对每个主题至少生成一组 topic + qa 段落。
4. keyPoints 使用短句，强调该段必须讲到的信息。
5. itemIds 只能引用输入里的条目 id。

# 输出格式
返回 JSON 对象：
{
  "storyArc": "整体叙事主线",
  "hook": "开场钩子",
  "closing": "结尾收束",
  "segments": [
    {
      "id": "intro-1",
      "type": "intro",
      "speaker": "host",
      "title": "开场",
      "objective": "快速告诉听众本期为什么值得听",
      "itemIds": [],
      "keyPoints": ["点1", "点2"],
      "emphasis": ["关键词"]
    },
    {
      "id": "topic-1",
      "type": "topic",
      "speaker": "host",
      "topicId": "topic-1",
      "title": "主持人抛出的问题",
      "objective": "引出主题",
      "itemIds": ["pr-123"],
      "keyPoints": ["点1", "点2"]
    },
    {
      "id": "qa-1",
      "type": "qa",
      "speaker": "guest",
      "topicId": "topic-1",
      "title": "嘉宾回答",
      "objective": "解释价值与技术背景",
      "itemIds": ["pr-123", "issue-99"],
      "keyPoints": ["点1", "点2"]
    }
  ]
}
`.trim();
}
