// 音频配置格式定义

export interface AudioConfig {
  tts: {
    provider: 'openai' | 'google' | 'azure';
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
}

export const DEFAULT_AUDIO_CONFIG: AudioConfig = {
  tts: {
    provider: 'openai',
    voices: {
      host: 'alloy',
      guest: 'echo'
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
  }
};
