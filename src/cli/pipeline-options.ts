import { dirname, join } from 'path';
import { PipelineStagePaths } from '../services/llm-pipeline.js';
import { PipelineStageName } from '../types/processing.js';
import { ReleaseFilePaths } from '../utils/release-paths.js';

export const DEFAULT_PIPELINE_CONCURRENCY = 3;
export const DEFAULT_PIPELINE_RETRIES = 3;

export function buildPipelineStagePaths(
  paths: ReleaseFilePaths,
  options: {
    processedDir?: string;
    scriptOutput?: string;
  } = {},
): PipelineStagePaths {
  const processedDir = options.processedDir || dirname(paths.summary);

  return {
    summary: join(processedDir, 'summary.json'),
    grouped: join(processedDir, 'grouped.json'),
    structure: join(processedDir, 'structure.json'),
    script: options.scriptOutput || paths.script,
  };
}

export function parseForceStages(value?: string): PipelineStageName[] {
  if (!value) {
    return [];
  }

  const allowed = new Set<PipelineStageName>(['summary', 'grouped', 'structure', 'script']);
  const stages = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean) as PipelineStageName[];

  for (const stage of stages) {
    if (!allowed.has(stage)) {
      throw new Error(`无效阶段: ${stage}，可选值为 summary, grouped, structure, script`);
    }
  }

  return stages;
}

export function parsePositiveInt(value: string): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error('必须是正整数');
  }
  return n;
}
