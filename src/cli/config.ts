// 配置管理

import Configstore from "configstore";
import {
  DEFAULT_AUDIO_CONFIG,
  AudioConfig,
  normalizeAudioConfig,
} from "../types/audio-config.js";

const config = new Configstore("podcast-generator", {
  llm: {
    provider: "openai",
    apiKey: "",
    model: "gpt-5.2",
    baseUrl: "",
  },
  tts: {
    provider: "edge",
    proxy: "",
    timeout: 90000,
  },
  audio: DEFAULT_AUDIO_CONFIG,
});

export class Config {
  /**
   * 获取配置值
   */
  get(key: string): any {
    return config.get(key);
  }

  /**
   * 设置配置值
   */
  set(key: string, value: any): void {
    config.set(key, value);
  }

  /**
   * 获取所有配置
   */
  getAll(): any {
    return config.all;
  }

  /**
   * 检查配置是否完整
   */
  validate(): { valid: boolean; missing: string[] } {
    const missing: string[] = [];

    if (!this.get("llm.apiKey")) {
      missing.push("llm.apiKey");
    }

    return {
      valid: missing.length === 0,
      missing,
    };
  }

  /**
   * 获取 LLM API Key
   */
  getLLMApiKey(): string {
    const key = this.get("llm.apiKey");
    if (!key) {
      throw new Error(
        "LLM API Key 未配置，请运行: podcast config set llm.apiKey <key>",
      );
    }
    return key;
  }

  /**
   * 获取 LLM Base URL
   */
  getLLMBaseUrl(): string | undefined {
    return this.get("llm.baseUrl");
  }

  /**
   * 获取 LLM 模型
   */
  getLLMModel(): string {
    const model = this.get("llm.model");
    if (typeof model !== "string" || !model.trim()) {
      throw new Error(
        "LLM 模型未配置，请运行: podcast config set llm.model <model>",
      );
    }

    return model;
  }

  getTTSProxy(): string | undefined {
    return this.get("tts.proxy") || undefined;
  }

  getTTSTimeout(): number {
    const timeout = this.get("tts.timeout");
    if (typeof timeout === "number") {
      return timeout;
    }

    if (typeof timeout === "string") {
      const parsed = Number(timeout);
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }

    return 90000;
  }

  /**
   * 获取音频配置
   */
  getAudioConfig(): AudioConfig {
    const normalized = normalizeAudioConfig(this.get("audio"));
    const stored = this.get("audio");

    if (JSON.stringify(stored) !== JSON.stringify(normalized)) {
      config.set("audio", normalized);
    }

    const ttsConfig = this.get("tts");
    const expectedTTSConfig = {
      provider: "edge",
      proxy: typeof ttsConfig?.proxy === "string" ? ttsConfig.proxy : "",
      timeout: this.getTTSTimeout(),
    };

    if (JSON.stringify(ttsConfig) !== JSON.stringify(expectedTTSConfig)) {
      config.set("tts", expectedTTSConfig);
    }

    return normalized;
  }
}

export const appConfig = new Config();
