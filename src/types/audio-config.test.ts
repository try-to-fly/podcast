import { describe, expect, it } from 'vitest';
import { DEFAULT_AUDIO_CONFIG, normalizeAudioConfig } from './audio-config.js';

describe('audio-config', () => {
  it('会把旧版 OpenAI 音色配置迁移成 Edge 默认音色', () => {
    const normalized = normalizeAudioConfig({
      tts: {
        provider: 'openai',
        voices: {
          host: 'alloy',
          guest: 'echo',
        },
        speed: 1,
        pitch: 1,
      },
    });

    expect(normalized.tts.provider).toBe('edge');
    expect(normalized.tts.voices).toEqual(DEFAULT_AUDIO_CONFIG.tts.voices);
  });

  it('会保留用户已经配置好的 Edge 音色和其他参数', () => {
    const normalized = normalizeAudioConfig({
      tts: {
        provider: 'edge',
        voices: {
          host: 'zh-CN-XiaoyiNeural',
          guest: 'zh-CN-YunyangNeural',
        },
        speed: 1.1,
        pitch: 0.9,
      },
      timing: {
        defaultPause: 500,
        topicTransition: 1500,
        qaGap: 600,
      },
      transition: {
        introText: '  欢迎收听本期节目  ',
        outroText: '感谢你的收听，下期再见  ',
      },
    });

    expect(normalized.tts.voices.host).toBe('zh-CN-XiaoyiNeural');
    expect(normalized.tts.voices.guest).toBe('zh-CN-YunyangNeural');
    expect(normalized.tts.speed).toBe(1.1);
    expect(normalized.timing.qaGap).toBe(600);
    expect(normalized.transition.introText).toBe('欢迎收听本期节目');
    expect(normalized.transition.outroText).toBe('感谢你的收听，下期再见');
  });
});
