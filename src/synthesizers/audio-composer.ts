// FFmpeg 音频合成器

import { exec } from 'child_process';
import { promisify } from 'util';
import { promises as fs } from 'fs';
import { join } from 'path';

const execAsync = promisify(exec);

export interface AudioSegment {
  audioPath: string;
  pauseBefore: number;  // 毫秒
  pauseAfter: number;   // 毫秒
}

export class AudioComposer {
  /**
   * 检查 FFmpeg 是否已安装
   */
  async isFFmpegInstalled(): Promise<boolean> {
    try {
      await execAsync('ffmpeg -version');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 生成静音音频文件
   */
  async generateSilence(duration: number, outputPath: string, sampleRate = 44100): Promise<void> {
    const durationSec = duration / 1000;
    const cmd = `ffmpeg -f lavfi -i anullsrc=r=${sampleRate}:cl=stereo -t ${durationSec} -y "${outputPath}"`;
    await execAsync(cmd);
  }

  /**
   * 合并音频文件
   */
  async concatenate(segments: AudioSegment[], outputPath: string, tempDir: string): Promise<void> {
    // 生成文件列表
    const fileList: string[] = [];

    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];

      // 添加前置静音
      if (segment.pauseBefore > 0) {
        const silencePath = join(tempDir, `silence-before-${i}.mp3`);
        await this.generateSilence(segment.pauseBefore, silencePath);
        fileList.push(silencePath);
      }

      // 添加音频片段
      fileList.push(segment.audioPath);

      // 添加后置静音
      if (segment.pauseAfter > 0) {
        const silencePath = join(tempDir, `silence-after-${i}.mp3`);
        await this.generateSilence(segment.pauseAfter, silencePath);
        fileList.push(silencePath);
      }
    }

    // 创建 concat 文件列表
    const concatListPath = join(tempDir, 'concat-list.txt');
    const concatContent = fileList.map(f => `file '${f}'`).join('\n');
    await fs.writeFile(concatListPath, concatContent);

    // 使用 FFmpeg concat
    const cmd = `ffmpeg -f concat -safe 0 -i "${concatListPath}" -c copy -y "${outputPath}"`;
    await execAsync(cmd);
  }

  /**
   * 清理临时文件
   */
  async cleanup(tempDir: string): Promise<void> {
    try {
      const files = await fs.readdir(tempDir);
      for (const file of files) {
        await fs.unlink(join(tempDir, file));
      }
      await fs.rmdir(tempDir);
    } catch (error) {
      console.error('清理临时文件失败:', error);
    }
  }
}
