// 内容处理器抽象基类

export abstract class BaseProcessor<TInput, TOutput> {
  abstract process(input: TInput): Promise<TOutput>;

  protected async saveToFile(data: TOutput, filePath: string): Promise<void> {
    const { writeJSON } = await import('../utils/file-io.js');
    await writeJSON(filePath, data);
  }
}
