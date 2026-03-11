import { EdgeTTS } from 'node-edge-tts';
import { writeFileSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';

// 测试文本：中英文混合
const TEST_TEXT = `
Hello, this is a voice test. 你好，这是一个音色测试。
I can speak both English and Chinese fluently. 我可以流利地说英语和中文。
This sample helps you choose the best voice for your podcast. 这个样本可以帮助你为播客选择最合适的音色。
`;

async function generateVoiceSamples() {
  const outputDir = join(process.cwd(), 'voice-samples');

  // 创建输出目录
  if (!existsSync(outputDir)) {
    mkdirSync(outputDir, { recursive: true });
  }

  console.log('正在获取所有可用音色...');

  // 获取所有音色
  const voices = await EdgeTTS.getVoices();

  console.log(`找到 ${voices.length} 个音色`);
  console.log('开始生成测试音频...\n');

  // 生成音色列表文件
  const voiceList = voices.map(v => ({
    name: v.ShortName,
    locale: v.Locale,
    gender: v.Gender,
    friendlyName: v.FriendlyName
  }));

  writeFileSync(
    join(outputDir, 'voice-list.json'),
    JSON.stringify(voiceList, null, 2)
  );

  // 为每个音色生成测试音频
  let completed = 0;
  for (const voice of voices) {
    try {
      const tts = new EdgeTTS();
      await tts.setVoice(voice.ShortName);

      const fileName = `${voice.ShortName.replace(/[^a-zA-Z0-9-]/g, '_')}.mp3`;
      const filePath = join(outputDir, fileName);

      await tts.ttsToFile(filePath, TEST_TEXT);

      completed++;
      console.log(`[${completed}/${voices.length}] ✓ ${voice.ShortName} (${voice.Locale}) - ${voice.FriendlyName}`);
    } catch (error) {
      console.error(`✗ 生成失败: ${voice.ShortName}`, error);
    }
  }

  console.log(`\n完成！共生成 ${completed} 个音频文件`);
  console.log(`输出目录: ${outputDir}`);
  console.log(`音色列表: ${join(outputDir, 'voice-list.json')}`);
}

generateVoiceSamples().catch(console.error);
