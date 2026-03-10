// 播客脚本格式定义

import { StageCacheMetadata } from "./processing.js";

export interface PodcastScript {
  metadata: {
    title: string;
    description: string;
    duration: number;        // 预估时长（秒）
    generatedAt: string;
    cache?: StageCacheMetadata;
  };
  segments: Segment[];
}

export interface Segment {
  type: 'intro' | 'topic' | 'qa' | 'outro';
  speaker: 'host' | 'guest';
  text: string;
  timing: {
    pauseBefore: number;     // 前置停顿（毫秒）
    pauseAfter: number;      // 后置停顿（毫秒）
    emphasis?: string[];     // 需要强调的词
  };
  metadata?: {
    relatedPRs?: number[];
    relatedIssues?: number[];
    category?: string;
  };
}
