import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { PodcastScript } from '../types/podcast-script.js';
import { PreprocessedReleaseData } from '../types/processing.js';
import { LLMPipeline, PipelineStagePaths } from './llm-pipeline.js';

const tempDirs: string[] = [];

function createPreprocessedData(): PreprocessedReleaseData {
  return {
    source: 'github-release',
    metadata: {
      repository: 'openclaw/openclaw',
      version: 'v2026.3.8',
      publishedAt: '2026-03-10T00:00:00Z',
      url: 'https://example.com/release/v2026.3.8',
      repoSlug: 'openclaw',
      preprocessedAt: '2026-03-10T00:00:00Z',
    },
    summary: {
      totalCandidates: 2,
      keptItems: 2,
      filteredItems: 0,
      breakingCount: 0,
      byCategory: { CLI: 1, Browser: 1 },
      byChangeType: { feature: 1, bugfix: 1 },
    },
    items: [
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
      {
        id: 'pr-2',
        sourceType: 'pr',
        number: 2,
        title: 'fix(browser): normalize debugger URLs',
        summary: 'Normalize debugger URL handling for browser CDP.',
        author: 'bob',
        labels: ['browser'],
        category: 'Browser',
        changeType: 'bugfix',
        keywords: ['browser', 'cdp'],
        breakingChange: false,
        priorityScore: 72,
        releaseSection: 'fixes',
        sourceReferences: {
          detailKey: 'pr-2',
          releaseNoteText: 'Browser/CDP: normalize debugger URLs (#2)',
          relatedPRs: [2],
          relatedIssues: [],
        },
      },
    ],
    filteredOut: [],
  };
}

function createStagePaths(baseDir: string): PipelineStagePaths {
  return {
    summary: join(baseDir, 'summary.json'),
    grouped: join(baseDir, 'grouped.json'),
    structure: join(baseDir, 'structure.json'),
    script: join(baseDir, 'script.json'),
  };
}

function createResponses() {
  return [
    {
      items: [
        {
          id: 'pr-1',
          headline: 'CLI 备份能力补齐',
          summary: '新增本地备份创建与校验流程。',
          userImpact: '降低高风险操作前的数据丢失风险。',
          technicalHighlights: ['新增 backup create', '新增 backup verify'],
          keywords: ['CLI', 'backup'],
          category: 'CLI',
          changeType: 'feature',
          breakingChange: false,
          priorityScore: 80,
        },
        {
          id: 'pr-2',
          headline: 'Browser CDP 行为修正',
          summary: '修复本地 debugger URL 归一化问题。',
          userImpact: '浏览器工具连接更稳定。',
          technicalHighlights: ['修复 ws/http 归一化'],
          keywords: ['Browser', 'CDP'],
          category: 'Browser',
          changeType: 'bugfix',
          breakingChange: false,
          priorityScore: 72,
        },
      ],
    },
    {
      groups: [
        {
          id: 'topic-1',
          title: 'CLI 与浏览器体验',
          theme: '聚焦开发体验层面的关键更新',
          rationale: '两项改动都直接影响日常使用体验。',
          priorityScore: 84,
          itemIds: ['pr-1', 'pr-2'],
          highlights: ['备份能力补齐', '浏览器连接稳定性提升'],
          narrativeGoal: '用一组更新建立版本价值感知。',
        },
      ],
    },
    {
      metadata: {
        repository: 'openclaw/openclaw',
        version: 'v2026.3.8',
        generatedAt: '2026-03-10T00:00:00Z',
        segmentCount: 4,
      },
      storyArc: '从版本亮点切入，再讲关键体验改动。',
      hook: '这次版本把安全感和稳定性都补上了。',
      closing: '最后收束到整体体验提升。',
      segments: [
        {
          id: 'intro-1',
          type: 'intro',
          speaker: 'host',
          title: '开场',
          objective: '说明本期亮点',
          itemIds: [],
          keyPoints: ['版本亮点'],
        },
        {
          id: 'topic-1',
          type: 'topic',
          speaker: 'host',
          topicId: 'topic-1',
          title: '备份和浏览器这两块为什么值得关注？',
          objective: '引出主题',
          itemIds: ['pr-1', 'pr-2'],
          keyPoints: ['备份', '浏览器'],
        },
        {
          id: 'qa-1',
          type: 'qa',
          speaker: 'guest',
          topicId: 'topic-1',
          title: '主题解析',
          objective: '解释价值',
          itemIds: ['pr-1', 'pr-2'],
          keyPoints: ['数据安全', '连接稳定'],
        },
        {
          id: 'outro-1',
          type: 'outro',
          speaker: 'host',
          title: '总结',
          objective: '做收尾',
          itemIds: [],
          keyPoints: ['体验提升'],
        },
      ],
    },
    {
      metadata: {
        title: 'OpenClaw v2026.3.8 更新解读',
        description: '重点聊备份和浏览器连接稳定性。',
        generatedAt: 'invalid-date',
      },
      segments: [
        {
          type: 'intro',
          speaker: 'host',
          text: '今天我们来聊聊 OpenClaw v2026.3.8。',
          timing: { pauseBefore: 0, pauseAfter: 600 },
        },
        {
          type: 'topic',
          speaker: 'host',
          text: '这次为什么先讲备份和浏览器？',
          timing: { pauseBefore: 900, pauseAfter: 700 },
          metadata: { category: 'CLI 与浏览器体验', relatedPRs: ['pr-1', '2'] },
        },
        {
          type: 'qa',
          speaker: 'guest',
          text: '因为这两项改动同时补了安全感和稳定性。',
          timing: { pauseBefore: 0, pauseAfter: 500 },
          metadata: { category: 'CLI 与浏览器体验', relatedPRs: ['pr-1', 'pr-2'] },
        },
        {
          type: 'outro',
          speaker: 'host',
          text: '整体来看，这是一个把日常体验补得更完整的版本。',
          timing: { pauseBefore: 900, pauseAfter: 600 },
        },
      ],
    } as unknown as PodcastScript,
  ];
}

