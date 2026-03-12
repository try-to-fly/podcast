import { createHash } from "crypto";
import { LLMClient } from "../processors/llm/client.js";
import PQueue from "p-queue";
import pRetry from "p-retry";
import {
  GROUPING_SYSTEM_PROMPT,
  buildGroupingPrompt,
} from "../prompts/grouping.js";
import { SCRIPT_SYSTEM_PROMPT, buildScriptPrompt } from "../prompts/script.js";
import {
  STRUCTURE_SYSTEM_PROMPT,
  buildStructurePrompt,
} from "../prompts/structure.js";
import {
  SUMMARY_SYSTEM_PROMPT,
  buildSummaryPrompt,
} from "../prompts/summary.js";
import { PodcastScript, Segment } from "../types/podcast-script.js";
import {
  GroupedStageResult,
  NarrativeStructureStageResult,
  PipelineStageName,
  PreprocessedReleaseData,
  PreprocessedReleaseItem,
  StageCacheMetadata,
  SummaryStageItem,
  SummaryStageResult,
  TopicGroup,
} from "../types/processing.js";
import { fileExists, readJSON, writeJSON } from "../utils/file-io.js";
import { logger } from "../utils/logger.js";

const STAGE_LABELS: Record<PipelineStageName, string> = {
  summary: "摘要",
  grouped: "主题分组",
  structure: "叙事结构",
  script: "脚本",
};

interface JSONLLMClient {
  generateJSON<T>(
    prompt: string,
    options?: {
      systemPrompt?: string;
      model?: string;
      temperature?: number;
      maxTokens?: number;
      stream?: boolean;
      onProgress?: (chunk: string) => void;
    },
  ): Promise<T>;
}

export interface PipelineStagePaths {
  summary: string;
  grouped: string;
  structure: string;
  script: string;
}

export interface LLMPipelineProcessOptions {
  stagePaths?: PipelineStagePaths;
  useCache?: boolean;
  forceStages?: PipelineStageName[];
  /**
   * 缓存最大有效期（天数，默认 7 天）。
   */
  cacheMaxAge?: number;
  /**
   * LLM 请求并发数（仅摘要阶段有效，默认 3）。
   */
  concurrency?: number;
  /**
   * LLM 请求总尝试次数（包含首次尝试，默认 3）。
   */
  retries?: number;
}

export interface LLMPipelineArtifacts {
  summary: SummaryStageResult;
  grouped: GroupedStageResult;
  structure: NarrativeStructureStageResult;
  script: PodcastScript;
}

export class LLMPipeline {
  private llmClient: JSONLLMClient;

  constructor(
    apiKey: string,
    private readonly model: string,
    baseUrl?: string,
    llmClient?: JSONLLMClient,
  ) {
    this.llmClient = llmClient || new LLMClient(apiKey, baseUrl);
  }

  async process(
    input: PreprocessedReleaseData,
    options: LLMPipelineProcessOptions = {},
  ): Promise<LLMPipelineArtifacts> {
    if (input.items.length === 0) {
      throw new Error("预处理结果为空，无法继续生成脚本");
    }

    const useCache = options.useCache ?? true;
    const forceStages = this.expandForcedStages(options.forceStages || []);
    const cacheMaxAge = options.cacheMaxAge ?? 7;
    const concurrency = options.concurrency ?? 3;
    const retries = options.retries ?? 3;

    const summary = await this.runSummaryStage(input, {
      path: options.stagePaths?.summary,
      useCache,
      force: forceStages.has("summary"),
      cacheMaxAge,
      concurrency,
      retries,
    });
    const grouped = await this.runGroupingStage(input, summary, {
      path: options.stagePaths?.grouped,
      useCache,
      force: forceStages.has("grouped"),
      cacheMaxAge,
      retries,
    });
    const structure = await this.runStructureStage(input, summary, grouped, {
      path: options.stagePaths?.structure,
      useCache,
      force: forceStages.has("structure"),
      cacheMaxAge,
      retries,
    });
    const script = await this.runScriptStage(
      input,
      summary,
      grouped,
      structure,
      {
        path: options.stagePaths?.script,
        useCache,
        force: forceStages.has("script"),
        cacheMaxAge,
        retries,
      },
    );

    return {
      summary,
      grouped,
      structure,
      script,
    };
  }

