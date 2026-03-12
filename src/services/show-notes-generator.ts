import { writeFile } from "fs/promises";
import { SHOW_NOTES_SYSTEM_PROMPT, buildShowNotesPrompt } from "../prompts/show-notes.js";
import { LLMClient } from "../processors/llm/client.js";
import { PodcastScript } from "../types/podcast-script.js";
import { PodcastShowNotes } from "../types/show-notes.js";
import { ensureDir } from "../utils/file-io.js";
import { logger } from "../utils/logger.js";
import { dirname } from "path";

interface JSONLLMClient {
  generateJSON<T>(
    prompt: string,
    options?: {
      systemPrompt?: string;
      model?: string;
      temperature?: number;
      maxTokens?: number;
      timeout?: number;
      stream?: boolean;
      onProgress?: (chunk: string) => void;
    },
  ): Promise<T>;
}

export class ShowNotesGenerator {
  private llmClient: JSONLLMClient;

  constructor(
    apiKey: string,
    private readonly model: string,
    baseUrl?: string,
    llmClient?: JSONLLMClient,
  ) {
    this.llmClient = llmClient || new LLMClient(apiKey, baseUrl);
  }

  async generate(script: PodcastScript): Promise<PodcastShowNotes> {
    logger.startSpinner("正在生成 show notes...");

    try {
      const prompt = buildShowNotesPrompt(script);
      const draft = await this.llmClient.generateJSON<PodcastShowNotes>(prompt, {
        systemPrompt: SHOW_NOTES_SYSTEM_PROMPT,
        model: this.model,
        temperature: 0.4,
        maxTokens: 1200,
        stream: true,
      });

      const showNotes = this.normalizeShowNotes(draft, script);
      this.validateShowNotes(showNotes);

      logger.succeedSpinner("show notes 生成完成");
      return showNotes;
    } catch (error) {
      logger.failSpinner("show notes 生成失败");
      throw error;
    }
  }

  renderText(showNotes: PodcastShowNotes): string {
    const lines = [
      showNotes.title,
      "",
      showNotes.overview,
      "",
      "本期重点",
      ...showNotes.highlights.map((item, index) => `${index + 1}. ${item}`),
    ];

    return `${lines.join("\n")}\n`;
  }

  async writeToFile(outputPath: string, showNotes: PodcastShowNotes): Promise<void> {
    await ensureDir(dirname(outputPath));
    await writeFile(outputPath, this.renderText(showNotes), "utf-8");
  }

  private normalizeShowNotes(
    draft: PodcastShowNotes,
    script: PodcastScript,
  ): PodcastShowNotes {
    const fallbackTitle = `${script.metadata.title} 节目概要`;
    const title = draft.title?.trim() || fallbackTitle;
    const overview =
      draft.overview?.trim() ||
      script.metadata.description?.trim() ||
      "本期围绕版本更新里的关键变化做了一次简洁梳理。";
    const highlights = Array.isArray(draft.highlights)
      ? draft.highlights
          .filter((item): item is string => typeof item === "string")
          .map((item) => item.trim())
          .filter(Boolean)
          .slice(0, 5)
      : [];
    const generatedAt = this.normalizeGeneratedAt(draft.generatedAt);

    return {
      title,
      overview,
      highlights:
        highlights.length > 0
          ? highlights
          : this.buildFallbackHighlights(script),
      generatedAt,
    };
  }

  private buildFallbackHighlights(script: PodcastScript): string[] {
    const highlights: string[] = [];

    for (const segment of script.segments) {
      if (segment.type === "intro" || segment.type === "outro") {
        continue;
      }

      const text = segment.text.trim();
      if (!text) {
        continue;
      }

      highlights.push(text.length > 70 ? `${text.slice(0, 70)}...` : text);
      if (highlights.length >= 4) {
        break;
      }
    }

    if (highlights.length > 0) {
      return highlights;
    }

    return [script.metadata.description || "本期介绍了这一版更新里最值得关注的变化。"];
  }

  private normalizeGeneratedAt(value: string | undefined): string {
    if (!value) {
      return new Date().toISOString();
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return new Date().toISOString();
    }

    return date.toISOString();
  }

  private validateShowNotes(showNotes: PodcastShowNotes): void {
    if (!showNotes.title.trim()) {
      throw new Error("show notes 缺少标题");
    }

    if (!showNotes.overview.trim()) {
      throw new Error("show notes 缺少概要");
    }

    if (!Array.isArray(showNotes.highlights) || showNotes.highlights.length === 0) {
      throw new Error("show notes 缺少重点列表");
    }

    if (Number.isNaN(new Date(showNotes.generatedAt).getTime())) {
      throw new Error("show notes generatedAt 不是合法时间");
    }
  }
}
