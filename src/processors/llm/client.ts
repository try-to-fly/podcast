// LLM API 客户端

import axios, { AxiosError } from 'axios';

export class LLMClient {
  private apiKey: string;
  private baseUrl: string;
  private timeout: number;
  private maxRetries: number;

  constructor(apiKey: string, baseUrl?: string) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl || 'https://api.openai.com/v1';
    this.timeout = 300000;  // 5分钟
    this.maxRetries = 2;
  }

  private async makeRequest(data: any, timeout?: number): Promise<any> {
    const url = `${this.baseUrl}/chat/completions`;

    let lastError: any;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await axios.post(url, data, {
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          timeout: timeout || this.timeout,
        });
        return response.data;
      } catch (error) {
        lastError = error;
        if (attempt < this.maxRetries && this.isRetryableError(error)) {
          await this.delay(1000 * Math.pow(2, attempt)); // 指数退避
          continue;
        }
        throw this.handleError(error);
      }
    }
    throw this.handleError(lastError);
  }

  private isRetryableError(error: any): boolean {
    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      if (status && [429, 500, 502, 503, 504].includes(status)) {
        return true;
      }
      const code = error.code;
      if (code && ['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ENOTFOUND'].includes(code)) {
        return true;
      }
    }
    return false;
  }

  private handleError(error: any): Error {
    if (axios.isAxiosError(error)) {
      if (error.response) {
        const message = error.response.data?.error?.message || error.response.data?.message || error.message;
        const details = JSON.stringify(error.response.data);
        return new Error(`OpenAI API Error (${error.response.status}): ${message}\nDetails: ${details}`);
      } else if (error.request) {
        return new Error(`Network Error: ${error.message}`);
      }
    }
    return error;
  }

  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  async chat(messages: { role: string; content: string }[], options?: {
    model?: string;
    temperature?: number;
    maxTokens?: number;
    timeout?: number;  // 支持动态超时配置
  }): Promise<string> {
    const data = {
      model: options?.model || 'gpt-4-turbo-preview',
      messages: messages,
      temperature: options?.temperature || 0.7,
      max_tokens: options?.maxTokens || 4000,
    };

    const response = await this.makeRequest(data, options?.timeout);
    return response.choices[0]?.message?.content || '';
  }

  async generateJSON<T>(prompt: string, options?: {
    systemPrompt?: string;
    model?: string;
    temperature?: number;
    maxTokens?: number;
    timeout?: number;  // 支持动态超时配置
    stream?: boolean;  // 是否使用流式输出
    onProgress?: (chunk: string) => void;  // 流式输出回调
  }): Promise<T> {
    if (options?.stream) {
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
      timeout: options?.timeout,  // 传递超时配置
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
    const url = `${this.baseUrl}/chat/completions`;
    const data = {
      model: options.model || 'gpt-4-turbo-preview',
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
    };

    let fullResponse = '';

    try {
      const response = await axios.post(url, data, {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: options.timeout || this.timeout,
        responseType: 'stream',
      });

      return new Promise((resolve, reject) => {
        response.data.on('data', (chunk: Buffer) => {
          const lines = chunk.toString().split('\n').filter(line => line.trim() !== '');

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6);
              if (data === '[DONE]') {
                continue;
              }

              try {
                const parsed = JSON.parse(data);
                const content = parsed.choices?.[0]?.delta?.content || '';
                if (content) {
                  fullResponse += content;
                  if (options.onProgress) {
                    options.onProgress(content);
                  }
                }
              } catch (e) {
                // 忽略解析错误
              }
            }
          }
        });

        response.data.on('end', () => {
          try {
            const result = this.extractJSON<T>(fullResponse);
            resolve(result);
          } catch (error) {
            reject(error);
          }
        });

        response.data.on('error', (error: Error) => {
          reject(this.handleError(error));
        });
      });
    } catch (error) {
      throw this.handleError(error);
    }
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
