import { describe, expect, it } from 'vitest';
import { ShowNotesGenerator } from './show-notes-generator.js';
import { PodcastScript } from '../types/podcast-script.js';

function createScript(): PodcastScript {
  return {
    metadata: {
      title: 'OpenClaw v2026.3.11 更新解读',
      description: '重点讲认证、配置和 Telegram 协作体验。',
      duration: 420,
      generatedAt: '2026-03-12T00:00:00Z',
    },
    segments: [
      {
        type: 'intro',
        speaker: 'host',
        text: '今天重点看升级时最容易踩坑的几条变化。',
        timing: { pauseBefore: 0, pauseAfter: 600 },
      },
      {
        type: 'topic',
        speaker: 'host',
        text: '先看 Gateway 认证和 SecretRef。',
        timing: { pauseBefore: 900, pauseAfter: 700 },
        metadata: { category: 'Gateway', relatedPRs: [35094] },
      },
      {
        type: 'qa',
        speaker: 'guest',
        text: '这部分主要解释认证模式、配置校验和失败时的安全语义。',
        timing: { pauseBefore: 0, pauseAfter: 500 },
        metadata: { category: 'Gateway', relatedPRs: [35094, 9040] },
      },
    ],
  };
}

describe('ShowNotesGenerator', () => {
  it('会生成并归一化 show notes', async () => {
    const calls: Array<{ options?: { stream?: boolean } }> = [];
    const fakeClient = {
      async generateJSON<T>(
        _prompt?: string,
        options?: { stream?: boolean },
      ) {
        calls.push({ options });
        return {
          title: '升级前先看这几件事',
          overview: '这期聚焦升级时最该先检查的认证、配置和协作链路。',
          highlights: ['认证配置更严格', '配置失败改成明确报错', 'Telegram 协作线程更完整'],
          generatedAt: 'invalid-date',
        } as T;
      },
    };

    const generator = new ShowNotesGenerator('test-key', 'test-model', undefined, fakeClient);
    const result = await generator.generate(createScript());

    expect(result.title).toBe('升级前先看这几件事');
    expect(result.highlights).toHaveLength(3);
    expect(Number.isNaN(new Date(result.generatedAt).getTime())).toBe(false);
    expect(calls[0]?.options?.stream).toBe(true);

    const text = generator.renderText(result);
    expect(text).toContain('本期重点');
    expect(text).toContain('1. 认证配置更严格');
  });

  it('会在 highlights 缺失时回退到脚本文本', async () => {
    const fakeClient = {
      async generateJSON<T>() {
        return {
          title: '',
          overview: '',
          highlights: [],
          generatedAt: '2026-03-12T00:00:00Z',
        } as T;
      },
    };

    const generator = new ShowNotesGenerator('test-key', 'test-model', undefined, fakeClient);
    const result = await generator.generate(createScript());

    expect(result.title).toBe('OpenClaw v2026.3.11 更新解读 节目概要');
    expect(result.overview).toBe('重点讲认证、配置和 Telegram 协作体验。');
    expect(result.highlights.length).toBeGreaterThan(0);
  });
});
