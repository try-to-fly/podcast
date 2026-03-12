// LLM API 客户端

import OpenAI from 'openai';

export class LLMClient {
  private client: OpenAI;

  constructor(apiKey: string, baseUrl?: string) {
    this.client = new OpenAI({
      apiKey,
      ...(baseUrl && { baseURL: baseUrl }),
      timeout: 300000,      // 5分钟超时
      maxRetries: 2,        // SDK 内置重试2次
    });
  }

  async chat(messages: { role: string; content: string }[], options?: {
    model?: string;
    temperature?: number;
    maxTokens?: number;
    timeout?: number;
  }): Promise<string> {
    const model = this.resolveModel(options?.model);
    const response = await this.client.chat.completions.create(
      {
        model,
        messages: messages as any,
        temperature: options?.temperature || 0.7,
        max_tokens: options?.maxTokens || 4000,
      },
      {
        timeout: options?.timeout || 300000,
      }
    );

    return response.choices[0]?.message?.content || '';
  }

  async generateJSON<T>(prompt: string, options?: {
    systemPrompt?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
    timeout?: number;
    stream?: boolean;
    onProgress?: (chunk: string) => void;
  }): Promise<T> {
    if (options?.stream ?? true) {
      return this.generateJSONStream<T>(prompt, options);
    }

    const response = await this.chat([
      {
        role: 'system',
        content: options?.systemPrompt || '你是一位专业的播客编剧。请以 JSON 格式输出结果。'
      },
      { role: 'user', content: prompt }
    ], {
      ...options,
      temperature: options?.temperature ?? 0.5,
      maxTokens: options?.maxTokens,
      timeout: options?.timeout,
    });

    return this.extractJSON<T>(response);
  }

  private async generateJSONStream<T>(prompt: string, options: {
    systemPrompt?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
    timeout?: number;
    onProgress?: (chunk: string) => void;
  }): Promise<T> {
    const model = this.resolveModel(options.model);
    const stream = await this.client.chat.completions.create(
      {
        model,
        messages: [
          {
            role: 'system',
            content: options.systemPrompt || '你是一位专业的播客编剧。请以 JSON 格式输出结果。'
          },
          { role: 'user', content: prompt }
        ],
        temperature: options.temperature ?? 0.5,
        max_tokens: options.maxTokens || 4000,
        stream: true,
      },
      {
        timeout: options.timeout || 300000,
      }
    );

    let fullResponse = '';

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.delta?.content || '';
      if (content) {
        fullResponse += content;
        if (options.onProgress) {
          options.onProgress(content);
        }
      }
    }

    return this.extractJSON<T>(fullResponse);
  }

  private resolveModel(model?: string): string {
    if (typeof model !== 'string' || !model.trim()) {
      throw new Error('LLM 模型未指定，请显式传入 model');
    }

    return model;
  }

  private extractJSON<T>(response: string): T {
    const trimmed = response.trim();
    const direct = this.tryParseJSON<T>(trimmed);
    if (direct) {
      return direct;
    }

    const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
    if (fencedMatch?.[1]) {
      const fenced = this.tryParseJSON<T>(fencedMatch[1].trim());
      if (fenced) {
        return fenced;
      }
    }

    const extracted = this.findBalancedJSON(trimmed);
    if (extracted) {
      const parsed = this.tryParseJSON<T>(extracted);
      if (parsed) {
        return parsed;
      }
    }

    throw new Error('LLM 未返回有效的 JSON 格式');
  }

  private tryParseJSON<T>(text: string): T | null {
    try {
      return JSON.parse(text) as T;
    } catch {
      return null;
    }
  }

  private findBalancedJSON(text: string): string | null {
    const startIndex = [...text].findIndex((char) => char === '{' || char === '[');
    if (startIndex < 0) {
      return null;
    }

    const stack: string[] = [];
    let inString = false;
    let escaped = false;

    for (let index = startIndex; index < text.length; index++) {
      const char = text[index];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === '"') {
          inString = false;
        }
        continue;
      }

      if (char === '"') {
        inString = true;
        continue;
      }

      if (char === '{' || char === '[') {
        stack.push(char);
      } else if (char === '}' || char === ']') {
        const last = stack.pop();
        if (!last) {
          return null;
        }

        const matches =
          (last === '{' && char === '}') ||
          (last === '[' && char === ']');

        if (!matches) {
          return null;
        }

        if (stack.length === 0) {
          return text.slice(startIndex, index + 1);
        }
      }
    }

    return null;
  }
}
