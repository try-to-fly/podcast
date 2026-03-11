import { EdgeTTS } from 'node-edge-tts';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import pRetry from 'p-retry';

// 测试文本：中英文混合
const TEST_TEXT = `Hello, this is a voice test. 你好，这是一个音色测试。
I can speak both English and Chinese fluently. 我可以流利地说英语和中文。
This sample helps you choose the best voice for your podcast. 这个样本可以帮助你为播客选择最合适的音色。`;

// 配置
const TIMEOUT_MS = 120_000; // 120秒超时
const RETRY_OPTIONS = {
  retries: 3,
  onFailedAttempt: (error: any) => {
    console.log(`    重试 ${error.attemptNumber}/${error.retriesLeft + error.attemptNumber} 次...`);
  },
};

// zh-CN 音色列表
const ZH_CN_VOICES = [
  { name: 'zh-CN-XiaoxiaoNeural', gender: 'Female' },
  { name: 'zh-CN-YunxiNeural', gender: 'Male' },
  { name: 'zh-CN-YunjianNeural', gender: 'Male' },
  { name: 'zh-CN-XiaoyiNeural', gender: 'Female' },
  { name: 'zh-CN-YunyangNeural', gender: 'Male' },
  { name: 'zh-CN-XiaochenNeural', gender: 'Female' },
  { name: 'zh-CN-XiaochenMultilingualNeural4', gender: 'Female' },
  { name: 'zh-CN-XiaohanNeural', gender: 'Female' },
  { name: 'zh-CN-XiaomengNeural', gender: 'Female' },
  { name: 'zh-CN-XiaomoNeural', gender: 'Female' },
  { name: 'zh-CN-XiaoqiuNeural', gender: 'Female' },
  { name: 'zh-CN-XiaorouNeural', gender: 'Female' },
  { name: 'zh-CN-XiaoruiNeural', gender: 'Female' },
  { name: 'zh-CN-XiaoshuangNeural', gender: 'Female, Child' },
  { name: 'zh-CN-XiaoshuangMultilingualNeural4', gender: 'Female' },
  { name: 'zh-CN-XiaoxiaoDialectsNeural', gender: 'Female' },
  { name: 'zh-CN-XiaoxiaoMultilingualNeural4', gender: 'Female' },
  { name: 'zh-CN-XiaoyanNeural', gender: 'Female' },
  { name: 'zh-CN-XiaoyouNeural', gender: 'Female, Child' },
  { name: 'zh-CN-XiaoyouMultilingualNeural4', gender: 'Female' },
  { name: 'zh-CN-XiaoyuMultilingualNeural4', gender: 'Female' },
  { name: 'zh-CN-XiaozhenNeural', gender: 'Female' },
  { name: 'zh-CN-YunfanMultilingualNeural4', gender: 'Male' },
  { name: 'zh-CN-YunfengNeural', gender: 'Male' },
  { name: 'zh-CN-YunhaoNeural', gender: 'Male' },
  { name: 'zh-CN-YunjieNeural', gender: 'Male' },
  { name: 'zh-CN-YunxiaNeural', gender: 'Male' },
  { name: 'zh-CN-YunxiaoMultilingualNeural4', gender: 'Male' },
  { name: 'zh-CN-YunyeNeural', gender: 'Male' },
  { name: 'zh-CN-YunyiMultilingualNeural4', gender: 'Male' },
  { name: 'zh-CN-YunzeNeural', gender: 'Male' },
];

async function generateVoiceSamples() {
  const outputDir = join(process.cwd(), 'voice-samples');

  // 创建输出目录
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  console.log(`准备生成 ${ZH_CN_VOICES.length} 个 zh-CN 音色的测试音频...\n`);

  // 生成音色列表文件
  writeFileSync(
    join(outputDir, 'voice-list.json'),
    JSON.stringify(ZH_CN_VOICES, null, 2)
  );

  // 为每个音色生成测试音频
  let completed = 0;
  let skipped = 0;
  let failed = 0;

  for (const voice of ZH_CN_VOICES) {
    const fileName = `${voice.name.replace(/[^a-zA-Z0-9-]/g, '_')}.mp3`;
    const filePath = join(outputDir, fileName);

    // 幂等性：跳过已存在的文件
    if (existsSync(filePath)) {
      skipped++;
      console.log(`[${completed + skipped + failed}/${ZH_CN_VOICES.length}] ⊙ ${voice.name} (${voice.gender}) - 已存在，跳过`);
      continue;
    }

    try {
      await pRetry(async () => {
        const tts = new EdgeTTS({
          voice: voice.name,
          lang: 'zh-CN',
          timeout: TIMEOUT_MS,
        });

        await tts.ttsPromise(TEST_TEXT, filePath);
      }, RETRY_OPTIONS);

      completed++;
      console.log(`[${completed + skipped + failed}/${ZH_CN_VOICES.length}] ✓ ${voice.name} (${voice.gender})`);
    } catch (error) {
      failed++;
      console.error(`[${completed + skipped + failed}/${ZH_CN_VOICES.length}] ✗ ${voice.name} - 失败:`, error instanceof Error ? error.message : error);
    }
  }

  console.log(`\n完成！成功生成 ${completed} 个，跳过 ${skipped} 个，失败 ${failed} 个`);
  console.log(`输出目录: ${outputDir}`);
  console.log(`音色列表: ${join(outputDir, 'voice-list.json')}`);
}

generateVoiceSamples().catch(console.error);
