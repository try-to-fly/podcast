// Edge TTS 客户端

import { EdgeTTS } from 'node-edge-tts';
import { promises as fs } from 'fs';
import { dirname, join } from 'path';

const DEFAULT_OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
const DEFAULT_TIMEOUT_MS = 90_000;
const BASE_TIMEOUT_MS = 20_000;
const TIMEOUT_PER_CHAR_MS = 250;

export interface TTSOptions {
  voice: string;
  speed?: number;
  pitch?: number;
  lang?: string;
  outputFormat?: string;
  proxy?: string;
  timeout?: number;
}

export function toEdgeProsodyValue(value?: number): string {
  if (value === undefined || Number.isNaN(value) || value === 1) {
    return 'default';
  }

  const percent = Math.round((value - 1) * 100);
  if (percent === 0) {
    return 'default';
  }

  return `${percent > 0 ? '+' : ''}${percent}%`;
}

export function inferVoiceLanguage(voice: string): string {
  const match = voice.match(/^([a-z]{2}-[A-Z]{2})-/);
  return match?.[1] || 'zh-CN';
}

export function resolveTimeoutMs(text: string, timeout?: number, speed = 1): number {
  const safeSpeed = speed > 0 ? speed : 1;
  const contentLength = text.replace(/\s+/g, '').length;
  const estimated = BASE_TIMEOUT_MS + Math.ceil((contentLength * TIMEOUT_PER_CHAR_MS) / safeSpeed);

  return Math.max(DEFAULT_TIMEOUT_MS, timeout || 0, estimated);
}

export class TTSClient {
  /**
   * 将文本转换为音频
   */
  async synthesize(text: string, outputPath: string, options: TTSOptions): Promise<void> {
    const normalizedText = normalizeText(text);
    const timeout = resolveTimeoutMs(normalizedText, options.timeout, options.speed);

    await fs.mkdir(dirname(outputPath), { recursive: true });

    const client = new EdgeTTS({
      voice: options.voice,
      lang: options.lang || inferVoiceLanguage(options.voice),
      outputFormat: options.outputFormat || DEFAULT_OUTPUT_FORMAT,
      proxy: options.proxy,
      timeout,
      rate: toEdgeProsodyValue(options.speed),
      pitch: toEdgeProsodyValue(options.pitch),
    });

    try {
      await client.ttsPromise(normalizedText, outputPath);
    } catch (error) {
      throw new Error(
        `Edge TTS 合成失败（voice=${options.voice}, timeout=${timeout}ms）: ${toErrorMessage(error)}`,
      );
    }
  }

  /**
   * 批量合成音频片段
   */
  async synthesizeBatch(
    segments: Array<{ text: string; voice: string }>,
    outputDir: string,
    options?: Omit<TTSOptions, 'voice'>
  ): Promise<string[]> {
    const filePaths: string[] = [];

    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      const outputPath = join(outputDir, `segment-${i}.mp3`);

      await this.synthesize(segment.text, outputPath, {
        ...options,
        voice: segment.voice,
      });

      filePaths.push(outputPath);
    }

    return filePaths;
  }
}

function normalizeText(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (typeof error === 'string' && error.trim()) {
    return error;
  }

  if (error && typeof error === 'object') {
    return JSON.stringify(error);
  }

  return '未知错误';
}
