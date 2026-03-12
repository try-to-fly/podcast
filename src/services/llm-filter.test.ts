import { describe, expect, it } from 'vitest';
import { LLMFilterService } from './llm-filter.js';
import { PreprocessedReleaseItem } from '../types/processing.js';

function createCandidates(): PreprocessedReleaseItem[] {
  return [
    {
      id: 'pr-1',
      sourceType: 'pr',
      number: 1,
      title: 'feat: add backup flow',
      summary: 'Add backup create and verify flow.',
      author: 'alice',
      labels: ['cli'],
      category: 'CLI',
      changeType: 'feature',
      keywords: ['backup', 'cli'],
      breakingChange: false,
      priorityScore: 80,
      releaseSection: 'changes',
      sourceReferences: {
        detailKey: 'pr-1',
        releaseNoteText: 'CLI/backup: add backup flow (#1)',
        relatedPRs: [1],
        relatedIssues: [],
      },
    },
  ];
}

describe('LLMFilterService', () => {
  it('会使用流式 JSON 评估候选条目', async () => {
    const calls: Array<{ options?: { stream?: boolean } }> = [];
    const fakeClient = {
      async generateJSON<T>(
        _prompt?: string,
        options?: { stream?: boolean },
      ): Promise<T> {
        calls.push({ options });
        return {
          evaluations: [
            {
              id: 'pr-1',
              score: 80,
              keep: true,
              reason: '用户可感知的功能更新',
            },
          ],
        } as T;
      },
    };

    const service = new LLMFilterService(
      'test-key',
      'test-model',
      undefined,
      fakeClient,
      undefined,
    );

    const result = await service.evaluateCandidates(createCandidates());

    expect(result.get('pr-1')?.keep).toBe(true);
    expect(calls[0]?.options?.stream).toBe(true);
  });
});
