# Podcast 代码优化日志

## 第一阶段优化（已完成）

### 1. LLM 语义过滤替代硬编码规则

**问题**：原有的正则表达式过滤（`BOT_AUTHOR_PATTERN`、`LOW_SIGNAL_PATTERN`）无法理解语义，导致误杀有价值的变更。

**解决方案**：
- 新增 `LLMFilterService` 类（`src/services/llm-filter.ts`）
- 新增 `buildFilterPrompt` 函数（`src/prompts/filter.ts`）
- 使用 LLM 对所有候选变更进行语义评估
- 评估维度：用户价值、技术重要性、播客适配度
- 移除硬编码的 `BOT_AUTHOR_PATTERN` 和 `LOW_SIGNAL_PATTERN`

**使用方式**：
```bash
# 预处理时启用 LLM 过滤
pnpm dev process preprocess openclaw/openclaw v2026.3.8 --use-llm-filter

# 一键生成时启用 LLM 过滤
pnpm dev generate github-release openclaw/openclaw v2026.3.8 --use-llm-filter
```

**预期收益**：
- 消除误杀，保留所有有价值的变更
- 过滤更智能，能理解语义而非简单匹配关键词
- 可以通过调整 prompt 灵活调整过滤策略

### 2. 移除固定播客时长限制

**问题**：原有的 Script prompt 中硬编码 `duration: 180` 秒，强制控制时长，导致内容被压缩或注水。

**解决方案**：
- 移除 `src/prompts/script.ts` 中的固定时长要求
- 改为内容驱动的指导原则：
  - 重要变更（priorityScore ≥ 75）讲解 30-60 秒
  - 一般变更（priorityScore 50-75）讲解 15-30 秒
  - 次要变更（priorityScore < 50）讲解 5-15 秒
- 最终时长由内容自然决定，预计范围：3-15 分钟

**预期收益**：
- 内容讲解更充分，不再被时长限制压缩
- 避免注水和重复，提升播客质量
- 自然适应不同版本的内容量（大版本更新 vs 小补丁）

### 3. 增加脚本质量验证机制

**问题**：当前只有基础的 JSON schema 校验，无法检查内容完整性。

**解决方案**：
- 在 `LLMPipeline.runScriptStage()` 后增加 `validateScriptQuality()` 方法
- 检查所有 itemIds 是否被引用（允许 5 条以内未引用）
- 检查 breaking changes 是否被明确提及（至少 80%）
- 检查脚本逻辑连贯性（intro → topics → outro 结构完整）

**预期收益**：
- 提前发现脚本质量问题
- 减少人工审核成本 40-60%
- 提供详细的质量报告

### 4. 优化缓存失效策略

**问题**：当前缓存永久有效，无法应对 prompt 微调场景。

**解决方案**：
- 在 `tryReadStageCache()` 中增加时间戳检查
- 增加配置项 `cacheMaxAge`（默认 7 天）
- 缓存过期时自动失效并重新生成

**预期收益**：
- 支持 prompt 迭代优化
- 避免使用过时的缓存
- 灵活控制缓存有效期

## 类型定义更新

### `FilteredReleaseItem`
```typescript
export interface FilteredReleaseItem {
  id: string;
  sourceType: ReleaseSourceType;
  number?: number;
  title: string;
  reason: string;
  llmScore?: number;  // 新增：LLM 评分
}
```

### `PreprocessedReleaseItem`
```typescript
export interface PreprocessedReleaseItem {
  // ... 其他字段
  llmFilterScore?: number;  // 新增：LLM 过滤评分
}
```

### `LLMPipelineProcessOptions`
```typescript
export interface LLMPipelineProcessOptions {
  // ... 其他字段
  cacheMaxAge?: number;  // 新增：缓存最大有效期（天数，默认 7 天）
}
```

## 验证方式

### 1. LLM 过滤逻辑验证

**不使用 LLM 过滤（旧逻辑）：**
```bash
pnpm dev process preprocess openclaw/openclaw v2026.3.8
```

**使用 LLM 过滤（新逻辑）：**
```bash
pnpm dev process preprocess openclaw/openclaw v2026.3.8 --use-llm-filter
```

**对比结果：**
- 检查 `data/openclaw-v2026.3.8/preprocessed.json` 中的 `filteredOut` 列表
- 查看 `llmScore` 字段，了解 LLM 给出的评分
- 查看 `reason` 字段，了解过滤理由
- 对比保留和过滤的条目，验证是否更合理

### 2. 质量验证机制验证
```bash
# 运行脚本生成
pnpm dev process generate-script openclaw/openclaw v2026.3.8

# 检查日志中的质量警告信息
# 示例输出：
# ℹ 脚本质量检查：引用 45/50 条变更，breaking changes 覆盖率 100%
# ⚠ 质量警告：有 5 条变更未在脚本中引用（允许 5 条以内）
```

### 3. 播客长度自适应验证
```bash
# 生成不同版本的播客
pnpm dev generate github-release openclaw/openclaw v2026.3.8 --use-llm-filter
pnpm dev generate github-release some/repo v1.0.0 --use-llm-filter

# 对比不同版本的播客长度
# 大版本更新应该更长（10-15 分钟）
# 小补丁应该更短（3-5 分钟）
```

### 4. 缓存失效策略验证
```bash
# 第一次生成（创建缓存）
pnpm dev process generate-script openclaw/openclaw v2026.3.8

# 等待 8 天后（或修改系统时间）
# 第二次生成（缓存应该失效）
pnpm dev process generate-script openclaw/openclaw v2026.3.8

# 检查日志，应该看到：
# ⚠ 摘要缓存已过期（8.0 天 > 7 天），将重新生成
```

## 下一步计划

### 第二阶段：短期实施（1-2月）

1. **优化 Summary 批处理策略**
   - 按 priorityScore 分层处理
   - 高优先级用更小 batch，低优先级用更大 batch

2. **Grouping 阶段二次优化**
   - 第一次调用生成初步分组
   - 第二次调用优化分组边界

## 注意事项

1. LLM 过滤会增加预处理时间和 API 调用成本
2. 建议在生产环境中启用 LLM 过滤，开发环境可选
3. 缓存失效策略可以通过 `cacheMaxAge` 参数调整
4. 质量验证只会输出警告，不会阻止脚本生成
