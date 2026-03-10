import { PodcastScript, Segment } from '../types/podcast-script.js';

const TRAILING_PUNCTUATION = /[。！？.!?…]$/u;

function ensureTrailingPunctuation(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) {
    return '';
  }

  if (TRAILING_PUNCTUATION.test(trimmed)) {
    return trimmed;
  }

  return `${trimmed}。`;
}

/**
 * 将脚本 metadata 里的 title/description 作为播报开头插入，避免直接进入正文显得突兀。
 * - 有 title：先播 title（自动补句号）
 * - 有 description：再播 description
 */
export function getSegmentsForSynthesis(script: PodcastScript): Segment[] {
  const title = script.metadata?.title?.trim() ?? '';
  const description = script.metadata?.description?.trim() ?? '';

  const parts: string[] = [];
  if (title) {
    parts.push(ensureTrailingPunctuation(title));
  }
  if (description) {
    parts.push(description);
  }

  if (parts.length === 0) {
    return script.segments;
  }

  const metadataIntro: Segment = {
    type: 'intro',
    speaker: 'host',
    text: parts.join('\n\n'),
    timing: {
      pauseBefore: 0,
      pauseAfter: 800,
    },
  };

  return [metadataIntro, ...script.segments];
}

