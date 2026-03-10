// 阶段2: 内容加工命令

import { Command } from 'commander';
import { basename, join } from 'path';
import { readJSON, writeJSON } from '../../utils/file-io.js';
import { RawReleaseData } from '../../types/raw-data.js';
import { ReleaseProcessor } from '../../processors/release-processor.js';
import { appConfig } from '../config.js';
import { logger } from '../../utils/logger.js';

export function createProcessCommand(): Command {
  const cmd = new Command('process');
  cmd.description('加工内容（阶段2）');

  cmd
    .argument('<raw-data-file>', '原始数据文件路径')
    .action(async (rawDataFile: string) => {
      try {
        logger.info(`开始加工数据: ${rawDataFile}`);

        // 读取原始数据
        const rawData = await readJSON<RawReleaseData>(rawDataFile);
        logger.success('原始数据加载成功');

        // 获取 LLM API Key
        const apiKey = appConfig.getLLMApiKey();
        const baseUrl = appConfig.getLLMBaseUrl();

        // 处理数据
        const processor = new ReleaseProcessor(apiKey, baseUrl);
        const script = await processor.process(rawData);

        // 生成输出文件名
        const inputBasename = basename(rawDataFile, '.json');
        const outputPath = join(process.cwd(), 'data', 'scripts', `${inputBasename}-script.json`);

        // 保存脚本
        await writeJSON(outputPath, script);
        logger.success(`播客脚本已保存到: ${outputPath}`);

        // 显示统计信息
        logger.info(`统计信息:`);
        logger.info(`  - 标题: ${script.metadata.title}`);
        logger.info(`  - 片段数: ${script.segments.length}`);
        logger.info(`  - 预估时长: ${Math.floor(script.metadata.duration / 60)} 分钟`);
      } catch (error: any) {
        logger.error(`加工失败: ${error.message}`);
        process.exit(1);
      }
    });

  return cmd;
}