  private async runSummaryStage(
    input: PreprocessedReleaseData,
    options: {
      path?: string;
      useCache: boolean;
      force: boolean;
      cacheMaxAge: number;
      concurrency: number;
      retries: number;
    },
  ): Promise<SummaryStageResult> {
    logger.startSpinner("阶段 2.1/4：LLM 正在理解内容并生成摘要...");

    try {
      const batchSize = 12;
      const batches = this.chunk(input.items, batchSize);
      const prompts = batches.map((batch) =>
        buildSummaryPrompt(
          input.metadata.repository,
          input.metadata.version,
          batch,
        ),
      );
      const cacheKey = this.createCacheKey("summary", {
        prompts,
        systemPrompt: SUMMARY_SYSTEM_PROMPT,
        model: this.model,
        temperature: 0.2,
        maxTokens: 3000,
      });

      const cached = await this.tryReadStageCache<SummaryStageResult>(
        "summary",
        options.path,
        cacheKey,
        (value) => {
          if (!Array.isArray(value.items)) {
            throw new Error("摘要缓存格式不正确");
          }
        },
        options.useCache,
        options.force,
        options.cacheMaxAge,
      );

      const expectedTotal = input.items.length;
      const itemsById = new Map<string, SummaryStageItem>();
      if (cached?.items?.length) {
        for (const item of cached.items) {
          if (item?.id) {
            itemsById.set(item.id, item);
          }
        }
      }

      if (cached && itemsById.size >= expectedTotal) {
        logger.succeedSpinner(`摘要阶段命中缓存，共 ${cached.items.length} 条`);
        return cached;
      }

      if (cached && itemsById.size > 0) {
        logger.info(
          `摘要阶段检测到未完成缓存，已完成 ${itemsById.size}/${expectedTotal}，继续生成缺失部分...`,
        );
      }

      const missing = input.items.filter((item) => !itemsById.has(item.id));
      if (missing.length === 0) {
        const items = input.items
          .map((item) => itemsById.get(item.id))
          .filter(Boolean) as SummaryStageItem[];
        const completedBatches = this.countCompletedBatches(
          input.items,
          itemsById,
          batchSize,
        );
        const result = this.attachCacheToStage(
          "summary",
          {
            metadata: {
              repository: input.metadata.repository,
              version: input.metadata.version,
              generatedAt:
                cached?.metadata?.generatedAt || new Date().toISOString(),
              totalItems: items.length,
              batches: batches.length,
              expectedTotalItems: expectedTotal,
              completedItems: items.length,
              completedBatches,
              batchSize,
            },
            items,
          },
          cacheKey,
        );
        await this.persistStageResult("summary", options.path, result);
        logger.succeedSpinner(`摘要阶段完成，共 ${items.length} 条`);
        return result;
      }

      const concurrency = Math.max(1, options.concurrency);
      const queue = new PQueue({ concurrency });
      const attempts = Math.max(1, options.retries);

      let writeChain = Promise.resolve();
      const startAt = new Date().toISOString();

      const persistProgress = async (): Promise<void> => {
        const completedBatches = this.countCompletedBatches(
          input.items,
          itemsById,
          batchSize,
        );
        const items = input.items
          .map((item) => itemsById.get(item.id))
          .filter(Boolean) as SummaryStageItem[];
        const result = this.attachCacheToStage(
          "summary",
          {
            metadata: {
              repository: input.metadata.repository,
              version: input.metadata.version,
              generatedAt: cached?.metadata?.generatedAt || startAt,
              totalItems: items.length,
              batches: batches.length,
              expectedTotalItems: expectedTotal,
              completedItems: items.length,
              completedBatches,
              batchSize,
            },
            items,
          },
          cacheKey,
        );
        await this.persistStageResult("summary", options.path, result);
      };

      const missingBatches = this.chunk(missing, batchSize);
      await persistProgress();

      let completedMissingBatches = 0;

      const tasks = missingBatches.map((batch) =>
        queue.add(async () => {
          const prompt = buildSummaryPrompt(
            input.metadata.repository,
            input.metadata.version,
            batch,
          );

          const response = await pRetry(
            () =>
              this.llmClient.generateJSON<{ items: SummaryStageItem[] }>(
                prompt,
                {
                  systemPrompt: SUMMARY_SYSTEM_PROMPT,
                  model: this.model,
                  temperature: 0.2,
                  maxTokens: 3000,
                  stream: true,
                },
              ),
            {
              retries: attempts - 1,
              shouldRetry: (error) => this.isRetriableLLMError(error),
              minTimeout: 1000,        // 首次重试等待1秒
              maxTimeout: 10000,       // 最大等待10秒
              factor: 2,               // 指数因子（1s → 2s → 4s → 8s → 10s）
              randomize: true,         // 添加随机抖动，避免雷鸣群效应
              onFailedAttempt: (error) => {
                const delay = (error as any).computedDelay;
                const delayText = delay && !isNaN(delay) ? `等待 ${Math.round(delay / 1000)}s 后重试...` : '准备重试...';
                logger.warn(
                  `摘要生成失败（第 ${error.attemptNumber}/${attempts} 次尝试），` +
                  `${error.retriesLeft} 次重试剩余，${delayText}`
                );
              },
            },
          );

          const normalized = this.normalizeSummaryItems(
            batch,
            response.items || [],
          );
          for (const item of normalized) {
            itemsById.set(item.id, item);
          }

          completedMissingBatches += 1;
          writeChain = writeChain.then(async () => {
            logger.updateSpinner(
              `阶段 2.1/4：正在生成摘要... 已完成 ${itemsById.size}/${expectedTotal}（缺失批次 ${completedMissingBatches}/${missingBatches.length}，并发 ${concurrency}）`,
            );
            await persistProgress();
          });
        }),
      );

      const settled = await Promise.allSettled(tasks);
      await writeChain;

      const failures = settled.filter((result) => result.status === "rejected");
      if (failures.length > 0) {
        const reason = (failures[0] as PromiseRejectedResult).reason;
        throw reason;
      }

      const items = input.items
        .map((item) => itemsById.get(item.id))
        .filter(Boolean) as SummaryStageItem[];
      const completedBatches = this.countCompletedBatches(
        input.items,
        itemsById,
        batchSize,
      );
      const result = this.attachCacheToStage(
        "summary",
        {
          metadata: {
            repository: input.metadata.repository,
            version: input.metadata.version,
            generatedAt: cached?.metadata?.generatedAt || startAt,
            totalItems: items.length,
            batches: batches.length,
            expectedTotalItems: expectedTotal,
            completedItems: items.length,
            completedBatches,
            batchSize,
          },
          items,
        },
        cacheKey,
      );

      await this.persistStageResult("summary", options.path, result);
      logger.succeedSpinner(`摘要阶段完成，共 ${items.length} 条`);
      return result;
    } catch (error) {
      logger.failSpinner("摘要阶段失败");
      throw error;
    }
  }

