import {
  IssueDetail,
  PRDetail,
  RawReleaseData,
  ReleaseItem,
} from "../types/raw-data.js";
import {
  ChangeType,
  FilteredReleaseItem,
  PreprocessedReleaseData,
  PreprocessedReleaseItem,
} from "../types/processing.js";
import { getRepoSlug } from "../utils/release-paths.js";

interface ParsedReleaseNoteItem extends ReleaseItem {
  section: "changes" | "breaking" | "fixes" | "unknown";
  index: number;
  subcategory?: string;
  relatedNumbers: number[];
}

const BOT_AUTHOR_PATTERN = /bot$|\[bot\]|^renovate|^dependabot|barnacle/i;
const LOW_SIGNAL_PATTERN =
  /\b(chore\(deps\)|dependenc|\.github\/workflows|ci\b|workflow|test(?:s|ing)?\b|typo|spell|lint|format|prettier|eslint|build config|vite config|webpack config|docs only)\b/i;
const FEATURE_PATTERN = /\b(feat|feature|add|introduce|support|enable|allow|new)\b/i;
const BUGFIX_PATTERN = /\b(fix|bug|regression|resolve|prevent|correct|repair)\b/i;
const REFACTOR_PATTERN = /\b(refactor|cleanup|reorganize|rename|dedupe|simplify)\b/i;
const PERFORMANCE_PATTERN = /\b(perf|performance|faster|latency|throughput|optimi[sz]e)\b/i;
const SECURITY_PATTERN =
  /\b(security|credential|secret|ssrf|allowlist|permission|auth(?:entication|orization|z)?|sandbox|vulnerability)\b/i;
const DOCS_PATTERN = /\b(docs?|documentation|readme|guide|changelog)\b/i;
const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "into",
  "this",
  "that",
  "when",
  "while",
  "after",
  "before",
  "under",
  "over",
  "openclaw",
  "release",
  "github",
  "issue",
  "pull",
  "request",
  "improve",
  "update",
  "updates",
]);

export class ReleasePreprocessor {
  process(input: RawReleaseData): PreprocessedReleaseData {
    const releaseItems = this.collectReleaseItems(input);
    const releaseItemsByNumber = this.indexReleaseItemsByNumber(releaseItems);

    const candidates: PreprocessedReleaseItem[] = [];
    const matchedReleaseItemIndexes = new Set<number>();

    for (const [detailKey, detail] of Object.entries(input.details)) {
      const relatedReleaseItems = releaseItemsByNumber.get(detail.number) || [];
      relatedReleaseItems.forEach((item) => matchedReleaseItemIndexes.add(item.index));
      candidates.push(this.buildCandidate(detailKey, detail, relatedReleaseItems, input));
    }

    for (const releaseItem of releaseItems) {
      if (matchedReleaseItemIndexes.has(releaseItem.index)) {
        continue;
      }
      candidates.push(this.buildReleaseNoteOnlyCandidate(releaseItem, input));
    }

    const filteredOut: FilteredReleaseItem[] = [];
    const uniqueCandidates = this.filterAndDeduplicate(candidates, filteredOut);

    uniqueCandidates.sort((a, b) => b.priorityScore - a.priorityScore);

    return {
      source: input.source,
      metadata: {
        ...input.metadata,
        repoSlug: getRepoSlug(input.metadata.repository),
        preprocessedAt: new Date().toISOString(),
      },
      summary: {
        totalCandidates: candidates.length,
        keptItems: uniqueCandidates.length,
        filteredItems: filteredOut.length,
        breakingCount: uniqueCandidates.filter((item) => item.breakingChange).length,
        byCategory: this.countBy(uniqueCandidates, (item) => item.category),
        byChangeType: this.countBy(uniqueCandidates, (item) => item.changeType),
      },
      items: uniqueCandidates,
      filteredOut,
    };
  }

