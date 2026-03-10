// GitHub Release Note 采集器

import { BaseFetcher } from './base.js';
import { RawReleaseData, ReleaseItem } from '../types/raw-data.js';
import { ghCli } from '../utils/gh-cli.js';
import { logger } from '../utils/logger.js';

export class GitHubReleaseFetcher extends BaseFetcher<RawReleaseData> {
  async fetch(repo: string, version: string): Promise<RawReleaseData> {
    logger.startSpinner(`正在获取 ${repo} ${version} 的 Release 信息...`);

    // 检查 gh CLI
    const isInstalled = await ghCli.isInstalled();
    if (!isInstalled) {
      logger.failSpinner();
      throw new Error('GitHub CLI (gh) 未安装，请先安装: https://cli.github.com/');
    }

    // 获取 Release 信息
    const release = await ghCli.getRelease(repo, version);
    logger.updateSpinner('正在解析 Release Note...');

    // 解析 Release Note
    const categories = this.parseReleaseNote(release.body);

    // 提取所有 PR/Issue 编号
    const numbers = this.extractNumbers(release.body);
    logger.updateSpinner(`正在获取 ${numbers.pr.length} 个 PR 和 ${numbers.issue.length} 个 Issue 的详情...`);

    // 批量获取详情
    const details = await ghCli.getDetails(repo, numbers);
    logger.succeedSpinner(`成功获取 ${Object.keys(details).length} 个条目的详情`);

    return {
      source: 'github-release',
      metadata: {
        repository: repo,
        version: release.tagName || version,
        publishedAt: release.publishedAt,
        url: release.url
      },
      releaseNote: {
        body: release.body,
        categories
      },
      details
    };
  }

  /**
   * 解析 Release Note，提取分类
   */
  private parseReleaseNote(body: string): {
    changes: ReleaseItem[];
    breaking: ReleaseItem[];
    fixes: ReleaseItem[];
  } {
    const categories = {
      changes: [] as ReleaseItem[],
      breaking: [] as ReleaseItem[],
      fixes: [] as ReleaseItem[]
    };

    const lines = body.split('\n');
    let currentCategory: 'changes' | 'breaking' | 'fixes' | null = null;

    for (const line of lines) {
      const trimmed = line.trim();

      // 检测分类标题
      if (trimmed.match(/^##\s*(What's Changed|Changes)/i)) {
        currentCategory = 'changes';
        continue;
      } else if (trimmed.match(/^##\s*Breaking Changes/i)) {
        currentCategory = 'breaking';
        continue;
      } else if (trimmed.match(/^##\s*(Bug Fixes|Fixes)/i)) {
        currentCategory = 'fixes';
        continue;
      }

      // 提取列表项
      if (currentCategory && trimmed.startsWith('*')) {
        const item = this.parseReleaseItem(trimmed);
        if (item) {
          categories[currentCategory].push(item);
        }
      }
    }

    return categories;
  }

  /**
   * 解析单个 Release 条目
   */
  private parseReleaseItem(text: string): ReleaseItem | null {
    // 移除列表标记
    const cleaned = text.replace(/^\*\s*/, '');

    // 提取 PR/Issue 编号
    const prMatch = cleaned.match(/#(\d+)/);
    const prNumber = prMatch ? parseInt(prMatch[1]) : undefined;

    // 提取分类（如 "CLI/", "macOS/", "Telegram/"）
    const categoryMatch = cleaned.match(/^([A-Za-z]+)\//);
    const category = categoryMatch ? categoryMatch[1] : undefined;

    return {
      text: cleaned,
      prNumber,
      category
    };
  }

  /**
   * 提取所有 PR/Issue 编号
   * 通过解析 Markdown 链接来准确判断类型
   */
  private extractNumbers(body: string): { pr: number[], issue: number[] } {
    const prNumbers = new Set<number>();
    const issueNumbers = new Set<number>();

    // 匹配 Markdown 链接格式: [#123](url)
    // PR 链接: https://github.com/owner/repo/pull/123
    // Issue 链接: https://github.com/owner/repo/issues/123
    const linkPattern = /\[#(\d+)\]\(https:\/\/github\.com\/[^\/]+\/[^\/]+\/(pull|issues)\/\d+\)/g;
    const matches = body.matchAll(linkPattern);

    for (const match of matches) {
      const num = parseInt(match[1]);
      const type = match[2]; // 'pull' 或 'issues'

      if (type === 'pull') {
        prNumbers.add(num);
      } else if (type === 'issues') {
        issueNumbers.add(num);
      }
    }

    // 如果没有找到链接，回退到简单的 #123 匹配
    // 这种情况下默认当作 PR 处理
    if (prNumbers.size === 0 && issueNumbers.size === 0) {
      const simpleMatches = body.matchAll(/#(\d+)/g);
      for (const match of simpleMatches) {
        const num = parseInt(match[1]);
        prNumbers.add(num);
      }
    }

    return {
      pr: Array.from(prNumbers),
      issue: Array.from(issueNumbers)
    };
  }
}
