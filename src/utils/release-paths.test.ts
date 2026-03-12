import { describe, expect, it } from 'vitest';
import { getReleaseFilePaths, getRepoSlug } from './release-paths.js';

describe('release-paths', () => {
  it('会使用仓库名最后一段作为 slug', () => {
    expect(getRepoSlug('openclaw/openclaw')).toBe('openclaw');
    expect(getRepoSlug('single-repo')).toBe('single-repo');
  });

  it('会生成各阶段默认文件路径', () => {
    const paths = getReleaseFilePaths('openclaw/openclaw', 'v2026.3.8', '/tmp/workspace');

    expect(paths.raw).toBe('/tmp/workspace/data/openclaw-v2026.3.8/raw.json');
    expect(paths.preprocessed).toBe('/tmp/workspace/data/openclaw-v2026.3.8/preprocessed.json');
    expect(paths.summary).toBe('/tmp/workspace/data/openclaw-v2026.3.8/summary.json');
    expect(paths.script).toBe('/tmp/workspace/data/openclaw-v2026.3.8/script.json');
    expect(paths.showNotes).toBe('/tmp/workspace/data/openclaw-v2026.3.8/show-notes.txt');
    expect(paths.audio).toBe('/tmp/workspace/data/openclaw-v2026.3.8/audio.mp3');
  });
});