  private filterAndDeduplicate(
    candidates: PreprocessedReleaseItem[],
    filteredOut: FilteredReleaseItem[],
  ): PreprocessedReleaseItem[] {
    const supersededNumbers = this.findSupersededNumbers(candidates);
    const issuesCoveredByPR = this.findIssuesCoveredByPR(candidates);
    const seenTitles = new Map<string, PreprocessedReleaseItem>();
    const kept: PreprocessedReleaseItem[] = [];

    const sorted = [...candidates].sort((a, b) => b.priorityScore - a.priorityScore);

    for (const candidate of sorted) {
      const filterReason = this.getFilterReason(
        candidate,
        supersededNumbers,
        issuesCoveredByPR,
        seenTitles,
      );

      if (filterReason) {
        filteredOut.push({
          id: candidate.id,
          sourceType: candidate.sourceType,
          number: candidate.number,
          title: candidate.title,
          reason: filterReason,
        });
        continue;
      }

      const normalizedTitle = this.normalizeTitle(candidate.title);
      seenTitles.set(normalizedTitle, candidate);
      kept.push(candidate);
    }

    return kept;
  }

  private getFilterReason(
    candidate: PreprocessedReleaseItem,
    supersededNumbers: Set<number>,
    issuesCoveredByPR: Set<number>,
    seenTitles: Map<string, PreprocessedReleaseItem>,
  ): string | null {
    if (!candidate.title.trim()) {
      return "标题为空";
    }

    if (candidate.number && supersededNumbers.has(candidate.number)) {
      return "已被更新的 PR 明确 supersede";
    }

    if (
      candidate.sourceType === "issue" &&
      candidate.number &&
      issuesCoveredByPR.has(candidate.number)
    ) {
      return "对应问题已被关联 PR 覆盖";
    }

    if (BOT_AUTHOR_PATTERN.test(candidate.author)) {
      return "机器人提交或自动化账号";
    }

    if (!candidate.breakingChange && this.isLowSignalCandidate(candidate)) {
      return "低信号工程性变更";
    }

    const normalizedTitle = this.normalizeTitle(candidate.title);
    if (seenTitles.has(normalizedTitle)) {
      return `与 ${seenTitles.get(normalizedTitle)?.id} 重复`;
    }

    return null;
  }

  private findSupersededNumbers(candidates: PreprocessedReleaseItem[]): Set<number> {
    const superseded = new Set<number>();

    for (const candidate of candidates) {
      const text = `${candidate.title}\n${candidate.summary}\n${candidate.sourceReferences.releaseNoteText || ""}`;
      const matches = text.matchAll(/supersedes\s+#(\d+)/gi);
      for (const match of matches) {
        superseded.add(Number(match[1]));
      }
    }

    return superseded;
  }

  private findIssuesCoveredByPR(candidates: PreprocessedReleaseItem[]): Set<number> {
    const issueNumbers = new Set<number>();

    for (const candidate of candidates) {
      if (candidate.sourceType !== "pr") {
        continue;
      }
      for (const issueNumber of candidate.sourceReferences.relatedIssues) {
        issueNumbers.add(issueNumber);
      }
    }

    return issueNumbers;
  }

  private collectReleaseItems(input: RawReleaseData): ParsedReleaseNoteItem[] {
    const fromCategories = this.itemsFromStructuredCategories(input.releaseNote.categories);
    const fromBody = this.parseReleaseBody(input.releaseNote.body);
    const merged = new Map<string, ParsedReleaseNoteItem>();

    for (const item of [...fromCategories, ...fromBody]) {
      const key = `${item.section}:${item.text}`.toLowerCase();
      if (!merged.has(key)) {
        merged.set(key, item);
      }
    }

    return Array.from(merged.values()).map((item, index) => ({
      ...item,
      index,
    }));
  }

  private itemsFromStructuredCategories(
    categories: RawReleaseData["releaseNote"]["categories"],
  ): ParsedReleaseNoteItem[] {
    const items: ParsedReleaseNoteItem[] = [];
    const sections: Array<keyof RawReleaseData["releaseNote"]["categories"]> = [
      "changes",
      "breaking",
      "fixes",
    ];

    for (const section of sections) {
      for (const item of categories[section]) {
        items.push(this.toParsedReleaseItem(item, section));
      }
    }

    return items;
  }

  private parseReleaseBody(body: string): ParsedReleaseNoteItem[] {
    const items: ParsedReleaseNoteItem[] = [];
    const lines = body.split("\n");
    let currentSection: ParsedReleaseNoteItem["section"] = "unknown";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }

      if (/^#{2,3}\s*(what\'s changed|changes)\b/i.test(trimmed)) {
        currentSection = "changes";
        continue;
      }

      if (/^#{2,3}\s*breaking changes\b/i.test(trimmed)) {
        currentSection = "breaking";
        continue;
      }

      if (/^#{2,3}\s*(bug fixes|fixes)\b/i.test(trimmed)) {
        currentSection = "fixes";
        continue;
      }

      if (!/^[-*]\s+/.test(trimmed)) {
        continue;
      }

      items.push(this.toParsedReleaseItem({ text: trimmed.replace(/^[-*]\s+/, "") }, currentSection));
    }

