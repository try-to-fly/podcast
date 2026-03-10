// 一键生成命令（三阶段串联）

import { Command } from 'commander';
import { join } from 'path';
import { GitHubReleaseFetcher } from '../../fetchers/github-release.js';
import { ReleaseProcessor } from '../../processors/release-processor.js';
import { TTSClient } from '../../synthesizers/tts-client.js';
import { AudioComposer, AudioSegment } from '../../synthesizers/audio-composer.js';
import { writeJSON } from '../../utils/file-io.js';
import { appConfig } from '../config.js';
import { logger } from '../../utils/logger.js';
import { promises as fs } from 'fs';

export function createGenerateCommand(): Command {
  const cmd = new Command('generate');
  cmd.description('一键生成播客（三阶段串联）');

  cmd
    .command('github-release <repo> <version>')
    .description('从 GitHub Release 一键生成播客')
    .action(async (repo: string, version: string) => {
      try {
        logger.info(`开始生成播客: ${repo} ${version}`);

        // 验证配置
        const validation = appConfig.validate();
        if (!validation.valid) {
          throw new Error(`配置不完整，缺少: ${validation.missing.join(', ')}`);
        }

        const repoName = repo.split('/')[1] || repo;

        // ========== 阶段1: 数据采集 ==========
        logger.info('\n[阶段1/3] 数据采集');
        const fetcher = new GitHubReleaseFetcher();
        const rawData = await fetcher.fetch(repo, version);

        const rawDataPath = join(process.cwd(), 'data', 'raw', `${repoName}-${version}.json`);
        await writeJSON(rawDataPath, rawData);
        logger.success(`原始数据已保存: ${rawDataPath}`);

        // ========== 阶段2: 内容加工 ==========
        logger.info('\n[阶段2/3] 内容加工');
        const processor = new ReleaseProcessor(appConfig.getLLMApiKey(), appConfig.getLLMBaseUrl());
        const script = await processor.process(rawData);

        const scriptPath = join(process.cwd(), 'data', 'scripts', `${repoName}-${version}-script.json`);
        await writeJSON(scriptPath, script);
        logger.success(`播客脚本已保存: ${scriptPath}`);

        // ========== 阶段3: TTS 转换 ==========
        logger.info('\n[阶段3/3] TTS 转换');

        // 检查 FFmpeg
        const composer = new AudioComposer();
        const hasFFmpeg = await composer.isFFmpegInstalled();
        if (!hasFFmpeg) {
          throw new Error('FFmpeg 未安装，请先安装: https://ffmpeg.org/');
        }

        // 创建临时目录
        const tempDir = join(process.cwd(), 'data', 'temp', `${Date.now()}`);
        await fs.mkdir(tempDir, { recursive: true });

        // 获取配置
        const audioConfig = appConfig.getAudioConfig();
        const ttsClient = new TTSClient(appConfig.getTTSApiKey());

        // 合成音频片段
        logger.startSpinner(`正在合成 ${script.segments.length} 个音频片段...`);
        const audioSegments: AudioSegment[] = [];

        for (let i = 0; i < script.segments.length; i++) {
          const segment = script.segments[i];
          const voice = segment.speaker === 'host'
            ? audioConfig.tts.voices.host
            : audioConfig.tts.voices.guest;

          const audioPath = join(tempDir, `segment-${i}.mp3`);

          logger.updateSpinner(`正在合成片段 ${i + 1}/${script.segments.length}...`);
          await ttsClient.synthesize(segment.text, audioPath, {
            voice,
            speed: audioConfig.tts.speed,
            model: 'tts-1'
          });

          audioSegments.push({
            audioPath,
            pauseBefore: segment.timing.pauseBefore,
            pauseAfter: segment.timing.pauseAfter
          });
        }

        logger.succeedSpinner('音频片段合成完成');

        // 合并音频
        logger.startSpinner('正在合并音频...');
        const audioPath = join(process.cwd(), 'data', 'audio', `${repoName}-${version}.mp3`);
        await composer.concatenate(audioSegments, audioPath, tempDir);
        logger.succeedSpinner('音频合并完成');

        // 清理临时文件
        await composer.cleanup(tempDir);

        // ========== 完成 ==========
        logger.success(`\n✨ 播客生成完成！`);
        logger.info(`\n输出文件:`);
        logger.info(`  - 原始数据: ${rawDataPath}`);
        logger.info(`  - 播客脚本: ${scriptPath}`);
        logger.info(`  - 音频文件: ${audioPath}`);
      } catch (error: any) {
        logger.error(`生成失败: ${error.message}`);
        process.exit(1);
      }
    });

  return cmd;
}