  private async runGroupingStage(
    input: PreprocessedReleaseData,
    summary: SummaryStageResult,
    options: {
      path?: string;
      useCache: boolean;
      force: boolean;
      cacheMaxAge: number;
      retries: number;
    },
  ): Promise<GroupedStageResult> {
    logger.startSpinner("阶段 2.2/4：LLM 正在做主题分组...");

    try {
      // 精简输入数据，移除 rawContent 等占用空间大但对分组无用的字段
      const simplifiedItems = summary.items.map((item) => ({
        id: item.id,
        headline: item.headline,
        summary: item.summary,
        userImpact: item.userImpact,
        technicalHighlights: item.technicalHighlights,
        keywords: item.keywords,
        category: item.category,
        changeType: item.changeType,
        breakingChange: item.breakingChange,
        priorityScore: item.priorityScore,
      }));

      const prompt = buildGroupingPrompt(
        input.metadata.repository,
        input.metadata.version,
        simplifiedItems as SummaryStageItem[],
      );
      const cacheKey = this.createCacheKey("grouped", {
        prompt,
        systemPrompt: GROUPING_SYSTEM_PROMPT,
        model: this.model,
        temperature: 0.25,
        maxTokens: 32000,
      });

      const cached = await this.tryReadStageCache<GroupedStageResult>(
        "grouped",
        options.path,
        cacheKey,
        (value) => {
          if (!Array.isArray(value.groups)) {
            throw new Error("分组缓存格式不正确");
          }
        },
        options.useCache,
        options.force,
        options.cacheMaxAge,
      );
      if (cached) {
        logger.succeedSpinner(
          `主题分组命中缓存，共 ${cached.groups.length} 组`,
        );
        return cached;
      }

      const attempts = Math.max(1, options.retries);
      const response = await pRetry(
        () =>
          this.llmClient.generateJSON<{ groups: TopicGroup[] }>(prompt, {
            systemPrompt: GROUPING_SYSTEM_PROMPT,
            model: this.model,
            temperature: 0.25,
            maxTokens: 32000,
            stream: true,
          }),
        {
          retries: attempts - 1,
          shouldRetry: (error) => this.isRetriableLLMError(error),
          minTimeout: 2000,        // 首次重试等待2秒
          maxTimeout: 20000,       // 最大等待20秒
          factor: 2,               // 指数因子（2s → 4s → 8s → 16s → 20s）
          randomize: true,         // 添加随机抖动，避免雷鸣群效应
          onFailedAttempt: (error) => {
            const delay = (error as any).computedDelay;
            const delayText = delay && !isNaN(delay) ? `等待 ${Math.round(delay / 1000)}s 后重试...` : '准备重试...';
            logger.warn(
              `分组失败（第 ${error.attemptNumber}/${attempts} 次尝试），` +
              `${error.retriesLeft} 次重试剩余，${delayText}`
            );
          },
        },
      );

      const groups = this.normalizeGroups(summary, response.groups || []);

      // 计算覆盖率统计
      const coveredItemIds = new Set(groups.flatMap((g) => g.itemIds));
      const coverageRate = coveredItemIds.size / summary.items.length;

      const result = this.attachCacheToStage(
        "grouped",
        {
          metadata: {
            repository: input.metadata.repository,
            version: input.metadata.version,
            generatedAt: new Date().toISOString(),
            totalGroups: groups.length,
            totalItems: summary.items.length,
            coveredItems: coveredItemIds.size,
            coverageRate: Math.round(coverageRate * 1000) / 1000, // 保留 3 位小数
          },
          groups,
        },
        cacheKey,
      );

      await this.persistStageResult("grouped", options.path, result);
      logger.succeedSpinner(`主题分组完成，共 ${groups.length} 组`);
      return result;
    } catch (error) {
      logger.failSpinner("主题分组失败");
      throw error;
    }
  }

  private async runStructureStage(
    input: PreprocessedReleaseData,
    summary: SummaryStageResult,
    grouped: GroupedStageResult,
    options: {
      path?: string;
      useCache: boolean;
      force: boolean;
      cacheMaxAge: number;
      retries: number;
    },
  ): Promise<NarrativeStructureStageResult> {
    logger.startSpinner("阶段 2.3/4：LLM 正在设计叙事结构...");

    try {
      const prompt = buildStructurePrompt(
        input.metadata.repository,
        input.metadata.version,
        grouped,
        summary,
      );
      const cacheKey = this.createCacheKey("structure", {
        prompt,
        systemPrompt: STRUCTURE_SYSTEM_PROMPT,
        model: this.model,
        temperature: 0.35,
        maxTokens: 2500,
      });

      const cached =
        await this.tryReadStageCache<NarrativeStructureStageResult>(
          "structure",
          options.path,
          cacheKey,
          (value) => {
            if (!Array.isArray(value.segments)) {
              throw new Error("结构缓存格式不正确");
            }
          },
          options.useCache,
          options.force,
          options.cacheMaxAge,
        );
      if (cached) {
        logger.succeedSpinner(
          `叙事结构命中缓存，共 ${cached.segments.length} 个段落规划`,
        );
        return cached;
      }

      const attempts = Math.max(1, options.retries);
      let charCount = 0;
      let lastUpdateTime = Date.now();
      const response = await pRetry(
        () =>
          this.llmClient.generateJSON<NarrativeStructureStageResult>(prompt, {
            systemPrompt: STRUCTURE_SYSTEM_PROMPT,
            model: this.model,
            temperature: 0.35,
            maxTokens: 2500,
            stream: true,
            onProgress: (chunk: string) => {
              charCount += chunk.length;
              const now = Date.now();
              if (now - lastUpdateTime > 500) {
                logger.updateSpinner(
                  `阶段 2.3/4：LLM 正在设计叙事结构... (已生成 ${charCount} 字符)`,
                );
                lastUpdateTime = now;
              }
            },
          }),
        {
          retries: attempts - 1,
          shouldRetry: (error) => this.isRetriableLLMError(error),
          minTimeout: 2000,        // 首次重试等待2秒
          maxTimeout: 20000,       // 最大等待20秒
          factor: 2,               // 指数因子（2s → 4s → 8s → 16s → 20s）
          randomize: true,         // 添加随机抖动，避免雷鸣群效应
          onFailedAttempt: (error) => {
            const delay = (error as any).computedDelay;
            const delayText = delay && !isNaN(delay) ? `等待 ${Math.round(delay / 1000)}s 后重试...` : '准备重试...';
            logger.warn(
              `结构生成失败（第 ${error.attemptNumber}/${attempts} 次尝试），` +
              `${error.retriesLeft} 次重试剩余，${delayText}`
            );
            charCount = 0;
            lastUpdateTime = Date.now();
          },
        },
      );

      const result = this.attachCacheToStage(
        "structure",
        this.normalizeStructure(grouped, response),
        cacheKey,
      );
      await this.persistStageResult("structure", options.path, result);
      logger.succeedSpinner(
        `叙事结构完成，共 ${result.segments.length} 个段落规划`,
      );
      return result;
    } catch (error) {
      logger.failSpinner("叙事结构设计失败");
      throw error;
    }
  }

