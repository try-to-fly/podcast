// 原始数据格式定义

export interface RawReleaseData {
  source: 'github-release';
  metadata: {
    repository: string;      // 如 "openclaw/openclaw"
    version: string;         // 如 "v2026.3.8"
    publishedAt: string;
    url: string;
  };
  releaseNote: {
    body: string;            // Release Note 原始 Markdown
    categories: {            // 解析后的分类
      changes: ReleaseItem[];
      breaking: ReleaseItem[];
      fixes: ReleaseItem[];
    };
  };
  details: {                 // PR/Issue 详情
    [key: string]: PRDetail | IssueDetail;
  };
}

export interface ReleaseItem {
  text: string;              // 原始条目文本
  prNumber?: number;
  issueNumber?: number;
  category?: string;         // 如 "CLI", "macOS", "Telegram"
}

export interface PRDetail {
  type: 'pr';
  number: number;
  title: string;
  body: string;
  author: string;
  labels: string[];
  commits: number;
  filesChanged: number;
  additions: number;
  deletions: number;
}

export interface IssueDetail {
  type: 'issue';
  number: number;
  title: string;
  body: string;
  author: string;
  labels: string[];
  state?: string;
  comments: Comment[];
}

export interface Comment {
  author: string;
  body: string;
  createdAt: string;
}