function createFakeClient(responses: unknown[]) {
  let index = 0;
  const calls: Array<{
    prompt: string;
    options?: {
      systemPrompt?: string;
      model?: string;
      temperature?: number;
      maxTokens?: number;
      stream?: boolean;
      onProgress?: (chunk: string) => void;
    };
  }> = [];

  return {
    get callCount() {
      return index;
    },
    get calls() {
      return calls;
    },
    async generateJSON<T>(
      prompt: string,
      options?: {
        systemPrompt?: string;
        model?: string;
        temperature?: number;
        maxTokens?: number;
        stream?: boolean;
        onProgress?: (chunk: string) => void;
      },
    ): Promise<T> {
      calls.push({ prompt, options });
      const next = responses[index++];
      if (next instanceof Error) {
        throw next;
      }
      return next as T;
    },
  };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('LLMPipeline caching and persistence', () => {
  it('每个阶段完成后都会立即写盘，并在下次直接命中缓存', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'podcast-pipeline-'));
    tempDirs.push(tempDir);
    const stagePaths = createStagePaths(tempDir);
    const fakeClient = createFakeClient(createResponses());
    const pipeline = new LLMPipeline('test-key', 'test-model', undefined, fakeClient);

    const firstRun = await pipeline.process(createPreprocessedData(), { stagePaths });

    expect(fakeClient.callCount).toBe(4);
    expect(firstRun.summary.metadata.cache?.stage).toBe('summary');
    expect(firstRun.grouped.metadata.cache?.stage).toBe('grouped');
    expect(firstRun.structure.metadata.cache?.stage).toBe('structure');
    expect(firstRun.script.metadata.cache?.stage).toBe('script');

    for (const path of Object.values(stagePaths)) {
      const raw = JSON.parse(await readFile(path, 'utf8'));
      expect(raw.metadata.cache.key).toBeTruthy();
    }

    const secondRun = await pipeline.process(createPreprocessedData(), { stagePaths });
    expect(fakeClient.callCount).toBe(4);
    expect(secondRun.script.segments).toHaveLength(4);
    expect(secondRun.script.metadata.duration).toBeGreaterThan(0);
    expect(secondRun.script.segments[1].metadata?.relatedPRs).toEqual([1, 2]);
  });

  it('后续阶段失败时，前面已完成阶段的文件仍然保留', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'podcast-pipeline-'));
    tempDirs.push(tempDir);
    const stagePaths = createStagePaths(tempDir);
    const responses = createResponses();
    const failingClient = createFakeClient([
      responses[0],
      responses[1],
      responses[2],
      new Error('script stage failed'),
    ]);
    const pipeline = new LLMPipeline('test-key', 'test-model', undefined, failingClient);

    await expect(
      pipeline.process(createPreprocessedData(), { stagePaths }),
    ).rejects.toThrow('script stage failed');

    expect(JSON.parse(await readFile(stagePaths.summary, 'utf8')).items).toHaveLength(2);
    expect(JSON.parse(await readFile(stagePaths.grouped, 'utf8')).groups).toHaveLength(1);
    expect(JSON.parse(await readFile(stagePaths.structure, 'utf8')).segments).toHaveLength(4);

    await expect(readFile(stagePaths.script, 'utf8')).rejects.toThrow();
  });

  it('叙事结构阶段会使用流式 JSON 生成', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'podcast-pipeline-'));
    tempDirs.push(tempDir);
    const stagePaths = createStagePaths(tempDir);
    const fakeClient = createFakeClient(createResponses());
    const pipeline = new LLMPipeline('test-key', 'test-model', undefined, fakeClient);

    await pipeline.process(createPreprocessedData(), { stagePaths });

    expect(fakeClient.calls[0]?.options?.stream).toBe(true);
    expect(fakeClient.calls[1]?.options?.stream).toBe(true);
    expect(fakeClient.calls[2]?.options?.stream).toBe(true);
    expect(fakeClient.calls[3]?.options?.stream).toBe(true);
    expect(typeof fakeClient.calls[2]?.options?.onProgress).toBe('function');
    expect(typeof fakeClient.calls[3]?.options?.onProgress).toBe('function');
  });
});