  private async runScriptStage(
    input: PreprocessedReleaseData,
    summary: SummaryStageResult,
    grouped: GroupedStageResult,
    structure: NarrativeStructureStageResult,
    options: {
      path?: string;
      useCache: boolean;
      force: boolean;
      cacheMaxAge: number;
      retries: number;
    },
  ): Promise<PodcastScript> {
    logger.startSpinner("阶段 2.4/4：LLM 正在生成最终播客脚本...");

    try {
      const prompt = buildScriptPrompt(
        input,
        input.metadata.repository,
        input.metadata.version,
        summary,
        grouped,
        structure,
      );

      // 估算 token 使用量（粗略估算：1 token ≈ 4 字符）
      const estimatedTokens = Math.ceil(prompt.length / 4);
      logger.info(`预估输入 tokens: ${estimatedTokens.toLocaleString()}`);

      if (estimatedTokens > 80000) {
        logger.warn(`输入 tokens 较大 (${estimatedTokens.toLocaleString()})，可能需要较长处理时间`);
      }

      const cacheKey = this.createCacheKey("script", {
        prompt,
        systemPrompt: SCRIPT_SYSTEM_PROMPT,
        model: this.model,
        temperature: 0.55,
        maxTokens: 4000,
      });

      const cached = await this.tryReadStageCache<PodcastScript>(
        "script",
        options.path,
        cacheKey,
        (value) => this.validateScript(value),
        options.useCache,
        options.force,
        options.cacheMaxAge,
      );
      if (cached) {
        logger.succeedSpinner(
          `脚本阶段命中缓存，共 ${cached.segments.length} 个片段`,
        );
        return cached;
      }

      const attempts = Math.max(1, options.retries);
      let charCount = 0;
      let lastUpdateTime = Date.now();

      const script = await pRetry(
        () =>
          this.llmClient.generateJSON<PodcastScript>(prompt, {
            systemPrompt: SCRIPT_SYSTEM_PROMPT,
            model: this.model,
            temperature: 0.55,
            maxTokens: 4000,
            stream: true,  // 启用流式输出
            onProgress: (chunk: string) => {
              charCount += chunk.length;
              const now = Date.now();
              // 每 500ms 更新一次进度
              if (now - lastUpdateTime > 500) {
                logger.updateSpinner(`阶段 2.4/4：LLM 正在生成最终播客脚本... (已生成 ${charCount} 字符)`);
                lastUpdateTime = now;
              }
            },
          }),
        {
          retries: attempts - 1,
          shouldRetry: (error) => this.isRetriableLLMError(error),
          minTimeout: 2000,        // 首次重试等待2秒
          maxTimeout: 30000,       // 最大等待30秒
          factor: 2,               // 指数因子（2s → 4s → 8s → 16s → 30s）
          randomize: true,         // 添加随机抖动，避免雷鸣群效应
          onFailedAttempt: (error) => {
            const delaySeconds = (error as any).computedDelay && !isNaN((error as any).computedDelay)
              ? Math.round((error as any).computedDelay / 1000)
              : 0;
            logger.warn(
              `脚本生成失败（第 ${error.attemptNumber}/${attempts} 次尝试），` +
              `${error.retriesLeft} 次重试剩余` +
              (delaySeconds > 0 ? `，等待 ${delaySeconds}s 后重试...` : '...')
            );
            // 重置计数器
            charCount = 0;
            lastUpdateTime = Date.now();
          },
        },
      );

      const normalizedScript = this.normalizeScript(script);
      this.validateScript(normalizedScript);
      this.validateScriptQuality(normalizedScript, summary, grouped);
      const result = this.attachCacheToStage("script", normalizedScript, cacheKey);
      await this.persistStageResult("script", options.path, result);
      logger.succeedSpinner(
        `脚本生成完成，共 ${result.segments.length} 个片段`,
      );
      return result;
    } catch (error) {
      logger.failSpinner("脚本生成失败");
      throw error;
    }
  }

