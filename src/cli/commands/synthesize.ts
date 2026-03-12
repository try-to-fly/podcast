// 阶段3: TTS 转换命令

import { Command } from 'commander';
import { basename, join } from 'path';
import { promises as fs } from 'fs';
import { readJSON } from '../../utils/file-io.js';
import { PodcastScript } from '../../types/podcast-script.js';
import { TTSClient } from '../../synthesizers/tts-client.js';
import { AudioComposer, AudioSegment } from '../../synthesizers/audio-composer.js';
import { appConfig } from '../config.js';
import { logger } from '../../utils/logger.js';
import { getSegmentsForSynthesis } from '../../utils/script-synthesis.js';
import { synthesizeWithDiskCache } from '../../utils/tts-disk-cache.js';

export function createSynthesizeCommand(): Command {
  const cmd = new Command('synthesize');
  cmd.description('合成音频（阶段3）');

  cmd
    .argument('<script-file>', '播客脚本文件路径')
    .option('--no-tts-cache', '禁用 TTS 片段缓存（不支持断点续跑）')
    .option('--force-tts', '忽略缓存并强制重新合成（覆盖缓存）')
    .action(async (scriptFile: string, options: { ttsCache: boolean; forceTts?: boolean }) => {
      try {
        logger.info(`开始合成音频: ${scriptFile}`);

        // 读取脚本
        const script = await readJSON<PodcastScript>(scriptFile);
        logger.success('播客脚本加载成功');

        // 检查 FFmpeg
        const composer = new AudioComposer();
        const hasFFmpeg = await composer.isFFmpegInstalled();
        if (!hasFFmpeg) {
          throw new Error('FFmpeg 未安装，请先安装: https://ffmpeg.org/');
        }

        // 获取配置
        const audioConfig = appConfig.getAudioConfig();
        const ttsProxy = appConfig.getTTSProxy();
        const ttsTimeout = appConfig.getTTSTimeout();
        const segments = getSegmentsForSynthesis(script, audioConfig);

        // 从脚本文件路径提取 prefix（期号目录名）
        const scriptDir = scriptFile.split('/').slice(0, -1).join('/');
        const prefix = basename(scriptDir);

        // 创建临时目录（在期号目录下）
        const tempDir = join(process.cwd(), 'data', prefix, 'temp', `${Date.now()}`);
        await fs.mkdir(tempDir, { recursive: true });

        // 初始化 TTS 客户端
        const ttsClient = new TTSClient();
        const ttsCacheDir = join(process.cwd(), 'data', 'cache', 'tts');

        // 合成音频片段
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

        // 合并音频
        logger.startSpinner('正在合并音频...');
        const outputPath = join(process.cwd(), 'data', prefix, 'audio.mp3');

        await composer.concatenate(audioSegments, outputPath, tempDir);
        logger.succeedSpinner('音频合并完成');

        // 清理临时文件
        logger.startSpinner('正在清理临时文件...');
        await composer.cleanup(tempDir);
        logger.succeedSpinner('临时文件清理完成');

        logger.success(`播客音频已保存到: ${outputPath}`);
      } catch (error: unknown) {
        logger.error(`合成失败: ${formatErrorMessage(error)}`);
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
