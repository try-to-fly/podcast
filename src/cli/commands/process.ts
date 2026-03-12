// 阶段 1.5 / 2: 数据预处理与脚本生成命令

import { Command } from 'commander';
import { dirname, join } from 'path';
import { appConfig } from '../config.js';
import { LLMPipeline } from '../../services/llm-pipeline.js';
import { ReleasePreprocessor } from '../../services/preprocessor.js';
import { LLMFilterService } from '../../services/llm-filter.js';
import { ShowNotesGenerator } from '../../services/show-notes-generator.js';
import { PodcastScript } from '../../types/podcast-script.js';
import { RawReleaseData } from '../../types/raw-data.js';
import { PipelineStageName, PreprocessedReleaseData } from '../../types/processing.js';
import { fileExists, readJSON, writeJSON } from '../../utils/file-io.js';
import { logger } from '../../utils/logger.js';
import { getReleaseFilePaths } from '../../utils/release-paths.js';

export function createProcessCommand(): Command {
  const cmd = new Command('process');
  cmd.description('内容加工流水线（预处理 + 多阶段 LLM）');

  cmd
    .command('preprocess <repo> <version>')
    .description('将原始 GitHub Release 数据筛选并预处理为结构化数据')
    .option('--input <path>', '原始数据文件路径')
    .option('--output <path>', '预处理输出文件路径')
    .action(async (repo: string, version: string, options: { input?: string; output?: string }) => {
      try {
        const paths = getReleaseFilePaths(repo, version);
        const inputPath = options.input || paths.raw;
        const outputPath = options.output || paths.preprocessed;

        await assertFileExists(inputPath, '原始数据文件不存在');

        logger.info(`开始预处理数据: ${inputPath}`);
        const rawData = await readJSON<RawReleaseData>(inputPath);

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

        await writeJSON(outputPath, preprocessed);
        logger.success(`预处理结果已保存到: ${outputPath}`);
        logger.info(`统计信息:`);
        logger.info(`  - 候选条目: ${preprocessed.summary.totalCandidates}`);
        logger.info(`  - 保留条目: ${preprocessed.summary.keptItems}`);
        logger.info(`  - 过滤条目: ${preprocessed.summary.filteredItems}`);
        logger.info(`  - Breaking changes: ${preprocessed.summary.breakingCount}`);
      } catch (error: any) {
        logger.error(`预处理失败: ${error.message}`);
        process.exit(1);
      }
    });

  cmd
    .command('generate-script <repo> <version>')
    .description('基于预处理结果运行多阶段 LLM 管道并生成播客脚本')
    .option('--input <path>', '预处理数据文件路径')
    .option('--processed-dir <path>', 'summary/grouped/structure 输出目录')
    .option('--script-output <path>', '最终脚本输出文件路径')
    .option('--no-cache', '禁用阶段缓存')
    .option('--force <stages>', '强制重跑指定阶段，支持 summary,grouped,structure,script')
    .option('--concurrency <n>', 'LLM 并发数（默认 3，仅摘要阶段生效）', parsePositiveInt, 3)
    .option('--retries <n>', 'LLM 总尝试次数（默认 3）', parsePositiveInt, 3)
    .action(async (
      repo: string,
      version: string,
      options: {
        input?: string;
        processedDir?: string;
        scriptOutput?: string;
        cache: boolean;
        force?: string;
        concurrency: number;
        retries: number;
      },
    ) => {
      try {
        const paths = getReleaseFilePaths(repo, version);
        const inputPath = options.input || paths.preprocessed;
        const processedDir = options.processedDir || dirname(paths.summary);
        const summaryPath = join(processedDir, `${paths.prefix}-summary.json`);
        const groupedPath = join(processedDir, `${paths.prefix}-grouped.json`);
        const structurePath = join(processedDir, `${paths.prefix}-structure.json`);
        const scriptPath = options.scriptOutput || paths.script;

        await assertFileExists(inputPath, '预处理数据文件不存在，请先运行 preprocess');

        logger.info(`开始执行多阶段 LLM 管道: ${inputPath}`);
        const preprocessed = await readJSON<PreprocessedReleaseData>(inputPath);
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
          stagePaths: {
            summary: summaryPath,
            grouped: groupedPath,
            structure: structurePath,
            script: scriptPath,
          }
        });

        logger.success(`多阶段加工完成`);
        logger.info(`输出文件:`);
        logger.info(`  - 摘要: ${summaryPath}`);
        logger.info(`  - 分组: ${groupedPath}`);
        logger.info(`  - 结构: ${structurePath}`);
        logger.info(`  - 脚本: ${scriptPath}`);
        logger.info(`统计信息:`);
        logger.info(`  - 摘要条目: ${artifacts.summary.items.length}`);
        logger.info(`  - 主题组数: ${artifacts.grouped.groups.length}`);
        logger.info(`  - 脚本片段: ${artifacts.script.segments.length}`);
      } catch (error: any) {
        logger.error(`脚本生成失败: ${error.message}`);
        process.exit(1);
      }
    });

  cmd
    .command('generate-show-notes <repo> <version>')
    .description('基于最终 script.json 生成播客 show notes 文本文件')
    .option('--script-input <path>', '脚本文件路径')
    .option('--output <path>', 'show notes 输出路径')
    .action(async (
      repo: string,
      version: string,
      options: {
        scriptInput?: string;
        output?: string;
      },
    ) => {
      try {
        const paths = getReleaseFilePaths(repo, version);
        const scriptPath = options.scriptInput || paths.script;
        const outputPath = options.output || paths.showNotes;

        await assertFileExists(scriptPath, '脚本文件不存在，请先运行 generate-script');

        logger.info(`开始生成 show notes: ${scriptPath}`);
        const script = await readJSON<PodcastScript>(scriptPath);
        const generator = new ShowNotesGenerator(
          appConfig.getLLMApiKey(),
          appConfig.getLLMModel(),
          appConfig.getLLMBaseUrl(),
        );

        const showNotes = await generator.generate(script);
        await generator.writeToFile(outputPath, showNotes);

        logger.success(`show notes 已保存到: ${outputPath}`);
      } catch (error: any) {
        logger.error(`show notes 生成失败: ${error.message}`);
        process.exit(1);
      }
    });

  return cmd;
}

async function assertFileExists(filePath: string, errorMessage: string): Promise<void> {
  if (!(await fileExists(filePath))) {
    throw new Error(`${errorMessage}: ${filePath}`);
  }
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

function parsePositiveInt(value: string): number {
  const n = Number.parseInt(value, 10);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error('必须是正整数');
  }
  return n;
}