  private async tryReadStageCache<
    T extends { metadata?: { cache?: StageCacheMetadata } },
  >(
    stage: PipelineStageName,
    path: string | undefined,
    cacheKey: string,
    validate: (value: T) => void,
    useCache: boolean,
    force: boolean,
    cacheMaxAge: number,
  ): Promise<T | null> {
    if (!useCache || force || !path || !(await fileExists(path))) {
      return null;
    }

    try {
      const cached = await readJSON<T>(path);
      validate(cached);

      // 对于 summary 和 grouped 阶段，跳过 cacheKey 检查
      const skipKeyCheck =
        stage === "summary" || stage === "grouped" || stage === "structure";

      if (!skipKeyCheck && cached.metadata?.cache?.key !== cacheKey) {
        return null;
      }

      const savedAt = cached.metadata?.cache?.savedAt;
      if (savedAt) {
        const ageInDays =
          (Date.now() - new Date(savedAt).getTime()) / (1000 * 60 * 60 * 24);
        if (ageInDays > cacheMaxAge) {
          logger.warn(
            `${STAGE_LABELS[stage]}缓存已过期（${ageInDays.toFixed(1)} 天 > ${cacheMaxAge} 天），将重新生成`,
          );
          return null;
        }
      }

      logger.info(`${STAGE_LABELS[stage]}阶段已复用缓存: ${path}`);
      return cached;
    } catch (error: any) {
      logger.warn(
        `${STAGE_LABELS[stage]}缓存不可用，将重新生成: ${error.message}`,
      );
      return null;
    }
  }

  private async persistStageResult<T>(
    stage: PipelineStageName,
    path: string | undefined,
    result: T,
  ): Promise<void> {
    if (!path) {
      return;
    }

    await writeJSON(path, result);
    logger.info(`${STAGE_LABELS[stage]}阶段结果已保存: ${path}`);
  }

  private attachCacheToStage<T extends { metadata: Record<string, unknown> }>(
    stage: PipelineStageName,
    result: T,
    cacheKey: string,
  ): T {
    return {
      ...result,
      metadata: {
        ...result.metadata,
        cache: {
          key: cacheKey,
          stage,
          savedAt: new Date().toISOString(),
          model: this.model,
        },
      },
    };
  }

  private createCacheKey(
    stage: PipelineStageName,
    payload: Record<string, unknown>,
  ): string {
    return createHash("sha256")
      .update(JSON.stringify({ stage, payload }))
      .digest("hex");
  }

  private countCompletedBatches(
    items: PreprocessedReleaseItem[],
    itemsById: Map<string, SummaryStageItem>,
    batchSize: number,
  ): number {
    if (items.length === 0) {
      return 0;
    }

    let completed = 0;
    for (let start = 0; start < items.length; start += batchSize) {
      const end = Math.min(items.length, start + batchSize);
      let allPresent = true;
      for (let index = start; index < end; index++) {
        if (!itemsById.has(items[index].id)) {
          allPresent = false;
          break;
        }
      }
      if (allPresent) {
        completed += 1;
      }
    }
    return completed;
  }

  private isRetriableLLMError(error: unknown): boolean {
    const anyError = error as any;
    const status = anyError?.status ?? anyError?.response?.status;
    if (typeof status === "number") {
      return [429, 500, 502, 503, 504].includes(status);
    }

    const code = anyError?.code;
    if (typeof code === "string") {
      return [
        "ETIMEDOUT",
        "ECONNRESET",
        "ECONNREFUSED",
        "EAI_AGAIN",
        "ENOTFOUND",
        "UND_ERR_CONNECT_TIMEOUT",
      ].includes(code);
    }

    const message =
      typeof anyError?.message === "string" ? anyError.message : "";
    if (message.includes("Internal Server Error")) {
      return true;
    }
    if (message.includes("LLM 未返回有效的 JSON")) {
      return true;
    }
    if (message.includes("Unexpected token")) {
      return true;
    }

    return false;
  }

  private expandForcedStages(
    stages: PipelineStageName[],
  ): Set<PipelineStageName> {
    const expanded = new Set<PipelineStageName>();

    for (const stage of stages) {
      expanded.add(stage);
      if (stage === "summary") {
        expanded.add("grouped");
        expanded.add("structure");
        expanded.add("script");
      }
      if (stage === "grouped") {
        expanded.add("structure");
        expanded.add("script");
      }
      if (stage === "structure") {
        expanded.add("script");
      }
    }

    return expanded;
  }

  private normalizeSummaryItems(
    originals: PreprocessedReleaseItem[],
    generated: SummaryStageItem[],
  ): SummaryStageItem[] {
    const generatedMap = new Map(generated.map((item) => [item.id, item]));

    return originals.map((item) => {
      const draft = generatedMap.get(item.id);
      return {
        id: item.id,
        headline: draft?.headline?.trim() || item.title,
        summary: draft?.summary?.trim() || item.summary,
        userImpact: draft?.userImpact?.trim() || item.summary,
        technicalHighlights: this.ensureStringArray(
          draft?.technicalHighlights,
          item.keywords,
        ),
        keywords: this.ensureStringArray(draft?.keywords, item.keywords).slice(
          0,
          6,
        ),
        category: draft?.category || item.category,
        changeType: draft?.changeType || item.changeType,
        breakingChange: draft?.breakingChange ?? item.breakingChange,
        priorityScore: draft?.priorityScore ?? item.priorityScore,
      };
    });
  }

