import { RawReleaseData } from "./raw-data.js";

export type PipelineStageName = "summary" | "grouped" | "structure" | "script";

export interface StageCacheMetadata {
  key: string;
  stage: PipelineStageName;
  savedAt: string;
  model: string;
}

export type ReleaseSourceType = "pr" | "issue" | "release-note";

export type ChangeType =
  | "feature"
  | "bugfix"
  | "docs"
  | "refactor"
  | "performance"
  | "security"
  | "chore";

export interface FilteredReleaseItem {
  id: string;
  sourceType: ReleaseSourceType;
  number?: number;
  title: string;
  reason: string;
  llmScore?: number;
}

export interface PreprocessedReleaseItem {
  id: string;
  sourceType: ReleaseSourceType;
  number?: number;
  title: string;
  summary: string;
  author: string;
  labels: string[];
  category: string;
  subcategory?: string;
  changeType: ChangeType;
  keywords: string[];
  breakingChange: boolean;
  priorityScore: number;
  llmFilterScore?: number;
  releaseSection: "changes" | "breaking" | "fixes" | "unknown";
  sourceReferences: {
    detailKey?: string;
    releaseNoteText?: string;
    relatedPRs: number[];
    relatedIssues: number[];
  };
  stats?: {
    commits?: number;
    filesChanged?: number;
    additions?: number;
    deletions?: number;
    comments?: number;
  };
}

export interface PreprocessedReleaseData {
  source: RawReleaseData["source"];
  metadata: RawReleaseData["metadata"] & {
    repoSlug: string;
    preprocessedAt: string;
  };
  summary: {
    totalCandidates: number;
    keptItems: number;
    filteredItems: number;
    breakingCount: number;
    byCategory: Record<string, number>;
    byChangeType: Record<string, number>;
  };
  items: PreprocessedReleaseItem[];
  filteredOut: FilteredReleaseItem[];
}

export interface SummaryStageItem {
  id: string;
  headline: string;
  summary: string;
  userImpact: string;
  technicalHighlights: string[];
  keywords: string[];
  category: string;
  changeType: ChangeType;
  breakingChange: boolean;
  priorityScore: number;
}

export interface SummaryStageResult {
  metadata: {
    repository: string;
    version: string;
    generatedAt: string;
    totalItems: number;
    batches: number;
    /**
     * 断点续跑用：预期的条目总数（与输入 items 长度一致）。
     */
    expectedTotalItems?: number;
    /**
     * 断点续跑用：已完成的条目数量。
     */
    completedItems?: number;
    /**
     * 断点续跑用：已完成的批次数。
     */
    completedBatches?: number;
    /**
     * 处理参数（便于排查问题，不参与业务逻辑）。
     */
    batchSize?: number;
    cache?: StageCacheMetadata;
  };
  items: SummaryStageItem[];
}

export interface TopicGroup {
  id: string;
  title: string;
  theme: string;
  rationale: string;
  priorityScore: number;
  itemIds: string[];
  highlights: string[];
  narrativeGoal: string;
}

export interface GroupedStageResult {
  metadata: {
    repository: string;
    version: string;
    generatedAt: string;
    totalGroups: number;
    totalItems?: number;
    coveredItems?: number;
    coverageRate?: number;
    cache?: StageCacheMetadata;
  };
  groups: TopicGroup[];
}

export interface NarrativeSegmentPlan {
  id: string;
  type: "intro" | "topic" | "qa" | "outro";
  speaker: "host" | "guest";
  topicId?: string;
  title: string;
  objective: string;
  itemIds: string[];
  keyPoints: string[];
  emphasis?: string[];
}

export interface NarrativeStructureStageResult {
  metadata: {
    repository: string;
    version: string;
    generatedAt: string;
    segmentCount: number;
    cache?: StageCacheMetadata;
  };
  storyArc: string;
  hook: string;
  closing: string;
  segments: NarrativeSegmentPlan[];
}
