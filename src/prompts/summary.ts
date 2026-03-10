import { PreprocessedReleaseItem } from "../types/processing.js";

export const SUMMARY_SYSTEM_PROMPT =
  "你是一位技术编辑，擅长把 GitHub Release 变更整理成简洁、准确、可播报的摘要。请严格输出 JSON，不要附带解释。";

export function buildSummaryPrompt(
  repository: string,
  version: string,
  items: PreprocessedReleaseItem[],
): string {
  return `
请基于下面的预处理结果，为每条变更生成适合播客策划阶段使用的摘要。

# Release 信息
- 项目: ${repository}
- 版本: ${version}
- 条目数: ${items.length}

# 输入条目
${JSON.stringify(
  items.map((item) => ({
    id: item.id,
    title: item.title,
    summary: item.summary,
    category: item.category,
    changeType: item.changeType,
    breakingChange: item.breakingChange,
    priorityScore: item.priorityScore,
    keywords: item.keywords,
    labels: item.labels,
    sourceReferences: item.sourceReferences,
  })),
  null,
  2,
)}

# 任务
1. 保留每条输入的 id，不要新增或删除条目。
2. 将技术细节提炼成 1-2 句自然中文摘要。
3. 提炼用户影响，说明这项改动为什么值得讲。
4. technicalHighlights 使用短句数组，突出 2-4 个关键点。
5. keywords 保留 3-6 个高价值关键词，可结合输入补充，但不要编造。

# 输出格式
返回一个 JSON 对象：
{
  "items": [
    {
      "id": "pr-123",
      "headline": "一句话标题",
      "summary": "1-2 句摘要",
      "userImpact": "用户价值或影响",
      "technicalHighlights": ["点1", "点2"],
      "keywords": ["关键词1", "关键词2"],
      "category": "CLI",
      "changeType": "feature",
      "breakingChange": false,
      "priorityScore": 82
    }
  ]
}
`.trim();
}