  private normalizeGroups(
    summary: SummaryStageResult,
    groups: TopicGroup[],
  ): TopicGroup[] {
    const knownIds = new Set(summary.items.map((item) => item.id));
    const normalized = groups
      .map((group, index) => ({
        id: group.id || `topic-${index + 1}`,
        title: group.title?.trim() || `主题 ${index + 1}`,
        theme:
          group.theme?.trim() || group.title?.trim() || `主题 ${index + 1}`,
        rationale:
          group.rationale?.trim() || "围绕相近的用户价值与技术背景组织。",
        priorityScore: group.priorityScore ?? 60,
        itemIds: (group.itemIds || []).filter((id) => knownIds.has(id)),
        highlights: this.ensureStringArray(group.highlights, []),
        narrativeGoal:
          group.narrativeGoal?.trim() || "解释本次版本中的一组相关变化。",
      }))
      .filter((group) => group.itemIds.length > 0);

    // 检查覆盖率
    const coveredItemIds = new Set(normalized.flatMap((g) => g.itemIds));
    const uncoveredItems = summary.items.filter(
      (item) => !coveredItemIds.has(item.id),
    );
    const coverageRate = coveredItemIds.size / summary.items.length;

    logger.info(
      `📊 分组覆盖率: ${(coverageRate * 100).toFixed(1)}% (${coveredItemIds.size}/${summary.items.length})`,
    );

    // 如果有未覆盖的条目，自动创建补充分组
    if (uncoveredItems.length > 0) {
      logger.info(
        `⚠️  ${uncoveredItems.length} 个条目未被包含，自动创建补充分组`,
      );
      const supplementGroups = this.createSupplementGroups(
        uncoveredItems,
        normalized.length,
      );
      normalized.push(...supplementGroups);

      const finalCoverageRate =
        (coveredItemIds.size + uncoveredItems.length) / summary.items.length;
      logger.info(
        `✅ 补充后覆盖率: ${(finalCoverageRate * 100).toFixed(1)}% (${coveredItemIds.size + uncoveredItems.length}/${summary.items.length})`,
      );
    }

    if (normalized.length > 0) {
      return normalized.sort((a, b) => b.priorityScore - a.priorityScore);
    }

    return this.buildFallbackGroups(summary);
  }

  private createSupplementGroups(
    uncoveredItems: SummaryStageItem[],
    existingGroupCount: number,
  ): TopicGroup[] {
    // 按 category 分组
    const byCategory = new Map<string, SummaryStageItem[]>();
    for (const item of uncoveredItems) {
      const current = byCategory.get(item.category) || [];
      current.push(item);
      byCategory.set(item.category, current);
    }

    // 为每个 category 创建补充分组
    const supplementGroups: TopicGroup[] = [];
    let groupIndex = existingGroupCount + 1;

    for (const [category, items] of byCategory.entries()) {
      // 按优先级排序
      items.sort((a, b) => b.priorityScore - a.priorityScore);

      // 如果条目太多，分成多个组（每组最多 20 个）
      const chunkSize = 20;
      for (let i = 0; i < items.length; i += chunkSize) {
        const chunk = items.slice(i, i + chunkSize);
        const maxPriority = Math.max(
          ...chunk.map((item) => item.priorityScore),
        );
        const hasBreaking = chunk.some((item) => item.breakingChange);

        supplementGroups.push({
          id: `topic-supplement-${groupIndex}`,
          title:
            chunk.length === items.length
              ? `${category} 其他更新`
              : `${category} 其他更新 (${Math.floor(i / chunkSize) + 1})`,
          theme: `${category} 方向的补充变更`,
          rationale: "自动补充分组，包含未被 LLM 归类的条目。",
          priorityScore: maxPriority,
          itemIds: chunk.map((item) => item.id),
          highlights: chunk.slice(0, 3).map((item) => item.headline),
          narrativeGoal: hasBreaking
            ? "补充说明该领域的其他重要变更，包含破坏性更新。"
            : "补充说明该领域的其他变更。",
        });
        groupIndex++;
      }
    }

    return supplementGroups.sort((a, b) => b.priorityScore - a.priorityScore);
  }

  private buildFallbackGroups(summary: SummaryStageResult): TopicGroup[] {
    const byCategory = new Map<string, SummaryStageItem[]>();

    for (const item of summary.items) {
      const current = byCategory.get(item.category) || [];
      current.push(item);
      byCategory.set(item.category, current);
    }

    // 移除 .slice(0, 5) 限制，包含所有分类
    return Array.from(byCategory.entries())
      .map(([category, items], index) => ({
        id: `topic-${index + 1}`,
        title: `${category} 更新`,
        theme: `${category} 方向的核心变化`,
        rationale: "基于相同功能域自动分组。",
        priorityScore: Math.max(...items.map((item) => item.priorityScore)),
        itemIds: items.map((item) => item.id),
        highlights: items.slice(0, 3).map((item) => item.headline),
        narrativeGoal: "帮助听众快速把握这一功能域的更新重点。",
      }))
      .sort((a, b) => b.priorityScore - a.priorityScore);
  }

  private normalizeStructure(
    grouped: GroupedStageResult,
    structure: NarrativeStructureStageResult,
  ): NarrativeStructureStageResult {
    const knownIds = new Set(grouped.groups.flatMap((group) => group.itemIds));
    const normalizedSegments = (structure.segments || []).map(
      (segment, index) => ({
        id: segment.id || `segment-${index + 1}`,
        type: segment.type,
        speaker: segment.speaker,
        topicId: segment.topicId,
        title: segment.title?.trim() || `段落 ${index + 1}`,
        objective: segment.objective?.trim() || "解释本段要讲的核心信息。",
        itemIds: (segment.itemIds || []).filter((id) => knownIds.has(id)),
        keyPoints: this.ensureStringArray(segment.keyPoints, []),
        emphasis: this.ensureStringArray(segment.emphasis, []),
      }),
    );

    const hasIntro = normalizedSegments.some(
      (segment) => segment.type === "intro",
    );
    const hasOutro = normalizedSegments.some(
      (segment) => segment.type === "outro",
    );

    const fallback = this.buildFallbackStructure(grouped);
    const segments =
      normalizedSegments.length > 0 && hasIntro && hasOutro
        ? normalizedSegments
        : fallback.segments;

    return {
      metadata: {
        repository:
          structure.metadata?.repository || grouped.metadata.repository,
        version: structure.metadata?.version || grouped.metadata.version,
        generatedAt: new Date().toISOString(),
        segmentCount: segments.length,
      },
      storyArc: structure.storyArc?.trim() || fallback.storyArc,
      hook: structure.hook?.trim() || fallback.hook,
      closing: structure.closing?.trim() || fallback.closing,
      segments,
    };
  }

