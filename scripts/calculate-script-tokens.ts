import { readFileSync } from 'fs';
import { join } from 'path';
import { buildScriptPrompt, SCRIPT_SYSTEM_PROMPT } from '../src/prompts/script.js';
import type { SummaryStageResult, GroupedStageResult, NarrativeStructureStageResult } from '../src/types/processing.js';

// 简单的 token 估算函数（1 token ≈ 4 字符，中文约 1.5-2 字符/token）
function estimateTokens(text: string): number {
  // 对于中文为主的内容，使用更保守的估算
  const chineseChars = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  const otherChars = text.length - chineseChars;

  // 中文：约 1.5 字符/token，其他：约 4 字符/token
  return Math.ceil(chineseChars / 1.5 + otherChars / 4);
}

async function main() {
  const dataDir = join(process.cwd(), 'data', 'openclaw-v2026.3.7');

  // 读取数据文件
  const summary: SummaryStageResult = JSON.parse(
    readFileSync(join(dataDir, 'openclaw-v2026.3.7-summary.json'), 'utf-8')
  );
  const grouped: GroupedStageResult = JSON.parse(
    readFileSync(join(dataDir, 'openclaw-v2026.3.7-grouped.json'), 'utf-8')
  );
  const structure: NarrativeStructureStageResult = JSON.parse(
    readFileSync(join(dataDir, 'openclaw-v2026.3.7-structure.json'), 'utf-8')
  );

  // 构建 prompt（使用优化后的逻辑）
  const prompt = buildScriptPrompt(
    'openclaw/openclaw',
    'v2026.3.7',
    summary,
    grouped,
    structure
  );

  // 收集实际被引用的条目数量
  const referencedIds = new Set<string>();
  for (const segment of structure.segments) {
    if (segment.itemIds) {
      for (const itemId of segment.itemIds) {
        referencedIds.add(itemId);
      }
    }
  }
  const relevantSummaries = summary.items.filter(item => referencedIds.has(item.id));

  // 计算 tokens
  const systemPromptTokens = estimateTokens(SCRIPT_SYSTEM_PROMPT);
  const userPromptTokens = estimateTokens(prompt);
  const totalInputTokens = systemPromptTokens + userPromptTokens;

  console.log('=== Token 统计 ===');
  console.log(`System Prompt: ${SCRIPT_SYSTEM_PROMPT.length} 字符, 约 ${systemPromptTokens} tokens`);
  console.log(`User Prompt: ${prompt.length} 字符, 约 ${userPromptTokens} tokens`);
  console.log(`总输入 tokens: 约 ${totalInputTokens} tokens`);
  console.log(`\n配置的 maxTokens (输出): 4000 tokens`);
  console.log(`\n总计（输入+输出）: 约 ${totalInputTokens + 4000} tokens`);

  console.log('\n=== 数据文件大小 ===');
  console.log(`Summary items: ${summary.items.length} 条（总计）`);
  console.log(`Summary items (实际使用): ${relevantSummaries.length} 条（优化后仅传递被引用的条目）`);
  console.log(`Grouped groups: ${grouped.groups.length} 组`);
  console.log(`Structure segments: ${structure.segments.length} 段`);

  console.log('\n=== Prompt 内容预览（前 500 字符）===');
  console.log(prompt.substring(0, 500));
  console.log('...');

  // 分析各部分占比（优化前后对比）
  const allSummariesJson = JSON.stringify(summary.items, null, 2);
  const relevantSummariesJson = JSON.stringify(relevantSummaries, null, 2);
  const groupedJson = JSON.stringify(grouped.groups, null, 2);
  const structureJson = JSON.stringify({
    storyArc: structure.storyArc,
    hook: structure.hook,
    closing: structure.closing,
    segments: structure.segments,
  }, null, 2);

  console.log('\n=== 各部分 Token 占比（优化前 vs 优化后）===');
  console.log(`Summary JSON (优化前): ${allSummariesJson.length} 字符, 约 ${estimateTokens(allSummariesJson)} tokens`);
  console.log(`Summary JSON (优化后): ${relevantSummariesJson.length} 字符, 约 ${estimateTokens(relevantSummariesJson)} tokens`);
  console.log(`  → 减少: ${estimateTokens(allSummariesJson) - estimateTokens(relevantSummariesJson)} tokens (${Math.round((1 - estimateTokens(relevantSummariesJson) / estimateTokens(allSummariesJson)) * 100)}%)`);
  console.log(`Grouped JSON: ${groupedJson.length} 字符, 约 ${estimateTokens(groupedJson)} tokens`);
  console.log(`Structure JSON: ${structureJson.length} 字符, 约 ${estimateTokens(structureJson)} tokens`);
}

main().catch(console.error);
