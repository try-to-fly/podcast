import { AudioConfig } from '../types/audio-config.js';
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

function createTransitionSegment(
  type: 'intro' | 'outro',
  text: string,
  pauseAfter: number,
): Segment | null {
  const normalizedText = ensureTrailingPunctuation(text);
  if (!normalizedText) {
    return null;
  }

  return {
    type,
    speaker: 'host',
    text: normalizedText,
    timing: {
      pauseBefore: 0,
      pauseAfter,
    },
  };
}

/**
 * 为最终音频补齐过渡段：
 * - 可选的 config 欢迎语
 * - metadata 里的 title/description 播报
 * - 正文脚本
 * - 可选的 config 结束语
 */
export function getSegmentsForSynthesis(
  script: PodcastScript,
  audioConfig?: Pick<AudioConfig, 'timing' | 'transition'>,
): Segment[] {
  const title = script.metadata?.title?.trim() ?? '';
  const description = script.metadata?.description?.trim() ?? '';
  const transitionPause = audioConfig?.timing.topicTransition ?? 1000;

  const result: Segment[] = [];
  const introTransition = createTransitionSegment(
    'intro',
    audioConfig?.transition?.introText ?? '',
    transitionPause,
  );
  if (introTransition) {
    result.push(introTransition);
  }

  const parts: string[] = [];
  if (title) {
    parts.push(ensureTrailingPunctuation(title));
  }
  if (description) {
    parts.push(description.trim());
  }

  if (parts.length > 0) {
    result.push({
      type: 'intro',
      speaker: 'host',
      text: parts.join('\n\n'),
      timing: {
        pauseBefore: 0,
        pauseAfter: 800,
      },
    });
  }

  result.push(...script.segments);

  const outroTransition = createTransitionSegment(
    'outro',
    audioConfig?.transition?.outroText ?? '',
    transitionPause,
  );
  if (outroTransition) {
    result.push(outroTransition);
  }

  if (result.length === script.segments.length) {
    return script.segments;
  }

  return result;
}