  private buildFallbackStructure(
    grouped: GroupedStageResult,
  ): NarrativeStructureStageResult {
    const segments = [
      {
        id: "intro-1",
        type: "intro" as const,
        speaker: "host" as const,
        title: "版本总览",
        objective: "交代版本背景与本期重点。",
        itemIds: [],
        keyPoints: ["版本背景", "本期最值得关注的更新"],
        emphasis: grouped.groups.slice(0, 2).map((group) => group.title),
      },
      ...grouped.groups.flatMap((group, index) => [
        {
          id: `topic-${index + 1}`,
          type: "topic" as const,
          speaker: "host" as const,
          topicId: group.id,
          title: group.title,
          objective: `引出 ${group.title} 这个主题。`,
          itemIds: group.itemIds.slice(0, 2),
          keyPoints: group.highlights.slice(0, 3),
          emphasis: [group.title],
        },
        {
          id: `qa-${index + 1}`,
          type: "qa" as const,
          speaker: "guest" as const,
          topicId: group.id,
          title: `${group.title} 解析`,
          objective: group.narrativeGoal,
          itemIds: group.itemIds,
          keyPoints: group.highlights.slice(0, 4),
          emphasis: group.highlights.slice(0, 2),
        },
      ]),
      {
        id: "outro-1",
        type: "outro" as const,
        speaker: "host" as const,
        title: "收束总结",
        objective: "总结本次版本的核心价值。",
        itemIds: [],
        keyPoints: ["复盘高优先级主题", "给听众一个简短结论"],
        emphasis: grouped.groups.slice(0, 2).map((group) => group.title),
      },
    ];

    return {
      metadata: {
        repository: grouped.metadata.repository,
        version: grouped.metadata.version,
        generatedAt: new Date().toISOString(),
        segmentCount: segments.length,
      },
      storyArc: "从版本总览切入，再逐个讲重点主题，最后给出整体判断。",
      hook: grouped.groups[0]?.title || "版本更新亮点",
      closing: "收束版本价值并提示后续关注点。",
      segments,
    };
  }

  private ensureStringArray(value: unknown, fallback: string[]): string[] {
    if (Array.isArray(value)) {
      return value.filter(
        (item): item is string =>
          typeof item === "string" && item.trim().length > 0,
      );
    }

    return fallback;
  }

  private chunk<T>(items: T[], size: number): T[][] {
    const batches: T[][] = [];
    for (let index = 0; index < items.length; index += size) {
      batches.push(items.slice(index, index + size));
    }
    return batches;
  }

  private normalizeScript(script: PodcastScript): PodcastScript {
    const segments = (script.segments || []).map((segment) =>
      this.normalizeSegment(segment),
    );

    const title = script.metadata?.title?.trim() || "未命名更新解读";
    const description =
      script.metadata?.description?.trim() || "本期聚焦版本里的重要变化。";
    const generatedAt = this.normalizeGeneratedAt(script.metadata?.generatedAt);
    const duration =
      typeof script.metadata?.duration === "number" &&
      Number.isFinite(script.metadata.duration) &&
      script.metadata.duration > 0
        ? Math.round(script.metadata.duration)
        : this.estimateDurationSeconds(segments);

    return {
      ...script,
      metadata: {
        ...script.metadata,
        title,
        description,
        duration,
        generatedAt,
      },
      segments,
    };
  }

  private normalizeSegment(segment: Segment): Segment {
    const defaults = this.getDefaultTiming(segment.type);
    const metadata = segment.metadata
      ? {
          ...segment.metadata,
          category: segment.metadata.category?.trim() || undefined,
          relatedPRs: this.normalizeReferenceNumbers(
            segment.metadata.relatedPRs as Array<number | string> | undefined,
            "pr",
          ),
          relatedIssues: this.normalizeReferenceNumbers(
            segment.metadata.relatedIssues as Array<number | string> | undefined,
            "issue",
          ),
        }
      : undefined;

    return {
      ...segment,
      text: segment.text?.trim() || "",
      timing: {
        pauseBefore: this.normalizePauseValue(
          segment.timing?.pauseBefore,
          defaults.pauseBefore,
        ),
        pauseAfter: this.normalizePauseValue(
          segment.timing?.pauseAfter,
          defaults.pauseAfter,
        ),
        emphasis: this.ensureStringArray(segment.timing?.emphasis, []),
      },
      metadata,
    };
  }

  private normalizeReferenceNumbers(
    values: Array<number | string> | undefined,
    prefix: "pr" | "issue",
  ): number[] | undefined {
    if (!values) {
      return undefined;
    }

    const normalized = Array.from(
      new Set(
        values
          .map((value) => {
            if (typeof value === "number" && Number.isInteger(value)) {
              return value;
            }

            if (typeof value === "string") {
              const trimmed = value.trim();
              const exactMatch = trimmed.match(
                new RegExp(`^${prefix}-(\\d+)$`, "i"),
              );
              if (exactMatch) {
                return Number(exactMatch[1]);
              }

              const plainMatch = trimmed.match(/^(\d+)$/);
              if (plainMatch) {
                return Number(plainMatch[1]);
              }
            }

            return null;
          })
          .filter((value): value is number => value !== null),
      ),
    );

    return normalized.length > 0 ? normalized : undefined;
  }

  private normalizeGeneratedAt(value: string | undefined): string {
    if (!value) {
      return new Date().toISOString();
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return new Date().toISOString();
    }

    return date.toISOString();
  }

