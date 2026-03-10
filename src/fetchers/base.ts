// 数据采集器抽象基类

export abstract class BaseFetcher<T> {
  abstract fetch(...args: any[]): Promise<T>;

  protected async saveToFile(data: T, filePath: string): Promise<void> {
    const { writeJSON } = await import('../utils/file-io.js');
    await writeJSON(filePath, data);
  }
}