    return items;
  }

  private toParsedReleaseItem(
    item: ReleaseItem,
    section: ParsedReleaseNoteItem["section"],
  ): ParsedReleaseNoteItem {
    const cleanedText = item.text.replace(/\s+/g, " ").trim();
    const prefixMatch = cleanedText.match(
      /^([A-Za-z][A-Za-z0-9+.-]*)(?:\/([A-Za-z][A-Za-z0-9+.-]*))?:/,
    );
    const relatedNumbers = Array.from(
      new Set(Array.from(cleanedText.matchAll(/#(\d+)/g)).map((match) => Number(match[1]))),
    );

    return {
      ...item,
      text: cleanedText,
      category: item.category || this.normalizeCategory(prefixMatch?.[1]),
      subcategory: this.normalizeCategory(prefixMatch?.[2]),
      prNumber: item.prNumber,
      issueNumber: item.issueNumber,
      relatedNumbers,
      section,
      index: -1,
    };
  }

  private indexReleaseItemsByNumber(items: ParsedReleaseNoteItem[]): Map<number, ParsedReleaseNoteItem[]> {
    const indexed = new Map<number, ParsedReleaseNoteItem[]>();

    for (const item of items) {
      for (const number of item.relatedNumbers) {
        const current = indexed.get(number) || [];
        current.push(item);
        indexed.set(number, current);
      }
    }

    return indexed;
  }

  private buildCandidate(
    detailKey: string,
    detail: PRDetail | IssueDetail,
    relatedReleaseItems: ParsedReleaseNoteItem[],
    input: RawReleaseData,
  ): PreprocessedReleaseItem {
    const category =
      this.pickFirstValue(relatedReleaseItems.map((item) => item.category)) ||
      this.inferCategoryFromLabels(detail.labels) ||
      this.inferCategoryFromTitle(detail.title) ||
      "General";
    const subcategory = this.pickFirstValue(relatedReleaseItems.map((item) => item.subcategory));
    const summary = this.extractSummary(detail.body, relatedReleaseItems[0]?.text);
    const breakingChange =
      relatedReleaseItems.some((item) => item.section === "breaking") ||
      /breaking|migration|incompatible/i.test(`${detail.title}\n${detail.body}`);
    const changeType = this.inferChangeType(detail.title, detail.body, detail.labels, breakingChange);
    const sourceReferences = this.buildSourceReferences(detail, relatedReleaseItems, input.details, detailKey);
    const keywords = this.extractKeywords(
      [detail.title, summary, detail.body, relatedReleaseItems[0]?.text || ""],
      detail.labels,
      category,
      subcategory,
    );
    const priorityScore = this.calculatePriorityScore({
      sourceType: detail.type,
      changeType,
      breakingChange,
      labels: detail.labels,
      category,
      stats:
        detail.type === "pr"
          ? {
              commits: detail.commits,
              filesChanged: detail.filesChanged,
              additions: detail.additions,
              deletions: detail.deletions,
            }
          : {
              comments: detail.comments.length,
            },
    });

    return {
      id: detailKey,
      sourceType: detail.type,
      number: detail.number,
      title: detail.title.trim(),
      summary,
      author: detail.author || "unknown",
      labels: detail.labels,
      category,
      subcategory,
      changeType,
      keywords,
      breakingChange,
      priorityScore,
      releaseSection: this.pickFirstValue(relatedReleaseItems.map((item) => item.section)) || "unknown",
      sourceReferences,
      stats:
        detail.type === "pr"
          ? {
              commits: detail.commits,
              filesChanged: detail.filesChanged,
              additions: detail.additions,
              deletions: detail.deletions,
            }
          : {
              comments: detail.comments.length,
            },
    };
  }

  private buildReleaseNoteOnlyCandidate(
    item: ParsedReleaseNoteItem,
    input: RawReleaseData,
  ): PreprocessedReleaseItem {
    const category = item.category || "General";
    const breakingChange =
      item.section === "breaking" || /breaking|migration|incompatible/i.test(item.text);
    const changeType = this.inferChangeType(item.text, item.text, [], breakingChange);
    const relatedPRs: number[] = [];
    const relatedIssues: number[] = [];

    for (const number of item.relatedNumbers) {
      const detail = input.details[`pr-${number}`] || input.details[`issue-${number}`];
      if (detail?.type === "pr") {
        relatedPRs.push(number);
      } else if (detail?.type === "issue") {
        relatedIssues.push(number);
      }
    }

    return {
      id: `note-${item.index + 1}`,
      sourceType: "release-note",
      title: this.stripCategoryPrefix(item.text),
      summary: item.text,
      author: "release-note",
      labels: [],
      category,
      subcategory: item.subcategory,
      changeType,
      keywords: this.extractKeywords([item.text], [], category, item.subcategory),
      breakingChange,
      priorityScore: this.calculatePriorityScore({
        sourceType: "release-note",
        changeType,
        breakingChange,
        labels: [],
        category,
      }),
      releaseSection: item.section,
      sourceReferences: {
        releaseNoteText: item.text,
        relatedPRs,
        relatedIssues,
      },
    };
  }

  private buildSourceReferences(
    detail: PRDetail | IssueDetail,
    relatedReleaseItems: ParsedReleaseNoteItem[],
    detailMap: RawReleaseData["details"],
    detailKey: string,
  ): PreprocessedReleaseItem["sourceReferences"] {
    const relatedPRs = new Set<number>();
    const relatedIssues = new Set<number>();

    if (detail.type === "pr") {
      relatedPRs.add(detail.number);
    } else {
      relatedIssues.add(detail.number);
    }

    for (const releaseItem of relatedReleaseItems) {
      for (const number of releaseItem.relatedNumbers) {
        const relatedDetail = detailMap[`pr-${number}`] || detailMap[`issue-${number}`];
        if (relatedDetail?.type === "pr") {
          relatedPRs.add(number);
        } else if (relatedDetail?.type === "issue") {
          relatedIssues.add(number);
        }
      }
    }

    return {
      detailKey,
      releaseNoteText: this.pickFirstValue(relatedReleaseItems.map((item) => item.text)),
      relatedPRs: Array.from(relatedPRs),
      relatedIssues: Array.from(relatedIssues),
    };
  }

  private extractSummary(body: string, fallback?: string): string {
    const cleaned = this.cleanMarkdown(body);
    const userVisibleSection = this.extractUserVisibleBullets(body);

    if (userVisibleSection.length > 0) {
      return userVisibleSection.slice(0, 3).join(" ").slice(0, 320);
    }

    if (cleaned) {
      return cleaned.slice(0, 320);
    }

    return fallback || "";
  }

  private extractUserVisibleBullets(body: string): string[] {
    const lines = body.split("\n");
    let inTargetSection = false;
    const bullets: string[] = [];

    for (const line of lines) {
      const trimmed = line.trim();
      if (/^##\s*user-visible\s*\/\s*behavior changes/i.test(trimmed)) {
        inTargetSection = true;
        continue;
      }

      if (inTargetSection && /^##\s+/.test(trimmed)) {
        break;
      }

      if (inTargetSection && /^[-*]\s+/.test(trimmed)) {
        bullets.push(this.cleanMarkdown(trimmed.replace(/^[-*]\s+/, "")));
      }
    }

    return bullets.filter(Boolean);
  }

  private cleanMarkdown(text: string): string {
    return text
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[(.*?)\]\(.*?\)/g, "$1")
      .replace(/^#+\s+/gm, "")
      .replace(/^[-*]\s+/gm, "")
      .replace(/^>\s+/gm, "")
      .replace(/\r/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  private inferChangeType(
    title: string,
    body: string,
    labels: string[],
    breakingChange: boolean,
  ): ChangeType {
    const explicitType = this.extractExplicitChangeType(body);
    if (explicitType) {
      return explicitType;
    }

    const corpus = `${title}\n${body}\n${labels.join(" ")}`;

    if (BUGFIX_PATTERN.test(corpus)) {
      return "bugfix";
    }
    if (FEATURE_PATTERN.test(corpus)) {
      return "feature";
    }
    if (REFACTOR_PATTERN.test(corpus)) {
      return "refactor";
    }
    if (DOCS_PATTERN.test(corpus)) {
      return "docs";
    }
    if (PERFORMANCE_PATTERN.test(corpus)) {
      return "performance";
    }
    if (breakingChange && SECURITY_PATTERN.test(corpus)) {
      return "security";
    }
    if (SECURITY_PATTERN.test(corpus)) {
      return "security";
    }
    return "chore";
  }

  private extractExplicitChangeType(body: string): ChangeType | null {
    const checks: Array<{ pattern: RegExp; type: ChangeType }> = [
      { pattern: /-\s+\[x\]\s+feature\b/i, type: "feature" },
      { pattern: /-\s+\[x\]\s+bug fix\b/i, type: "bugfix" },
      { pattern: /-\s+\[x\]\s+docs\b/i, type: "docs" },
      { pattern: /-\s+\[x\]\s+refactor\b/i, type: "refactor" },
      { pattern: /-\s+\[x\]\s+security hardening\b/i, type: "security" },
      { pattern: /-\s+\[x\]\s+chore\/infra\b/i, type: "chore" },
    ];

    for (const check of checks) {
      if (check.pattern.test(body)) {
        return check.type;
      }
    }

    return null;
  }

  private inferCategoryFromLabels(labels: string[]): string | null {
    for (const label of labels) {
      if (label.startsWith("app:")) {
        return this.normalizeCategory(label.split(":")[1]) || null;
      }
      if (label.includes(":")) {
        const [, value] = label.split(":", 2);
        const normalized = this.normalizeCategory(value);
        if (normalized && !["Xl", "L", "M", "S", "Xs"].includes(normalized)) {
          return normalized;
        }
      }
      if (/^(cli|gateway|agents|commands|android|ios|macos|docker|browser|telegram|matrix)$/i.test(label)) {
        return this.normalizeCategory(label) || null;
      }
    }

    return null;
  }

  private inferCategoryFromTitle(title: string): string | null {
    const prefixMatch = title.match(/^([A-Za-z][A-Za-z0-9+.-]*)(?:\(([A-Za-z][A-Za-z0-9+.-]*)\))?:/);
    if (prefixMatch?.[2]) {
      return this.normalizeCategory(prefixMatch[2]) || null;
    }
    if (prefixMatch?.[1]) {
      return this.normalizeCategory(prefixMatch[1]) || null;
    }
    return null;
  }

  private normalizeCategory(value?: string): string | undefined {
    if (!value) {
      return undefined;
    }

    const trimmed = value.trim();
    const normalized = trimmed.toLowerCase();
    const known: Record<string, string> = {
      cli: "CLI",
      tui: "TUI",
      ui: "UI",
      ux: "UX",
      api: "API",
      ios: "iOS",
      macos: "macOS",
      acp: "ACP",
      acpx: "ACPX",
      cdp: "CDP",
      dm: "DM",
      wsl2: "WSL2",
    };

    if (known[normalized]) {
      return known[normalized];
    }

    return trimmed
      .split(/[-_\s]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(" ");
  }

  private stripCategoryPrefix(text: string): string {
    return text.replace(/^([A-Za-z][A-Za-z0-9+.-]*)(?:\/[A-Za-z][A-Za-z0-9+.-]*)?:\s*/, "");
  }

  private extractKeywords(
    texts: string[],
    labels: string[],
    category: string,
    subcategory?: string,
  ): string[] {
    const found = new Map<string, string>();
    const source = texts.filter(Boolean).join(" \n ");

    for (const match of source.matchAll(/`([^`]+)`/g)) {
      this.addKeyword(found, match[1]);
    }

    for (const label of labels) {
      if (/^size:/i.test(label) || /maintainer/i.test(label)) {
        continue;
      }
      this.addKeyword(found, label.replace(/^[^:]+:/, ""));
    }

    for (const token of source.match(/[A-Za-z][A-Za-z0-9./:_-]{2,}/g) || []) {
      this.addKeyword(found, token);
    }

    this.addKeyword(found, category);
    this.addKeyword(found, subcategory);

    return Array.from(found.values()).slice(0, 8);
  }

  private addKeyword(target: Map<string, string>, value?: string): void {
    if (!value) {
      return;
    }

    const normalized = value.trim().replace(/^:+|:+$/g, "");
    if (!normalized) {
      return;
    }

    const key = normalized.toLowerCase();
    if (STOPWORDS.has(key) || /^\d+$/.test(key) || key.length < 3) {
      return;
    }

    if (!target.has(key)) {
      target.set(key, normalized);
    }
  }

  private calculatePriorityScore(input: {
    sourceType: PreprocessedReleaseItem["sourceType"];
    changeType: ChangeType;
    breakingChange: boolean;
    labels: string[];
    category: string;
    stats?: PreprocessedReleaseItem["stats"];
  }): number {
    let score = 30;

    if (input.breakingChange) {
      score += 25;
    }

    const typeWeight: Record<ChangeType, number> = {
      feature: 18,
      bugfix: 16,
      performance: 15,
      security: 20,
      refactor: 9,
      docs: 4,
      chore: 2,
    };
    score += typeWeight[input.changeType];

    if (/gateway|auth|token|browser|security/i.test(input.category)) {
      score += 6;
    }

    if (input.sourceType === "release-note") {
      score -= 4;
    }

    if (input.labels.some((label) => /^size:\s*xl$/i.test(label))) {
      score += 8;
    }
    if (input.labels.some((label) => /^size:\s*l$/i.test(label))) {
      score += 5;
    }
    if (input.labels.some((label) => /maintainer/i.test(label))) {
      score += 2;
    }

    if (input.stats?.filesChanged && input.stats.filesChanged > 10) {
      score += 4;
    }
    if (input.stats?.filesChanged && input.stats.filesChanged > 20) {
      score += 4;
    }
    if (input.stats?.additions && input.stats.additions > 300) {
      score += 4;
    }
    if (input.stats?.commits && input.stats.commits > 5) {
      score += 3;
    }
    if (input.stats?.comments && input.stats.comments > 3) {
      score += 3;
    }

    return Math.max(0, Math.min(100, score));
  }

  private isLowSignalCandidate(candidate: PreprocessedReleaseItem): boolean {
    const corpus = `${candidate.title}\n${candidate.summary}\n${candidate.labels.join(" ")}`;
    return LOW_SIGNAL_PATTERN.test(corpus) && candidate.priorityScore < 70;
  }

  private normalizeTitle(title: string): string {
    return title
      .toLowerCase()
      .replace(/supersedes\s+#\d+/g, "")
      .replace(/fixes\s+#\d+/g, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  private countBy<T>(items: T[], getKey: (item: T) => string): Record<string, number> {
    return items.reduce<Record<string, number>>((acc, item) => {
      const key = getKey(item) || "unknown";
      acc[key] = (acc[key] || 0) + 1;
      return acc;
    }, {});
  }

  private pickFirstValue<T>(values: Array<T | null | undefined>): T | undefined {
    return values.find((value): value is T => value !== undefined && value !== null);
  }
}
