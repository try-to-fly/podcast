// TTS API 客户端

import OpenAI from 'openai';
import { promises as fs } from 'fs';
import { join } from 'path';

export interface TTSOptions {
  voice: string;
  speed?: number;
  model?: 'tts-1' | 'tts-1-hd';
}

export class TTSClient {
  private client: OpenAI;

  constructor(apiKey: string) {
    this.client = new OpenAI({ apiKey });
  }

  /**
   * 将文本转换为音频
   */
  async synthesize(text: string, outputPath: string, options: TTSOptions): Promise<void> {
    const response = await this.client.audio.speech.create({
      model: options.model || 'tts-1',
      voice: options.voice as any,
      input: text,
      speed: options.speed || 1.0
    });

    const buffer = Buffer.from(await response.arrayBuffer());
    await fs.writeFile(outputPath, buffer);
  }

  /**
   * 批量合成音频片段
   */
  async synthesizeBatch(
    segments: Array<{ text: string; voice: string }>,
    outputDir: string,
    options?: { speed?: number; model?: 'tts-1' | 'tts-1-hd' }
  ): Promise<string[]> {
    const filePaths: string[] = [];

    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      const outputPath = join(outputDir, `segment-${i}.mp3`);

      await this.synthesize(segment.text, outputPath, {
        voice: segment.voice,
        speed: options?.speed,
        model: options?.model
      });

      filePaths.push(outputPath);
    }

    return filePaths;
  }
}
