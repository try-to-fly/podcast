// 一键生成命令（采集 → 预处理 → 多阶段 LLM → TTS）

import { promises as fs } from 'fs';
import { join } from 'path';
import { Command } from 'commander';
import { appConfig } from '../config.js';
import {
  buildPipelineStagePaths,
  DEFAULT_PIPELINE_CONCURRENCY,
  DEFAULT_PIPELINE_RETRIES,
  parseForceStages,
  parsePositiveInt,
} from '../pipeline-options.js';
import { GitHubReleaseFetcher } from '../../fetchers/github-release.js';
import { LLMPipeline } from '../../services/llm-pipeline.js';
import { ReleasePreprocessor } from '../../services/preprocessor.js';
import { LLMFilterService } from '../../services/llm-filter.js';
import { ShowNotesGenerator } from '../../services/show-notes-generator.js';
import { AudioComposer, AudioSegment } from '../../synthesizers/audio-composer.js';
import { TTSClient } from '../../synthesizers/tts-client.js';
import { PreprocessedReleaseData } from '../../types/processing.js';
import { RawReleaseData } from '../../types/raw-data.js';
import { writeJSON, readJSON, fileExists } from '../../utils/file-io.js';
import { logger } from '../../utils/logger.js';
import { getReleaseFilePaths, ReleaseFilePaths } from '../../utils/release-paths.js';
import { getSegmentsForSynthesis } from '../../utils/script-synthesis.js';
import { synthesizeWithDiskCache } from '../../utils/tts-disk-cache.js';

// 检查并加载原始数据
async function checkAndLoadRawData(paths: ReleaseFilePaths): Promise<RawReleaseData | null> {
  if (await fileExists(paths.raw)) {
    try {
      const data = await readJSON<RawReleaseData>(paths.raw);
      if (data && data.source && data.metadata && data.releaseNote) {
        logger.info(`✓ 检测到已有原始数据: ${paths.raw}`);
        return data;
      }
    } catch (error) {
      logger.warn(`原始数据文件损坏，将重新采集`);
    }
  }
  return null;
}

// 检查并加载预处理数据
async function checkAndLoadPreprocessedData(paths: ReleaseFilePaths): Promise<PreprocessedReleaseData | null> {
  if (await fileExists(paths.preprocessed)) {
    try {
      const data = await readJSON<PreprocessedReleaseData>(paths.preprocessed);
      if (data && data.items && data.metadata) {
        logger.info(`✓ 检测到已有预处理数据: ${paths.preprocessed}`);
        return data;
      }
    } catch (error) {
      logger.warn(`预处理数据文件损坏，将重新处理`);
    }
  }
  return null;
}

// 检查音频文件是否存在
async function checkAudioExists(paths: ReleaseFilePaths): Promise<boolean> {
  return await fileExists(paths.audio);
}

