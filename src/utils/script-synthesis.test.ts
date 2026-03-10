import { describe, expect, it } from 'vitest';
import { PodcastScript } from '../types/podcast-script.js';
import { getSegmentsForSynthesis } from './script-synthesis.js';

describe('getSegmentsForSynthesis', () => {
  it('会在开头插入 title/description 的播报段', () => {
    const script = {
      metadata: {
        title: 'openclaw v2026.3.8 更新解读',
        description: '这一期聚焦可靠性与自动化链路修复。',
        duration: 180,
        generatedAt: '2026-03-10T00:00:00Z',
      },
      segments: [
        {
          type: 'intro',
          speaker: 'host',
          text: '正文开场。',
          timing: { pauseBefore: 0, pauseAfter: 500 },
        },
      ],
    } satisfies PodcastScript;

    const segments = getSegmentsForSynthesis(script);
    expect(segments).toHaveLength(2);
    expect(segments[0].speaker).toBe('host');
    expect(segments[0].type).toBe('intro');
    expect(segments[0].text).toContain(script.metadata.title);
    expect(segments[0].text).toContain(script.metadata.description);
    expect(segments[0].timing.pauseAfter).toBe(800);
    expect(segments[1].text).toBe('正文开场。');
  });

  it('当 title/description 都为空时，直接返回原 segments 引用', () => {
    const script = {
      metadata: {
        title: '  ',
        description: '',
        duration: 1,
        generatedAt: '2026-03-10T00:00:00Z',
      },
      segments: [
        {
          type: 'intro',
          speaker: 'host',
          text: '仅正文。',
          timing: { pauseBefore: 0, pauseAfter: 0 },
        },
      ],
    } satisfies PodcastScript;

    const segments = getSegmentsForSynthesis(script);
    expect(segments).toBe(script.segments);
  });
});

