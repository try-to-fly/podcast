import { describe, expect, it } from 'vitest';
import {
  buildPipelineStagePaths,
  parseForceStages,
  parsePositiveInt,
} from './pipeline-options.js';
import { getReleaseFilePaths } from '../utils/release-paths.js';

describe('pipeline-options', () => {
  it('默认使用 release 目录下的统一阶段文件名', () => {
    const paths = getReleaseFilePaths('openclaw/openclaw', 'v2026.3.11', '/tmp/workspace');
    const stagePaths = buildPipelineStagePaths(paths);

    expect(stagePaths.summary).toBe('/tmp/workspace/data/openclaw-v2026.3.11/summary.json');
    expect(stagePaths.grouped).toBe('/tmp/workspace/data/openclaw-v2026.3.11/grouped.json');
    expect(stagePaths.structure).toBe('/tmp/workspace/data/openclaw-v2026.3.11/structure.json');
    expect(stagePaths.script).toBe('/tmp/workspace/data/openclaw-v2026.3.11/script.json');
  });

  it('支持自定义 processedDir 和 scriptOutput', () => {
    const paths = getReleaseFilePaths('openclaw/openclaw', 'v2026.3.11', '/tmp/workspace');
    const stagePaths = buildPipelineStagePaths(paths, {
      processedDir: '/tmp/custom-processed',
      scriptOutput: '/tmp/custom-script.json',
    });

    expect(stagePaths.summary).toBe('/tmp/custom-processed/summary.json');
    expect(stagePaths.grouped).toBe('/tmp/custom-processed/grouped.json');
    expect(stagePaths.structure).toBe('/tmp/custom-processed/structure.json');
    expect(stagePaths.script).toBe('/tmp/custom-script.json');
  });

  it('会解析 force stages', () => {
    expect(parseForceStages('summary, grouped,script')).toEqual([
      'summary',
      'grouped',
      'script',
    ]);
  });

  it('会拒绝非法的 force stage', () => {
    expect(() => parseForceStages('invalid')).toThrow('无效阶段');
  });

  it('会解析正整数参数', () => {
    expect(parsePositiveInt('3')).toBe(3);
    expect(() => parsePositiveInt('0')).toThrow('必须是正整数');
  });
});
