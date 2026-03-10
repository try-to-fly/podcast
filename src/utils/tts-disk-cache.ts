import { createHash } from 'crypto';
import { promises as fs } from 'fs';
import { join } from 'path';
import { inferVoiceLanguage, TTSOptions, TTSClient } from '../synthesizers/tts-client.js';

const DEFAULT_OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
const CACHE_VERSION = 1;

export interface TTSDiskCacheOptions {
  /**
   * 是否启用片段缓存（默认启用）。
   */
  enabled?: boolean;
  /**
   * 缓存目录（建议放在 data/cache/tts）。
   */
  cacheDir: string;
  /**
   * 强制重新合成并覆盖缓存。
   */
  force?: boolean;
}

export function computeTTSCacheKey(text: string, options: TTSOptions): string {
  const normalizedText = normalizeText(text);
  const normalizedSpeed = normalizeProsodyValue(options.speed);
  const normalizedPitch = normalizeProsodyValue(options.pitch);

  const payload = {
    v: CACHE_VERSION,
    text: normalizedText,
    voice: options.voice,
    lang: options.lang || inferVoiceLanguage(options.voice),
    outputFormat: options.outputFormat || DEFAULT_OUTPUT_FORMAT,
    speed: normalizedSpeed,
    pitch: normalizedPitch,
  };

  return createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32);
}

export async function synthesizeWithDiskCache(
  ttsClient: Pick<TTSClient, 'synthesize'>,
  text: string,
  outputPath: string,
  ttsOptions: TTSOptions,
  cacheOptions: TTSDiskCacheOptions,
): Promise<{ audioPath: string; cacheHit: boolean }> {
  const enabled = cacheOptions.enabled !== false;

  if (!enabled) {
    await ttsClient.synthesize(text, outputPath, ttsOptions);
    return { audioPath: outputPath, cacheHit: false };
  }

  await fs.mkdir(cacheOptions.cacheDir, { recursive: true });

  const key = computeTTSCacheKey(text, ttsOptions);
  const cachedPath = join(cacheOptions.cacheDir, `${key}.mp3`);

  if (!cacheOptions.force && (await fileExists(cachedPath))) {
    return { audioPath: cachedPath, cacheHit: true };
  }

  const tmpPath = join(
    cacheOptions.cacheDir,
    `${key}.tmp.${process.pid}.${Date.now()}.mp3`,
  );

  await ttsClient.synthesize(text, tmpPath, ttsOptions);

  if (!cacheOptions.force && (await fileExists(cachedPath))) {
    await safeUnlink(tmpPath);
    return { audioPath: cachedPath, cacheHit: true };
  }

  await replaceFile(tmpPath, cachedPath);
  return { audioPath: cachedPath, cacheHit: false };
}

function normalizeText(text: string): string {
  return text.replace(/\r\n/g, '\n').trim();
}

function normalizeProsodyValue(value?: number): number {
  if (value === undefined || Number.isNaN(value)) {
    return 1;
  }
  return value;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await fs.stat(path);
    return true;
  } catch (error: any) {
    if (error?.code === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

async function safeUnlink(path: string): Promise<void> {
  try {
    await fs.unlink(path);
  } catch (error: any) {
    if (error?.code === 'ENOENT') {
      return;
    }
    throw error;
  }
}

async function replaceFile(from: string, to: string): Promise<void> {
  try {
    await fs.rename(from, to);
  } catch (error: any) {
    if (error?.code === 'EEXIST') {
      await safeUnlink(to);
      await fs.rename(from, to);
      return;
    }
    throw error;
  }
}

