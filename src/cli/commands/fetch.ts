// 阶段1: 数据采集命令

import { Command } from 'commander';
import { join } from 'path';
import { GitHubReleaseFetcher } from '../../fetchers/github-release.js';
import { writeJSON } from '../../utils/file-io.js';
import { logger } from '../../utils/logger.js';

export function createFetchCommand(): Command {
  const cmd = new Command('fetch');
  cmd.description('采集数据（阶段1）');

  cmd
    .command('github-release <repo> <version>')
    .description('采集 GitHub Release Note 及关联 PR/Issue')
    .action(async (repo: string, version: string) => {
      try {
        logger.info(`开始采集 ${repo} ${version} 的数据...`);

        const fetcher = new GitHubReleaseFetcher();
        const data = await fetcher.fetch(repo, version);

        // 生成输出文件名
        const repoName = repo.split('/')[1] || repo;
        const outputPath = join(process.cwd(), 'data', 'raw', `${repoName}-${version}.json`);

        // 保存数据
        await writeJSON(outputPath, data);
        logger.success(`数据已保存到: ${outputPath}`);

        // 显示统计信息
        const totalItems =
          data.releaseNote.categories.changes.length +
          data.releaseNote.categories.breaking.length +
          data.releaseNote.categories.fixes.length;

        logger.info(`统计信息:`);
        logger.info(`  - Release Note 条目: ${totalItems}`);
        logger.info(`  - PR/Issue 详情: ${Object.keys(data.details).length}`);
      } catch (error: any) {
        logger.error(`采集失败: ${error.message}`);
        process.exit(1);
      }
    });

  return cmd;
}
