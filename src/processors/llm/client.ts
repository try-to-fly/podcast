// LLM API 客户端

import OpenAI from 'openai';

export class LLMClient {
  private client: OpenAI;

  constructor(apiKey: string, baseUrl?: string) {
    this.client = new OpenAI({
      apiKey,
      ...(baseUrl && { baseURL: baseUrl })
    });
  }

  async chat(messages: { role: string; content: string }[], options?: {
    model?: string;
    temperature?: number;
    maxTokens?: number;
  }): Promise<string> {
    const response = await this.client.chat.completions.create({
      model: options?.model || 'gpt-4-turbo-preview',
      messages: messages as any,
      temperature: options?.temperature || 0.7,
      max_tokens: options?.maxTokens || 4000
    });

    return response.choices[0]?.message?.content || '';
  }

  async generateJSON<T>(prompt: string, options?: {
    model?: string;
    temperature?: number;
  }): Promise<T> {
    const response = await this.chat([
      { role: 'system', content: '你是一位专业的播客编剧。请以 JSON 格式输出结果。' },
      { role: 'user', content: prompt }
    ], {
      ...options,
      temperature: options?.temperature || 0.5
    });

    // 提取 JSON（可能被包裹在 ```json 代码块中）
    const jsonMatch = response.match(/```json\s*([\s\S]*?)\s*```/) || response.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      throw new Error('LLM 未返回有效的 JSON 格式');
    }

    const jsonStr = jsonMatch[1] || jsonMatch[0];
    return JSON.parse(jsonStr);
  }
}
