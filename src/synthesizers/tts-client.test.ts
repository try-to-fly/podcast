import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'fs';
import { join } from 'path';
import {
  inferVoiceLanguage,
  resolveTimeoutMs,
  toEdgeProsodyValue,
  TTSClient,
} from './tts-client.js';

const { ttsPromiseMock, edgeTTSMock } = vi.hoisted(() => {
  const ttsPromise = vi.fn(async () => undefined);
  const edgeTTS = vi.fn().mockImplementation(() => ({
    ttsPromise,
  }));

  return {
    ttsPromiseMock: ttsPromise,
    edgeTTSMock: edgeTTS,
  };
});

vi.mock('node-edge-tts', () => ({
  EdgeTTS: edgeTTSMock,
}));

const testOutputDir = join(process.cwd(), 'data', 'temp', 'tts-client-test');

describe('tts-client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(async () => {
    await fs.rm(testOutputDir, { recursive: true, force: true });
  });

  it('会把数值速度和音调转换成 Edge prosody 参数', () => {
    expect(toEdgeProsodyValue()).toBe('default');
    expect(toEdgeProsodyValue(1)).toBe('default');
    expect(toEdgeProsodyValue(1.15)).toBe('+15%');
    expect(toEdgeProsodyValue(0.85)).toBe('-15%');
  });

  it('会从 voice 名称推导语言区域', () => {
    expect(inferVoiceLanguage('zh-CN-XiaoxiaoNeural')).toBe('zh-CN');
    expect(inferVoiceLanguage('en-US-AriaNeural')).toBe('en-US');
    expect(inferVoiceLanguage('custom-voice')).toBe('zh-CN');
  });

  it('会根据文本长度自动放大超时时间', () => {
    expect(resolveTimeoutMs('短句', 15000, 1)).toBe(90000);
    expect(resolveTimeoutMs('很长的文本'.repeat(100), 15000, 1)).toBeGreaterThan(90000);
  });

  it('会按 Edge TTS 所需参数创建客户端并清理文本', async () => {
    const client = new TTSClient();
    const outputPath = join(testOutputDir, 'segment-0.mp3');
    const text = '  第一行\r\n第二行  ';
    const normalizedText = '第一行\n第二行';

    await client.synthesize(text, outputPath, {
      voice: 'zh-CN-XiaoxiaoNeural',
      speed: 1.2,
      pitch: 0.9,
      proxy: 'http://127.0.0.1:7890',
      timeout: 15000,
    });

    expect(edgeTTSMock).toHaveBeenCalledWith({
      voice: 'zh-CN-XiaoxiaoNeural',
      lang: 'zh-CN',
      outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
      proxy: 'http://127.0.0.1:7890',
      timeout: resolveTimeoutMs(normalizedText, 15000, 1.2),
      rate: '+20%',
      pitch: '-10%',
    });
    expect(ttsPromiseMock).toHaveBeenCalledWith(normalizedText, outputPath);
  });
});