export function createGenerateCommand(): Command {
  const cmd = new Command('generate');
  cmd.description('一键生成播客（四阶段串联，支持智能断点续跑）');

  cmd
    .command('github-release <repo> <version>')
    .description('从 GitHub Release 一键生成播客（自动跳过已完成步骤）')
    .option('--no-cache', '禁用 LLM 阶段缓存')
    .option('--force <stages>', '强制重跑指定阶段，支持 summary,grouped,structure,script')
    .option('--no-tts-cache', '禁用 TTS 片段缓存（不支持断点续跑）')
    .option('--force-tts', '忽略缓存并强制重新合成（覆盖缓存）')
    .option('--skip-fetch', '跳过数据采集阶段（假设 raw.json 已存在）')
    .option('--skip-preprocess', '跳过预处理阶段（假设 preprocessed.json 已存在）')
    .option('--force-show-notes', '忽略已有 show notes 并重新生成')
    .option('--force-all', '强制重新执行所有阶段，忽略已有文件')
    .option(
      '--concurrency <n>',
      'LLM 并发数（默认 3，仅摘要阶段生效）',
      parsePositiveInt,
      DEFAULT_PIPELINE_CONCURRENCY,
    )
    .option(
      '--retries <n>',
      'LLM 总尝试次数（默认 3）',
      parsePositiveInt,
      DEFAULT_PIPELINE_RETRIES,
    )
    .action(async (
      repo: string,
      version: string,
      options: {
        cache: boolean;
        force?: string;
        ttsCache: boolean;
        forceTts?: boolean;
        skipFetch?: boolean;
        skipPreprocess?: boolean;
        forceShowNotes?: boolean;
        forceAll?: boolean;
        concurrency: number;
        retries: number;
      },
    ) => {
      try {
        logger.info(`开始生成播客: ${repo} ${version}`);

        const validation = appConfig.validate();
        if (!validation.valid) {
          throw new Error(`配置不完整，缺少: ${validation.missing.join(', ')}`);
        }

        const paths = getReleaseFilePaths(repo, version);

        // 阶段1: 数据采集（智能跳过）
        logger.info('\n[阶段1/4] 数据采集');
        let rawData = null;

        if (options.forceAll || options.skipFetch) {
          if (options.skipFetch) {
            logger.info('使用 --skip-fetch 选项，尝试加载已有数据...');
            rawData = await checkAndLoadRawData(paths);
            if (!rawData) {
              throw new Error('未找到原始数据文件，请先执行采集或移除 --skip-fetch 选项');
            }
          }
        } else {
          rawData = await checkAndLoadRawData(paths);
        }

        if (!rawData) {
          const fetcher = new GitHubReleaseFetcher();
          rawData = await fetcher.fetch(repo, version);
          await writeJSON(paths.raw, rawData);
          logger.success(`原始数据已保存: ${paths.raw}`);
        } else {
          logger.success('跳过采集，使用已有数据');
        }

        // 阶段2: 数据预处理（智能跳过）
        logger.info('\n[阶段2/4] 数据预处理');
        let preprocessed = null;

        if (options.forceAll || options.skipPreprocess) {
          if (options.skipPreprocess) {
            logger.info('使用 --skip-preprocess 选项，尝试加载已有数据...');
            preprocessed = await checkAndLoadPreprocessedData(paths);
            if (!preprocessed) {
              throw new Error('未找到预处理数据文件，请先执行预处理或移除 --skip-preprocess 选项');
            }
          }
        } else {
          preprocessed = await checkAndLoadPreprocessedData(paths);
        }

        if (!preprocessed) {
          const filterCacheDir = join(process.cwd(), 'data', 'cache', 'llm-filter');
          const llmFilter = new LLMFilterService(
            appConfig.getLLMApiKey(),
            appConfig.getLLMModel(),
            appConfig.getLLMBaseUrl(),
            undefined,
            filterCacheDir,
          );
          const preprocessor = new ReleasePreprocessor(llmFilter);
          preprocessed = await preprocessor.process(rawData);
          await writeJSON(paths.preprocessed, preprocessed);
          logger.success(`预处理数据已保存: ${paths.preprocessed}`);
        } else {
          logger.success('跳过预处理，使用已有数据');
        }

        logger.info('\n[阶段3/4] 多阶段 LLM 加工');
        const stagePaths = buildPipelineStagePaths(paths);
        const pipeline = new LLMPipeline(
          appConfig.getLLMApiKey(),
          appConfig.getLLMModel(),
          appConfig.getLLMBaseUrl(),
        );
        const artifacts = await pipeline.process(preprocessed, {
          useCache: options.cache,
          forceStages: parseForceStages(options.force),
          concurrency: options.concurrency,
          retries: options.retries,
          stagePaths,
        });
        logger.success(`播客脚本已保存: ${stagePaths.script}`);

        logger.info('\n[阶段3.5/4] 生成 show notes');
        const showNotesExists = await fileExists(paths.showNotes);
        if (showNotesExists && !options.forceShowNotes && !options.forceAll) {
          logger.info(`✓ 检测到已有 show notes: ${paths.showNotes}`);
        } else {
          const showNotesGenerator = new ShowNotesGenerator(
            appConfig.getLLMApiKey(),
            appConfig.getLLMModel(),
            appConfig.getLLMBaseUrl(),
          );
          const showNotes = await showNotesGenerator.generate(artifacts.script);
          await showNotesGenerator.writeToFile(paths.showNotes, showNotes);
          logger.success(`show notes 已保存: ${paths.showNotes}`);
        }

        // 阶段4: TTS 转换（检查是否已存在）
        logger.info('\n[阶段4/4] TTS 转换');
        const audioExists = await checkAudioExists(paths);

        if (audioExists && !options.forceTts && !options.forceAll) {
          logger.info(`✓ 检测到已有音频文件: ${paths.audio}`);
          logger.info('如需重新合成，请使用 --force-tts 选项');
          logger.success('\n✨ 播客已存在，跳过合成！');
          logger.info('\n输出文件:');
          logger.info(`  - 原始数据: ${paths.raw}`);
          logger.info(`  - 预处理数据: ${paths.preprocessed}`);
          logger.info(`  - 摘要: ${stagePaths.summary}`);
          logger.info(`  - 分组: ${stagePaths.grouped}`);
          logger.info(`  - 结构: ${stagePaths.structure}`);
          logger.info(`  - 播客脚本: ${stagePaths.script}`);
          logger.info(`  - Show Notes: ${paths.showNotes}`);
          logger.info(`  - 音频文件: ${paths.audio}`);
          return;
        }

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

        const segments = getSegmentsForSynthesis(artifacts.script, audioConfig);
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
        logger.info(`  - 摘要: ${stagePaths.summary}`);
        logger.info(`  - 分组: ${stagePaths.grouped}`);
        logger.info(`  - 结构: ${stagePaths.structure}`);
        logger.info(`  - 播客脚本: ${stagePaths.script}`);
        logger.info(`  - Show Notes: ${paths.showNotes}`);
        logger.info(`  - 音频文件: ${paths.audio}`);
      } catch (error: unknown) {
        logger.error(`生成失败: ${formatErrorMessage(error)}`);
        process.exit(1);
      }
    });

  return cmd;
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
