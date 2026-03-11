import { SummaryStageItem } from "../types/processing.js";

export const GROUPING_SYSTEM_PROMPT =
  "你是一位内容策划编辑，擅长从技术更新中提炼主题，并为播客设计清晰的内容分组。请严格输出 JSON。";

export function buildGroupingPrompt(
  repository: string,
  version: string,
  items: SummaryStageItem[],
): string {
  return `
请根据摘要结果，把相关变更聚合成适合播客讲述的主题组。

# Release 信息
- 项目: ${repository}
- 版本: ${version}

# 摘要条目
${JSON.stringify(items, null, 2)}

# 任务
1. 根据内容的自然主题边界进行分组，不限制分组数量。每个主题应该包含逻辑相关的条目。
2. 优先目标是最大化覆盖率，尽可能包含所有有价值的条目。目标是包含至少 90% 的输入条目。
3. 同一主题下的条目应当在用户价值或技术上下文上明显相关。
4. 优先把高 priorityScore 或 breakingChange 条目纳入前面的主题。
5. 如果某些条目难以归类到现有主题，可以创建"其他更新"类的分组，确保不遗漏重要内容。
6. highlights 用短句列出播客里应点到的亮点。
7. narrativeGoal 说明这个主题在播客中的作用，例如"建立版本亮点""解释兼容性风险"。

# 输出格式
返回 JSON 对象：
{
  "groups": [
    {
      "id": "topic-1",
      "title": "主题标题",
      "theme": "一句话概括主题",
      "rationale": "为什么这些条目应该归为一组",
      "priorityScore": 88,
      "itemIds": ["pr-123", "issue-99"],
      "highlights": ["亮点1", "亮点2"],
      "narrativeGoal": "该主题在播客中的叙事作用"
    }
  ]
}
`.trim();
}
