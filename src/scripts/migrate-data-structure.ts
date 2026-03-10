#!/usr/bin/env node
// 数据目录结构迁移脚本
// 将旧的按类型组织的目录结构迁移到按期号组织的新结构

import { promises as fs } from 'fs';
import { join, basename } from 'path';

interface MigrationTask {
  prefix: string;
  files: Array<{
    oldPath: string;
    newPath: string;
    exists: boolean;
  }>;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await fs.access(path);
    return true;
  } catch {
    return false;
  }
}

async function scanExistingData(baseDir: string): Promise<string[]> {
  const rawDir = join(baseDir, 'data', 'raw');
  try {
    const files = await fs.readdir(rawDir);
    const prefixes = files
      .filter(f => f.endsWith('.json'))
      .map(f => basename(f, '.json'));
    return prefixes;
  } catch (error) {
    console.error('无法读取 data/raw 目录:', error);
    return [];
  }
}

async function buildMigrationTasks(
  baseDir: string,
  prefixes: string[]
): Promise<MigrationTask[]> {
  const tasks: MigrationTask[] = [];

  for (const prefix of prefixes) {
    const oldPaths = {
      raw: join(baseDir, 'data', 'raw', `${prefix}.json`),
      preprocessed: join(baseDir, 'data', 'preprocessed', `${prefix}.json`),
      summary: join(baseDir, 'data', 'processed', `${prefix}-summary.json`),
      grouped: join(baseDir, 'data', 'processed', `${prefix}-grouped.json`),
      structure: join(baseDir, 'data', 'processed', `${prefix}-structure.json`),
      script: join(baseDir, 'data', 'scripts', `${prefix}-script.json`),
      audio: join(baseDir, 'data', 'audio', `${prefix}.mp3`),
    };

    const releaseDir = join(baseDir, 'data', prefix);
    const newPaths = {
      raw: join(releaseDir, 'raw.json'),
      preprocessed: join(releaseDir, 'preprocessed.json'),
      summary: join(releaseDir, 'summary.json'),
      grouped: join(releaseDir, 'grouped.json'),
      structure: join(releaseDir, 'structure.json'),
      script: join(releaseDir, 'script.json'),
      audio: join(releaseDir, 'audio.mp3'),
    };

    const files = [];
    for (const [key, oldPath] of Object.entries(oldPaths)) {
      const newPath = newPaths[key as keyof typeof newPaths];
      const exists = await fileExists(oldPath);
      files.push({ oldPath, newPath, exists });
    }

    tasks.push({ prefix, files });
  }

  return tasks;
}

async function executeMigration(tasks: MigrationTask[]): Promise<void> {
  console.log(`\n开始迁移 ${tasks.length} 个版本的数据...\n`);

  for (const task of tasks) {
    console.log(`[${task.prefix}]`);

    // 创建期号目录
    const releaseDir = task.files[0].newPath.split('/').slice(0, -1).join('/');
    await fs.mkdir(releaseDir, { recursive: true });
    console.log(`  ✓ 创建目录: ${releaseDir}`);

    // 移动文件
    let movedCount = 0;
    for (const file of task.files) {
      if (file.exists) {
        try {
          await fs.rename(file.oldPath, file.newPath);
          const fileName = basename(file.newPath);
          console.log(`  ✓ 移动: ${fileName}`);
          movedCount++;
        } catch (error) {
          console.error(`  ✗ 移动失败: ${file.oldPath} -> ${file.newPath}`, error);
        }
      }
    }

    console.log(`  完成: ${movedCount}/${task.files.length} 个文件\n`);
  }
}

async function cleanupOldDirectories(baseDir: string): Promise<void> {
  console.log('清理旧目录...\n');

  const oldDirs = [
    join(baseDir, 'data', 'raw'),
    join(baseDir, 'data', 'preprocessed'),
    join(baseDir, 'data', 'processed'),
    join(baseDir, 'data', 'scripts'),
    join(baseDir, 'data', 'audio'),
  ];

  for (const dir of oldDirs) {
    try {
      const files = await fs.readdir(dir);
      if (files.length === 0) {
        await fs.rmdir(dir);
        console.log(`  ✓ 删除空目录: ${dir}`);
      } else {
        console.log(`  ⚠ 跳过非空目录: ${dir} (包含 ${files.length} 个文件)`);
      }
    } catch (error) {
      // 目录不存在或无法访问，跳过
    }
  }
}

async function main() {
  const baseDir = process.cwd();

  console.log('=== 数据目录结构迁移工具 ===\n');
  console.log('旧结构: data/{type}/{prefix}.json');
  console.log('新结构: data/{prefix}/{file}.json\n');

  // 扫描现有数据
  console.log('扫描现有数据...');
  const prefixes = await scanExistingData(baseDir);

  if (prefixes.length === 0) {
    console.log('未找到需要迁移的数据');
    return;
  }

  console.log(`找到 ${prefixes.length} 个版本: ${prefixes.join(', ')}\n`);

  // 构建迁移任务
  const tasks = await buildMigrationTasks(baseDir, prefixes);

  // 显示迁移计划
  console.log('迁移计划:');
  for (const task of tasks) {
    const existingFiles = task.files.filter(f => f.exists).length;
    console.log(`  - ${task.prefix}: ${existingFiles} 个文件`);
  }

  // 执行迁移
  await executeMigration(tasks);

  // 清理旧目录
  await cleanupOldDirectories(baseDir);

  console.log('\n✓ 迁移完成！');
}

main().catch(error => {
  console.error('迁移失败:', error);
  process.exit(1);
});

