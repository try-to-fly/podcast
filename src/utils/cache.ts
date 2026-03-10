// 缓存工具

import QuickLRU from 'quick-lru';

export class Cache {
  private lru: QuickLRU<string, any>;

  constructor(maxSize: number = 1000, maxAge: number = 3600000) { // 默认 1000 条，1 小时过期
    this.lru = new QuickLRU({
      maxSize,
      maxAge
    });
  }

  /**
   * 获取缓存
   */
  get<T>(key: string): T | undefined {
    return this.lru.get(key);
  }

  /**
   * 设置缓存
   */
  set<T>(key: string, data: T): void {
    this.lru.set(key, data);
  }

  /**
   * 检查缓存是否存在
   */
  has(key: string): boolean {
    return this.lru.has(key);
  }

  /**
   * 清除所有缓存
   */
  clear(): void {
    this.lru.clear();
  }

  /**
   * 获取缓存大小
   */
  get size(): number {
    return this.lru.size;
  }
}

export const cache = new Cache();
