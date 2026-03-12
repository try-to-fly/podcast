#!/usr/bin/env node

// CLI 主入口

import { Command } from 'commander';
import { appConfig } from './config.js';
import { createFetchCommand } from './commands/fetch.js';
import { createProcessCommand } from './commands/process.js';
import { createSynthesizeCommand } from './commands/synthesize.js';
import { createGenerateCommand } from './commands/generate.js';
import { logger } from '../utils/logger.js';
import chalk from 'chalk';

const program = new Command();

program
  .name('podcast')
  .description('自动化播客生成系统')
  .version('0.1.0');

// ========== config 命令 ==========
const configCmd = program
  .command('config')
  .description('配置管理');

configCmd
  .command('init')
  .description('初始化配置')
  .action(() => {
    logger.info('配置已初始化');
    logger.info('请设置 LLM API 密钥:');
    logger.info('  podcast config set llm.apiKey <your-openai-key>');
    logger.info('如需代理可选设置:');
    logger.info('  podcast config set tts.proxy http://127.0.0.1:7890');
    logger.info('如需给最终音频增加欢迎语/结束语:');
    logger.info('  podcast config set audio.transition.introText 欢迎收听本期节目');
    logger.info('  podcast config set audio.transition.outroText 感谢收听，我们下期再见');
  });

configCmd
  .command('set <key> <value>')
  .description('设置配置项')
  .action((key: string, value: string) => {
    appConfig.set(key, value);
    logger.success(`配置已更新: ${key} = ${value}`);
  });

configCmd
  .command('get [key]')
  .description('获取配置项')
  .action((key?: string) => {
    if (key) {
      const value = appConfig.get(key);
      console.log(`${key} = ${value}`);
    } else {
      const all = appConfig.getAll();
      console.log(JSON.stringify(all, null, 2));
    }
  });

configCmd
  .command('validate')
  .description('验证配置')
  .action(() => {
    const validation = appConfig.validate();
    if (validation.valid) {
      logger.success('配置完整');
    } else {
      logger.error(`配置不完整，缺少: ${validation.missing.join(', ')}`);
      process.exit(1);
    }
  });

// ========== 注册命令 ==========
program.addCommand(createFetchCommand());
program.addCommand(createProcessCommand());
program.addCommand(createSynthesizeCommand());
program.addCommand(createGenerateCommand());

// ========== 解析命令 ==========
await program.parseAsync(process.argv);
