// GitHub CLI 封装

import { exec } from 'child_process';
import { promisify } from 'util';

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
    const cmd = `gh pr view ${number} --repo ${repo} --json number,title,body,author,labels,commits,additions,deletions,files`;
    const { stdout } = await execAsync(cmd);
    const data = JSON.parse(stdout);
    return {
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
  }

  /**
   * 获取 Issue 详情
   */
  async getIssue(repo: string, number: number): Promise<any> {
    const cmd = `gh issue view ${number} --repo ${repo} --json number,title,body,author,labels,comments,state`;
    const { stdout } = await execAsync(cmd);
    const data = JSON.parse(stdout);

    // 跳过已关闭且无关联 PR 的 Issue
    if (data.state === 'CLOSED') {
      return null;
    }

    return {
      type: 'issue',
      number: data.number,
      title: data.title,
      body: data.body?.substring(0, 2000) || '',
      author: data.author?.login || 'unknown',
      labels: data.labels?.map((l: any) => l.name) || [],
      comments: data.comments?.slice(0, 5).map((c: any) => ({
        author: c.author?.login || 'unknown',
        body: c.body?.substring(0, 500) || '',
        createdAt: c.createdAt
      })) || []
    };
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
      } catch (error) {
        console.error(`Failed to fetch PR #${num}:`, error);
      }
    }

    // 获取 Issue 详情
    for (const num of numbers.issue) {
      try {
        const issue = await this.getIssue(repo, num);
        if (issue) {
          details[`issue-${num}`] = issue;
        }
      } catch (error) {
        console.error(`Failed to fetch Issue #${num}:`, error);
      }
    }

    return details;
  }
}

export const ghCli = new GitHubCLI();
