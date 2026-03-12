import { describe, expect, it } from 'vitest';
import { LLMClient } from './client.js';

describe('LLMClient', () => {
  it('未显式传入 model 时会直接报错，不使用任何兜底模型', async () => {
    const client = new LLMClient('test-key');

    await expect(
      client.chat(
        [{ role: 'user', content: 'hello' }],
        { temperature: 0.3 },
      ),
    ).rejects.toThrow('LLM 模型未指定，请显式传入 model');
  });
});
