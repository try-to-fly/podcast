// Release Note 处理器

import { BaseProcessor } from './base.js';
import { RawReleaseData } from '../types/raw-data.js';
import { PodcastScript } from '../types/podcast-script.js';
import { LLMClient } from './llm/client.js';
import { buildScriptGenerationPrompt } from './llm/prompts.js';
import { logger } from '../utils/logger.js';

interface JSONLLMClient {
  generateJSON<T>(
    prompt: string,
    options?: {
      model?: string;
      temperature?: number;
      maxTokens?: number;
      timeout?: number;
      stream?: boolean;
      onProgress?: (chunk: string) => void;
    },
  ): Promise<T>;
}

export class ReleaseProcessor extends BaseProcessor<RawReleaseData, PodcastScript> {
  private llmClient: JSONLLMClient;
  private model: string;

  constructor(
    apiKey: string,
    model: string,
    baseUrl?: string,
    llmClient?: JSONLLMClient,
  ) {
    super();
    this.model = model;
    this.llmClient = llmClient || new LLMClient(apiKey, baseUrl);
  }

  async process(input: RawReleaseData): Promise<PodcastScript> {
    logger.startSpinner('正在使用 LLM 生成播客脚本...');

    try {
      // 构建 Prompt
      const prompt = buildScriptGenerationPrompt(input);

      // 调用 LLM 生成脚本
      const script = await this.llmClient.generateJSON<PodcastScript>(prompt, {
        model: this.model,
        temperature: 0.7,
        stream: true,
      });

      // 验证脚本格式
      this.validateScript(script);

      logger.succeedSpinner(`成功生成播客脚本，共 ${script.segments.length} 个片段`);
      return script;
    } catch (error: any) {
      logger.failSpinner('生成播客脚本失败');
      throw error;
    }
  }

  /**
   * 验证脚本格式
   */
  private validateScript(script: PodcastScript): void {
    if (!script.metadata || !script.segments) {
      throw new Error('脚本格式不正确：缺少 metadata 或 segments');
    }

    if (!Array.isArray(script.segments) || script.segments.length === 0) {
      throw new Error('脚本格式不正确：segments 必须是非空数组');
    }

    for (const segment of script.segments) {
      if (!segment.type || !segment.speaker || !segment.text || !segment.timing) {
        throw new Error('脚本格式不正确：segment 缺少必需字段');
      }
    }
  }
}
