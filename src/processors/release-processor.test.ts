import { describe, expect, it } from 'vitest';
import { ReleaseProcessor } from './release-processor.js';
import { RawReleaseData } from '../types/raw-data.js';

function createRawReleaseData(): RawReleaseData {
  return {
    source: 'github-release',
    metadata: {
      repository: 'openclaw/openclaw',
      version: 'v2026.3.8',
      publishedAt: '2026-03-10T00:00:00Z',
      url: 'https://example.com/release/v2026.3.8',
    },
    releaseNote: {
      body: '### Changes\n- CLI/backup: add backup flow (#1)',
      categories: {
        changes: [{ text: 'CLI/backup: add backup flow (#1)', references: ['#1'] }],
        breaking: [],
        fixes: [],
      },
    },
    details: {
      'pr-1': {
        type: 'pr',
        number: 1,
        title: 'feat: add backup flow',
        body: 'Add backup create and verify flow.',
        author: 'alice',
        labels: ['cli'],
        commits: 1,
        filesChanged: 3,
        additions: 42,
        deletions: 7,
      },
    },
  };
}

describe('ReleaseProcessor', () => {
  it('会使用流式 JSON 生成脚本，并透传传入模型', async () => {
    const calls: Array<{ options?: { stream?: boolean; model?: string } }> = [];
    const fakeClient = {
      async generateJSON<T>(
        _prompt?: string,
        options?: { stream?: boolean; model?: string },
      ): Promise<T> {
        calls.push({ options });
        return {
          metadata: {
            title: 'OpenClaw v2026.3.8 更新解读',
            description: '重点介绍备份能力。',
            duration: 180,
            generatedAt: '2026-03-10T00:00:00Z',
          },
          segments: [
            {
              type: 'intro',
              speaker: 'host',
              text: '今天聊聊 OpenClaw 的备份更新。',
              timing: { pauseBefore: 0, pauseAfter: 600 },
            },
          ],
        } as T;
      },
    };

    const processor = new ReleaseProcessor('test-key', 'user-selected-model', undefined, fakeClient);
    const script = await processor.process(createRawReleaseData());

    expect(script.segments).toHaveLength(1);
    expect(calls[0]?.options?.stream).toBe(true);
    expect(calls[0]?.options?.model).toBe('user-selected-model');
  });
});
