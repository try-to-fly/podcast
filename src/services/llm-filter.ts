import { createHash } from "crypto";
import { LLMClient } from "../processors/llm/client.js";
import { FILTER_SYSTEM_PROMPT, buildFilterPrompt } from "../prompts/filter.js";
import { PreprocessedReleaseItem } from "../types/processing.js";
import { fileExists, readJSON, writeJSON } from "../utils/file-io.js";
import { logger } from "../utils/logger.js";

export interface LLMFilterEvaluation {
  id: string;
  score: number;
  keep: boolean;
  reason: string;
}

export interface LLMFilterResult {
  evaluations: LLMFilterEvaluation[];
}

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

export class LLMFilterService {
  private llmClient: JSONLLMClient;

  constructor(
    apiKey: string,
    private readonly model: string,
    baseUrl?: string,
    llmClient?: JSONLLMClient,
    private readonly cacheDir?: string,
  ) {
    this.llmClient = llmClient || new LLMClient(apiKey, baseUrl);
  }

  async evaluateCandidates(
    candidates: PreprocessedReleaseItem[],
  ): Promise<Map<string, LLMFilterEvaluation>> {
    if (candidates.length === 0) {
      return new Map();
    }

    logger.info(`使用 LLM 评估 ${candidates.length} 条候选变更...`);

    // 分批处理，每批最多 20 条，确保评估准确度
    const batchSize = 20;
    const batches: PreprocessedReleaseItem[][] = [];
    for (let i = 0; i < candidates.length; i += batchSize) {
      batches.push(candidates.slice(i, i + batchSize));
    }

    logger.info(`分为 ${batches.length} 批处理，每批最多 ${batchSize} 条`);

    const evaluationMap = new Map<string, LLMFilterEvaluation>();

    for (let i = 0; i < batches.length; i++) {
      const batch = batches[i];
      const batchKey = this.createBatchCacheKey(batch);

      // 尝试从缓存读取
      const cached = await this.tryReadBatchCache(batchKey);
      if (cached) {
        logger.info(`第 ${i + 1}/${batches.length} 批命中缓存（${batch.length} 条）`);
        for (const evaluation of cached) {
          evaluationMap.set(evaluation.id, evaluation);
        }
        continue;
      }

      logger.info(`正在评估第 ${i + 1}/${batches.length} 批（${batch.length} 条）...`);

      const prompt = buildFilterPrompt(batch);
      const result = await this.llmClient.generateJSON<LLMFilterResult>(prompt, {
        systemPrompt: FILTER_SYSTEM_PROMPT,
        model: this.model,
        temperature: 0.2,
        maxTokens: 4000,
        stream: true,
      });

      const batchEvaluations: LLMFilterEvaluation[] = [];
      for (const evaluation of result.evaluations || []) {
        if (evaluation.id) {
          evaluationMap.set(evaluation.id, evaluation);
          batchEvaluations.push(evaluation);
        }
      }

      // 保存批次缓存
      await this.saveBatchCache(batchKey, batchEvaluations);

      logger.info(`第 ${i + 1} 批完成，已评估 ${evaluationMap.size}/${candidates.length} 条`);
    }

    const kept = Array.from(evaluationMap.values()).filter((e) => e.keep).length;
    const filtered = evaluationMap.size - kept;
    logger.info(`LLM 评估完成：保留 ${kept} 条，过滤 ${filtered} 条`);

    return evaluationMap;
  }

  private createBatchCacheKey(batch: PreprocessedReleaseItem[]): string {
    const ids = batch.map((item) => item.id).sort().join(",");
    return createHash("sha256").update(ids).digest("hex").slice(0, 16);
  }

  private async tryReadBatchCache(
    batchKey: string,
  ): Promise<LLMFilterEvaluation[] | null> {
    if (!this.cacheDir) {
      return null;
    }

    const cachePath = `${this.cacheDir}/filter-batch-${batchKey}.json`;
    if (!(await fileExists(cachePath))) {
      return null;
    }

    try {
      const cached = await readJSON<LLMFilterEvaluation[]>(cachePath);
      return cached;
    } catch (error) {
      logger.warn(`批次缓存读取失败: ${error}`);
      return null;
    }
  }

  private async saveBatchCache(
    batchKey: string,
    evaluations: LLMFilterEvaluation[],
  ): Promise<void> {
    if (!this.cacheDir) {
      return;
    }

    const cachePath = `${this.cacheDir}/filter-batch-${batchKey}.json`;
    try {
      await writeJSON(cachePath, evaluations);
    } catch (error) {
      logger.warn(`批次缓存保存失败: ${error}`);
    }
  }
}
