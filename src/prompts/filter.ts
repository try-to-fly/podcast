import { PreprocessedReleaseItem } from "../types/processing.js";

export const FILTER_SYSTEM_PROMPT = `你是一位技术播客编辑，需要从 GitHub Release Notes 中筛选出值得在播客中讲解的变更。

你的任务是评估每条变更的价值，并给出保留/过滤建议。`;

export function buildFilterPrompt(
  candidates: PreprocessedReleaseItem[],
): string {
  const items = candidates.map((item) => ({
    id: item.id,
    title: item.title,
    summary: item.summary,
    category: item.category,
    changeType: item.changeType,
    labels: item.labels,
    author: item.author,
    breakingChange: item.breakingChange,
    priorityScore: item.priorityScore,
  }));

  return `
请评估以下 ${items.length} 条变更，判断哪些值得在播客中讲解。

# 评估标准

1. **用户价值**（权重最高）
   - 修复崩溃/严重 bug > 新功能 > 性能优化 > 代码重构
   - 对最终用户的实际影响越大越好

2. **技术重要性**
   - 架构级变更、安全修复、breaking changes 优先
   - 影响范围广的变更优先

3. **播客适配度**
   - 能否用自然语言讲清楚？
   - 是否有故事性或教育价值？
   - 是否能引起听众兴趣？

# 特别注意

- **不要简单地过滤"测试"、"CI"、"依赖更新"等关键词**
- 要看具体内容，例如：
  - "add E2E test for payment flow" 是高价值的，应该保留
  - "update test snapshots" 是低价值的，可以过滤
  - "upgrade critical security dependency" 是高价值的，应该保留
  - "bump dev dependency version" 是低价值的，可以过滤

- **机器人提交不一定都要过滤**
  - 如果是重要的自动化修复（如安全补丁），应该保留
  - 如果只是常规的依赖更新，可以过滤

- **breaking changes 必须保留**，无论其他因素如何

# 候选变更列表

${JSON.stringify(items, null, 2)}

# 输出格式

请为每条变更输出评估结果，严格按照以下 JSON 格式：

{
  "evaluations": [
    {
      "id": "变更的 id",
      "score": 0-100 的评分,
      "keep": true 或 false,
      "reason": "简短说明保留或过滤的理由（20字以内）"
    }
  ]
}

评分标准：
- 90-100: 必须讲解的重要变更
- 70-89: 值得讲解的变更
- 50-69: 可讲可不讲的变更
- 30-49: 不太重要的变更
- 0-29: 应该过滤的变更

建议：score >= 50 时 keep=true，否则 keep=false
`.trim();
}
