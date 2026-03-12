// 音频配置格式定义

export interface AudioConfig {
  tts: {
    provider: 'edge' | 'openai' | 'google' | 'azure';
    voices: {
      host: string;
      guest: string;
    };
    speed: number;
    pitch: number;
  };
  ffmpeg: {
    format: 'mp3' | 'wav';
    bitrate: string;
    sampleRate: number;
  };
  timing: {
    defaultPause: number;    // 默认停顿（毫秒）
    topicTransition: number; // 话题切换停顿
    qaGap: number;           // 问答间隔
  };
  transition: {
    introText: string;       // 最终音频前置欢迎语
    outroText: string;       // 最终音频结束语
  };
}

export const DEFAULT_AUDIO_CONFIG: AudioConfig = {
  tts: {
    provider: 'edge',
    voices: {
      host: 'zh-CN-XiaoxiaoNeural',
      guest: 'zh-CN-YunxiNeural'
    },
    speed: 1.0,
    pitch: 1.0
  },
  ffmpeg: {
    format: 'mp3',
    bitrate: '128k',
    sampleRate: 44100
  },
  timing: {
    defaultPause: 300,       // 句子结束
    topicTransition: 1000,   // 话题切换
    qaGap: 800               // 问答间隔
  },
  transition: {
    introText: '',
    outroText: ''
  }
};

const EDGE_VOICE_PATTERN = /^[a-z]{2}-[A-Z]{2}-[\w]+Neural$/;

export function isEdgeVoice(value: unknown): value is string {
  return typeof value === 'string' && EDGE_VOICE_PATTERN.test(value);
}

export function normalizeAudioConfig(config?: Partial<AudioConfig> | null): AudioConfig {
  return {
    ...DEFAULT_AUDIO_CONFIG,
    ...config,
    tts: {
      ...DEFAULT_AUDIO_CONFIG.tts,
      ...config?.tts,
      provider: 'edge',
      voices: {
        host: isEdgeVoice(config?.tts?.voices?.host)
          ? config.tts!.voices.host
          : DEFAULT_AUDIO_CONFIG.tts.voices.host,
        guest: isEdgeVoice(config?.tts?.voices?.guest)
          ? config.tts!.voices.guest
          : DEFAULT_AUDIO_CONFIG.tts.voices.guest
      }
    },
    ffmpeg: {
      ...DEFAULT_AUDIO_CONFIG.ffmpeg,
      ...config?.ffmpeg
    },
    timing: {
      ...DEFAULT_AUDIO_CONFIG.timing,
      ...config?.timing
    },
    transition: {
      introText:
        typeof config?.transition?.introText === 'string'
          ? config.transition.introText.trim()
          : DEFAULT_AUDIO_CONFIG.transition.introText,
      outroText:
        typeof config?.transition?.outroText === 'string'
          ? config.transition.outroText.trim()
          : DEFAULT_AUDIO_CONFIG.transition.outroText
    }
  };
}
