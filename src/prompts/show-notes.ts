import { PodcastScript } from "../types/podcast-script.js";

export const SHOW_NOTES_SYSTEM_PROMPT =
  "你是一位中文科技播客编辑，擅长根据播客脚本整理简洁、重点明确的节目概要。请严格输出 JSON。";

export function buildShowNotesPrompt(script: PodcastScript): string {
  const truncate = (text: string, maxLength = 280): string =>
    text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;

  const simplifiedSegments = script.segments.map((segment) => ({
    type: segment.type,
    speaker: segment.speaker,
    category: segment.metadata?.category || "",
    relatedPRs: segment.metadata?.relatedPRs || [],
    relatedIssues: segment.metadata?.relatedIssues || [],
    text: truncate(segment.text.trim()),
  }));

  return `
请根据下面的播客脚本，生成一份适合发布到播客平台的 show notes。

# 节目信息
${JSON.stringify(script.metadata, null, 2)}

# 脚本片段
${JSON.stringify(simplifiedSegments, null, 2)}

# 要求
1. 输出为纯文本导向的概要内容，不要写 Markdown，不要加 #、-、* 这种标记。
2. 标题要自然简洁，适合作为节目概要标题，不要和主标题完全重复。
3. overview 用 2 到 4 句，概括这一期到底讲了什么，突出升级者最该关注的点。
4. highlights 提炼 3 到 5 条重点，每条一句话，避免冗长和重复。
5. 内容以脚本实际讲解内容为准，不要扩写脚本里没有讲到的主题。

# 输出格式
严格输出 JSON：
{
  "title": "节目概要标题",
  "overview": "2-4 句的简洁概要",
  "highlights": ["重点1", "重点2", "重点3"],
  "generatedAt": "ISO时间"
}
`.trim();
}
