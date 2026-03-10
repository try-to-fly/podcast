// GitHub CLI 封装

import { exec } from 'child_process';
import { promisify } from 'util';
import { logger } from './logger.js';
import { cache } from './cache.js';

const execAsync = promisify(exec);

export class GitHubCLI {
  /**
   * 检查 gh CLI 是否已安装
   */
  async isInstalled(): Promise<boolean> {
    try {
      await execAsync('gh --version');
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 获取 Release 信息
   */
  async getRelease(repo: string, version: string): Promise<any> {
    const cmd = `gh release view ${version} --repo ${repo} --json body,publishedAt,url,tagName`;
    const { stdout } = await execAsync(cmd);
    return JSON.parse(stdout);
  }

  /**
   * 获取 PR 详情
   */
  async getPR(repo: string, number: number): Promise<any> {
    // 尝试从缓存获取
    const cacheKey = `${repo}:pr:${number}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    // 从 API 获取
    const cmd = `gh pr view ${number} --repo ${repo} --json number,title,body,author,labels,commits,additions,deletions,files`;
    const { stdout } = await execAsync(cmd);
    const data = JSON.parse(stdout);
    const result = {
      type: 'pr',
      number: data.number,
      title: data.title,
      body: data.body?.substring(0, 2000) || '', // 限制长度
      author: data.author?.login || 'unknown',
      labels: data.labels?.map((l: any) => l.name) || [],
      commits: data.commits?.totalCount || 0,
      filesChanged: data.files?.length || 0,
      additions: data.additions || 0,
      deletions: data.deletions || 0
    };

    // 保存到缓存
    cache.set(cacheKey, result);
    return result;
  }

  /**
   * 获取 Issue 详情
   */
  async getIssue(repo: string, number: number): Promise<any> {
    // 尝试从缓存获取
    const cacheKey = `${repo}:issue:${number}`;
    const cached = cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    // 从 API 获取
    const cmd = `gh issue view ${number} --repo ${repo} --json number,title,body,author,labels,comments,state`;
    const { stdout } = await execAsync(cmd);
    const data = JSON.parse(stdout);

    const result = {
      type: 'issue',
      number: data.number,
      title: data.title,
      body: data.body?.substring(0, 2000) || '',
      author: data.author?.login || 'unknown',
      labels: data.labels?.map((l: any) => l.name) || [],
      state: data.state,
      comments: data.comments?.slice(0, 5).map((c: any) => ({
        author: c.author?.login || 'unknown',
        body: c.body?.substring(0, 500) || '',
        createdAt: c.createdAt
      })) || []
    };

    // 保存到缓存
    cache.set(cacheKey, result);
    return result;
  }

  /**
   * 批量获取 PR/Issue 详情
   */
  async getDetails(repo: string, numbers: { pr: number[], issue: number[] }): Promise<Record<string, any>> {
    const details: Record<string, any> = {};

    // 获取 PR 详情
    for (const num of numbers.pr) {
      try {
        const pr = await this.getPR(repo, num);
        details[`pr-${num}`] = pr;
      } catch (error: any) {
        logger.warn(`获取 PR #${num} 失败: ${error.message}`);
      }
    }

    // 获取 Issue 详情
    for (const num of numbers.issue) {
      try {
        const issue = await this.getIssue(repo, num);
        details[`issue-${num}`] = issue;
      } catch (error: any) {
        logger.warn(`获取 Issue #${num} 失败: ${error.message}`);
      }
    }

    return details;
  }
}

export const ghCli = new GitHubCLI();
