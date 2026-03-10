import { mkdtemp, mkdir, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { computeTTSCacheKey, synthesizeWithDiskCache } from './tts-disk-cache.js';

const tempDirs: string[] = [];

afterEach(async () => {
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    await rm(dir, { recursive: true, force: true });
  }
});

class FakeTTSClient {
  calls = 0;

  async synthesize(text: string, outputPath: string, options: { voice: string; speed?: number; pitch?: number }) {
    this.calls += 1;
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, `${options.voice}|${options.speed ?? 'u'}|${options.pitch ?? 'u'}|${text}`);
  }
}

describe('tts-disk-cache', () => {
  it('computeTTSCacheKey：speed/pitch 未传与 1 视为同一份缓存', () => {
    const key1 = computeTTSCacheKey('你好', { voice: 'zh-CN-XiaoxiaoNeural' });
    const key2 = computeTTSCacheKey('你好', { voice: 'zh-CN-XiaoxiaoNeural', speed: 1, pitch: 1 });
    expect(key1).toBe(key2);
  });

  it('synthesizeWithDiskCache：命中缓存时不会重复调用 synthesize', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'podcast-tts-cache-'));
    tempDirs.push(baseDir);

    const cacheDir = join(baseDir, 'cache');
    const workDir = join(baseDir, 'work');
    const client = new FakeTTSClient();

    const options = { voice: 'zh-CN-XiaoxiaoNeural', speed: 1, pitch: 1 };

    const first = await synthesizeWithDiskCache(
      client,
      '第一段',
      join(workDir, 'segment-0.mp3'),
      options,
      { cacheDir },
    );
    expect(first.cacheHit).toBe(false);
    expect(client.calls).toBe(1);

    const second = await synthesizeWithDiskCache(
      client,
      '第一段',
      join(workDir, 'segment-0.mp3'),
      options,
      { cacheDir },
    );
    expect(second.cacheHit).toBe(true);
    expect(client.calls).toBe(1);

    const content = await readFile(second.audioPath, 'utf8');
    expect(content).toContain('第一段');
  });

  it('禁用缓存时，写入工作目录 outputPath', async () => {
    const baseDir = await mkdtemp(join(tmpdir(), 'podcast-tts-nocache-'));
    tempDirs.push(baseDir);

    const cacheDir = join(baseDir, 'cache');
    const workDir = join(baseDir, 'work');
    const outputPath = join(workDir, 'segment-0.mp3');
    const client = new FakeTTSClient();

    const result = await synthesizeWithDiskCache(
      client,
      '无缓存',
      outputPath,
      { voice: 'zh-CN-XiaoxiaoNeural' },
      { cacheDir, enabled: false },
    );

    expect(result.audioPath).toBe(outputPath);
    expect(result.cacheHit).toBe(false);
    expect(client.calls).toBe(1);
  });
});
