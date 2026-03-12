import { describe, expect, it } from 'vitest';
import { ReleasePreprocessor } from './preprocessor.js';
import { LLMFilterService, LLMFilterEvaluation } from './llm-filter.js';
import { RawReleaseData } from '../types/raw-data.js';
import { PreprocessedReleaseItem } from '../types/processing.js';

class MockLLMFilterService extends LLMFilterService {
  constructor() {
    super('mock-key', 'mock-model', undefined, undefined, undefined);
  }

  async evaluateCandidates(
    candidates: PreprocessedReleaseItem[],
  ): Promise<Map<string, LLMFilterEvaluation>> {
    const evaluations = new Map<string, LLMFilterEvaluation>();

    for (const candidate of candidates) {
      // 模拟 LLM 评估：保留所有非 issue-20 的条目
      const keep = candidate.id !== 'issue-20';
      evaluations.set(candidate.id, {
        id: candidate.id,
        score: keep ? 75 : 30,
        keep,
        reason: keep ? '有价值的变更' : '已被 PR 覆盖',
      });
    }

    return evaluations;
  }
}

function createRawData(): RawReleaseData {
  return {
    source: 'github-release',
    metadata: {
      repository: 'acme/widget',
      version: 'v1.2.3',
      publishedAt: '2026-03-10T00:00:00Z',
      url: 'https://example.com/releases/v1.2.3'
    },
    releaseNote: {
      body: [
        '### Changes',
        '- CLI/backup: add backup create and restore flow. (#10) Fixes #20.',
        '- Docs/setup: update README wording. (#30)',
        '- Browser/CDP: normalize debugger URL handling. (#40)',
        '- macOS/remote: preserve gateway token config values. (#11, supersedes #9)',
        '',
        '### Fixes',
        '- Gateway/auth: tighten permission checks. (#50)',
        '',
        '### Breaking Changes',
        '- API/contracts: rename the sync endpoint to /v2/sync.',
      ].join('\n'),
      categories: {
        changes: [],
        breaking: [],
        fixes: []
      }
    },
    details: {
      'pr-10': {
        type: 'pr',
        number: 10,
        title: 'feat: add backup create and restore flow',
        body: [
          '## Change Type (select all)',
          '- [x] Feature',
          '',
          '## User-visible / Behavior Changes',
          '- Add local backup create command.',
          '- Add restore support for local backups.',
        ].join('\n'),
        author: 'alice',
        labels: ['cli', 'size: L'],
        commits: 4,
        filesChanged: 12,
        additions: 450,
        deletions: 32,
      },
      'issue-20': {
        type: 'issue',
        number: 20,
        title: 'backup command does not restore local state',
        body: 'Users need a restore flow after creating backups.',
        author: 'bob',
        labels: ['bug'],
        comments: [],
      },
      'pr-30': {
        type: 'pr',
        number: 30,
        title: 'docs: update README wording',
        body: [
          '## Change Type (select all)',
          '- [x] Docs',
        ].join('\n'),
        author: 'dependabot[bot]',
        labels: ['docs'],
        commits: 1,
        filesChanged: 1,
        additions: 10,
        deletions: 2,
      },
      'pr-40': {
        type: 'pr',
        number: 40,
        title: 'fix(browser): normalize debugger URL handling',
        body: [
          '## Change Type (select all)',
          '- [x] Bug fix',
          '',
          '## User-visible / Behavior Changes',
          '- Fix browser debugger URL normalization for CDP.',
        ].join('\n'),
        author: 'carol',
        labels: ['browser'],
        commits: 2,
        filesChanged: 5,
        additions: 120,
        deletions: 18,
      },
      'pr-11': {
        type: 'pr',
        number: 11,
        title: 'macOS: preserve gateway token config values',
        body: [
          '## Change Type (select all)',
          '- [x] Bug fix',
          '',
          '## User-visible / Behavior Changes',
          '- Keep existing remote gateway token values unless users edit them.',
        ].join('\n'),
        author: 'dora',
        labels: ['app: macos'],
        commits: 3,
        filesChanged: 8,
        additions: 180,
        deletions: 40,
      },
      'pr-9': {
        type: 'pr',
        number: 9,
        title: 'macOS: add remote gateway token field',
        body: [
          '## Change Type (select all)',
          '- [x] Bug fix',
        ].join('\n'),
        author: 'erin',
        labels: ['app: macos'],
        commits: 2,
        filesChanged: 7,
        additions: 110,
        deletions: 25,
      },
      'pr-50': {
        type: 'pr',
        number: 50,
        title: 'auth: tighten permission checks for shared routes',
        body: [
          '## Change Type (select all)',
          '- [x] Security hardening',
          '',
          '## User-visible / Behavior Changes',
          '- Enforce stricter allowlist checks for shared gateway routes.',
        ].join('\n'),
        author: 'frank',
        labels: ['gateway'],
        commits: 2,
        filesChanged: 6,
        additions: 90,
        deletions: 14,
      },
      'pr-60': {
        type: 'pr',
        number: 60,
        title: 'fix(memory): preserve BM25 ordering',
        body: [
          '## Change Type (select all)',
          '- [x] Bug fix',
          '',
          '## User-visible / Behavior Changes',
          '- Restore correct BM25 ordering in hybrid search.',
        ].join('\n'),
        author: 'grace',
        labels: ['channel: googlechat', 'extensions: memory-core', 'size: XS'],
        commits: 1,
        filesChanged: 3,
        additions: 42,
        deletions: 7,
      },
    }
  };
}

describe('ReleasePreprocessor', () => {
  it('会从 release body 恢复条目并生成预处理结果', async () => {
    const mockLLMFilter = new MockLLMFilterService();
    const result = await new ReleasePreprocessor(mockLLMFilter).process(createRawData());

    expect(result.summary.totalCandidates).toBeGreaterThanOrEqual(7);
    expect(result.summary.breakingCount).toBe(1);
    expect(result.summary.byCategory.CLI).toBe(1);
    expect(result.items.some((item) => item.sourceType === 'release-note' && item.breakingChange)).toBe(true);
  });

  it('会使用 LLM 过滤低价值条目', async () => {
    const mockLLMFilter = new MockLLMFilterService();
    const result = await new ReleasePreprocessor(mockLLMFilter).process(createRawData());
    const keptIds = new Set(result.items.map((item) => item.id));
    const filteredIds = new Set(result.filteredOut.map((item) => item.id));

    expect(keptIds.has('pr-10')).toBe(true);
    expect(keptIds.has('pr-40')).toBe(true);
    expect(keptIds.has('pr-11')).toBe(true);
    expect(filteredIds.has('issue-20')).toBe(true);
  });

  it('分类会优先使用 release note 前缀，其次才是标题和高置信标签', async () => {
    const mockLLMFilter = new MockLLMFilterService();
    const result = await new ReleasePreprocessor(mockLLMFilter).process(createRawData());

    const pr50 = result.items.find((item) => item.id === 'pr-50');
    const pr60 = result.items.find((item) => item.id === 'pr-60');

    expect(pr50?.category).toBe('Gateway');
    expect(pr60?.category).toBe('Memory');
  });
});