  private normalizePauseValue(
    value: number | undefined,
    fallback: number,
  ): number {
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
      return Math.round(value);
    }

    return fallback;
  }

  private getDefaultTiming(
    type: Segment["type"],
  ): Pick<Segment["timing"], "pauseBefore" | "pauseAfter"> {
    if (type === "intro" || type === "outro") {
      return { pauseBefore: 0, pauseAfter: 600 };
    }

    if (type === "qa") {
      return { pauseBefore: 0, pauseAfter: 500 };
    }

    return { pauseBefore: 900, pauseAfter: 700 };
  }

  private estimateDurationSeconds(segments: Segment[]): number {
    const totalChars = segments.reduce(
      (sum, segment) => sum + segment.text.replace(/\s+/g, "").length,
      0,
    );
    const totalPauseMs = segments.reduce(
      (sum, segment) =>
        sum + segment.timing.pauseBefore + segment.timing.pauseAfter,
      0,
    );

    const speechSeconds = totalChars / 4;
    const pauseSeconds = totalPauseMs / 1000;

    return Math.max(1, Math.round(speechSeconds + pauseSeconds));
  }

  private validateScript(script: PodcastScript): void {
    if (!script.metadata || !script.segments || script.segments.length === 0) {
      throw new Error("脚本格式不正确：缺少 metadata 或 segments");
    }

    if (
      !script.metadata.title?.trim() ||
      !script.metadata.description?.trim() ||
      !script.metadata.generatedAt ||
      typeof script.metadata.duration !== "number" ||
      !Number.isFinite(script.metadata.duration) ||
      script.metadata.duration <= 0
    ) {
      throw new Error("脚本格式不正确：metadata 缺少必需字段");
    }

    if (Number.isNaN(new Date(script.metadata.generatedAt).getTime())) {
      throw new Error("脚本格式不正确：generatedAt 不是合法时间");
    }

    for (const segment of script.segments) {
      if (
        !segment.type ||
        !segment.speaker ||
        !segment.text ||
        !segment.timing
      ) {
        throw new Error("脚本格式不正确：segment 缺少必需字段");
      }

      if (!["intro", "topic", "qa", "outro"].includes(segment.type)) {
        throw new Error("脚本格式不正确：segment.type 非法");
      }

      if (!["host", "guest"].includes(segment.speaker)) {
        throw new Error("脚本格式不正确：segment.speaker 非法");
      }

      if (
        typeof segment.timing.pauseBefore !== "number" ||
        typeof segment.timing.pauseAfter !== "number" ||
        segment.timing.pauseBefore < 0 ||
        segment.timing.pauseAfter < 0
      ) {
        throw new Error("脚本格式不正确：timing 字段非法");
      }

      if (
        segment.timing.emphasis &&
        !segment.timing.emphasis.every((item) => typeof item === "string")
      ) {
        throw new Error("脚本格式不正确：emphasis 字段非法");
      }

      if (
        segment.metadata?.relatedPRs &&
        !segment.metadata.relatedPRs.every((item) => Number.isInteger(item))
      ) {
        throw new Error("脚本格式不正确：relatedPRs 必须为数字数组");
      }

      if (
        segment.metadata?.relatedIssues &&
        !segment.metadata.relatedIssues.every((item) => Number.isInteger(item))
      ) {
        throw new Error("脚本格式不正确：relatedIssues 必须为数字数组");
      }
    }
  }

  private validateScriptQuality(
    script: PodcastScript,
    summary: SummaryStageResult,
    grouped: GroupedStageResult,
  ): void {
    const allItemIds = new Set(summary.items.map((item) => item.id));
    const referencedItemIds = new Set<string>();

    for (const segment of script.segments) {
      if (segment.metadata?.relatedPRs) {
        for (const prNumber of segment.metadata.relatedPRs) {
          const itemId = `pr-${prNumber}`;
          if (allItemIds.has(itemId)) {
            referencedItemIds.add(itemId);
          }
        }
      }
      if (segment.metadata?.relatedIssues) {
        for (const issueNumber of segment.metadata.relatedIssues) {
          const itemId = `issue-${issueNumber}`;
          if (allItemIds.has(itemId)) {
            referencedItemIds.add(itemId);
          }
        }
      }
    }

    const unreferencedCount = allItemIds.size - referencedItemIds.size;
    if (unreferencedCount > 5) {
      logger.warn(
        `质量警告：有 ${unreferencedCount} 条变更未在脚本中引用（允许 5 条以内）`,
      );
    }

    const breakingItems = summary.items.filter((item) => item.breakingChange);
    const breakingMentioned = breakingItems.filter((item) =>
      referencedItemIds.has(item.id),
    );
    const breakingCoverage =
      breakingItems.length > 0
        ? (breakingMentioned.length / breakingItems.length) * 100
        : 100;

    if (breakingCoverage < 80) {
      logger.warn(
        `质量警告：breaking changes 覆盖率仅 ${breakingCoverage.toFixed(0)}%（${breakingMentioned.length}/${breakingItems.length}），建议至少 80%`,
      );
    }

    const hasIntro = script.segments.some((seg) => seg.type === "intro");
    const hasOutro = script.segments.some((seg) => seg.type === "outro");
    const hasTopics = script.segments.some(
      (seg) => seg.type === "topic" || seg.type === "qa",
    );

    if (!hasIntro || !hasOutro || !hasTopics) {
      logger.warn("质量警告：脚本结构不完整（缺少 intro/topics/outro）");
    }

    logger.info(
      `脚本质量检查：引用 ${referencedItemIds.size}/${allItemIds.size} 条变更，breaking changes 覆盖率 ${breakingCoverage.toFixed(0)}%`,
    );
  }
}
