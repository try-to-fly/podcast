// 一键生成命令（采集 → 预处理 → 多阶段 LLM → TTS）

import { promises as fs } from 'fs';
import { join } from 'path';
import { Command } from 'commander';
import { appConfig } from '../config.js';
import { GitHubReleaseFetcher } from '../../fetchers/github-release.js';
import { LLMPipeline } from '../../services/llm-pipeline.js';
import { ReleasePreprocessor } from '../../services/preprocessor.js';
import { LLMFilterService } from '../../services/llm-filter.js';
import { AudioComposer, AudioSegment } from '../../synthesizers/audio-composer.js';
import { TTSClient } from '../../synthesizers/tts-client.js';
import { PipelineStageName } from '../../types/processing.js';
import { writeJSON } from '../../utils/file-io.js';
import { logger } from '../../utils/logger.js';
import { getReleaseFilePaths } from '../../utils/release-paths.js';
import { getSegmentsForSynthesis } from '../../utils/script-synthesis.js';
import { synthesizeWithDiskCache } from '../../utils/tts-disk-cache.js';

export function createGenerateCommand(): Command {
  const cmd = new Command('generate');
  cmd.description('一键生成播客（四阶段串联）');

  cmd
    .command('github-release <repo> <version>')
    .description('从 GitHub Release 一键生成播客')
    .option('--no-cache', '禁用 LLM 阶段缓存')
    .option('--force <stages>', '强制重跑指定阶段，支持 summary,grouped,structure,script')
    .option('--no-tts-cache', '禁用 TTS 片段缓存（不支持断点续跑）')
    .option('--force-tts', '忽略缓存并强制重新合成（覆盖缓存）')
    .action(async (
      repo: string,
      version: string,
      options: { cache: boolean; force?: string; ttsCache: boolean; forceTts?: boolean },
    ) => {
      try {
        logger.info(`开始生成播客: ${repo} ${version}`);

        const validation = appConfig.validate();
        if (!validation.valid) {
          throw new Error(`配置不完整，缺少: ${validation.missing.join(', ')}`);
        }

        const paths = getReleaseFilePaths(repo, version);

        logger.info('\n[阶段1/4] 数据采集');
        const fetcher = new GitHubReleaseFetcher();
        const rawData = await fetcher.fetch(repo, version);
        await writeJSON(paths.raw, rawData);
        logger.success(`原始数据已保存: ${paths.raw}`);

        logger.info('\n[阶段2/4] 数据预处理');
        const filterCacheDir = join(process.cwd(), 'data', 'cache', 'llm-filter');
        const llmFilter = new LLMFilterService(
          appConfig.getLLMApiKey(),
          appConfig.getLLMModel(),
          appConfig.getLLMBaseUrl(),
          undefined,
          filterCacheDir,
        );
        const preprocessor = new ReleasePreprocessor(llmFilter);
        const preprocessed = await preprocessor.process(rawData);
        await writeJSON(paths.preprocessed, preprocessed);
        logger.success(`预处理数据已保存: ${paths.preprocessed}`);

        logger.info('\n[阶段3/4] 多阶段 LLM 加工');
        const pipeline = new LLMPipeline(
          appConfig.getLLMApiKey(),
          appConfig.getLLMModel(),
          appConfig.getLLMBaseUrl(),
        );
        const artifacts = await pipeline.process(preprocessed, {
          useCache: options.cache,
          forceStages: parseForceStages(options.force),
          stagePaths: {
            summary: paths.summary,
            grouped: paths.grouped,
            structure: paths.structure,
            script: paths.script,
          }
        });
        logger.success(`播客脚本已保存: ${paths.script}`);

        logger.info('\n[阶段4/4] TTS 转换');
        const composer = new AudioComposer();
        const hasFFmpeg = await composer.isFFmpegInstalled();
        if (!hasFFmpeg) {
          throw new Error('FFmpeg 未安装，请先安装: https://ffmpeg.org/');
        }

        const tempDir = join(process.cwd(), 'data', paths.prefix, 'temp', `${Date.now()}`);
        await fs.mkdir(tempDir, { recursive: true });

        const audioConfig = appConfig.getAudioConfig();
        const ttsProxy = appConfig.getTTSProxy();
        const ttsTimeout = appConfig.getTTSTimeout();
        const ttsClient = new TTSClient();
        const ttsCacheDir = join(process.cwd(), 'data', 'cache', 'tts');

        const segments = getSegmentsForSynthesis(artifacts.script);
        logger.startSpinner(`正在合成 ${segments.length} 个音频片段...`);
        const audioSegments: AudioSegment[] = [];

        for (let i = 0; i < segments.length; i++) {
          const segment = segments[i];
          const voice = segment.speaker === 'host'
            ? audioConfig.tts.voices.host
            : audioConfig.tts.voices.guest;
          const audioPath = join(tempDir, `segment-${i}.mp3`);

          logger.updateSpinner(`正在合成片段 ${i + 1}/${segments.length}...`);
          const { audioPath: resolvedAudioPath } = await synthesizeWithDiskCache(
            ttsClient,
            segment.text,
            audioPath,
            {
              voice,
              speed: audioConfig.tts.speed,
              pitch: audioConfig.tts.pitch,
              proxy: ttsProxy,
              timeout: ttsTimeout,
            },
            {
              enabled: options.ttsCache,
              cacheDir: ttsCacheDir,
              force: options.forceTts,
            },
          );

          audioSegments.push({
            audioPath: resolvedAudioPath,
            pauseBefore: segment.timing.pauseBefore,
            pauseAfter: segment.timing.pauseAfter
          });
        }

        logger.succeedSpinner('音频片段合成完成');

        logger.startSpinner('正在合并音频...');
        await composer.concatenate(audioSegments, paths.audio, tempDir);
        logger.succeedSpinner('音频合并完成');
        await composer.cleanup(tempDir);

        logger.success('\n✨ 播客生成完成！');
        logger.info('\n输出文件:');
        logger.info(`  - 原始数据: ${paths.raw}`);
        logger.info(`  - 预处理数据: ${paths.preprocessed}`);
        logger.info(`  - 摘要: ${paths.summary}`);
        logger.info(`  - 分组: ${paths.grouped}`);
        logger.info(`  - 结构: ${paths.structure}`);
        logger.info(`  - 播客脚本: ${paths.script}`);
        logger.info(`  - 音频文件: ${paths.audio}`);
      } catch (error: unknown) {
        logger.error(`生成失败: ${formatErrorMessage(error)}`);
        process.exit(1);
      }
    });

  return cmd;
}

function parseForceStages(value?: string): PipelineStageName[] {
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

function formatErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  if (typeof error === 'string' && error.trim()) {
    return error;
  }

  if (error && typeof error === 'object') {
    return JSON.stringify(error);
  }

  return '未知错误';
}
