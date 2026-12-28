import { describe, expect, it, vi } from 'vitest';
import { extractClip } from '../../src/features/video/extractClip';

const source = new File(['metadata-only'], 'match.mp4', { type: 'video/mp4' });

describe('本机片段提取', () => {
  it.each([[-1, 5], [0, 0], [23, 22], [NaN, 14], [25, Infinity]])('拒绝无效区间 %s 到 %s', async (start, end) => {
    const onProgress = vi.fn();
    await expect(extractClip(source, start, end, { signal: new AbortController().signal, onProgress }))
      .rejects.toThrow('片段起止时间无效');
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('取消操作不会初始化编码器', async () => {
    const controller = new AbortController();
    controller.abort();
    const onProgress = vi.fn();
    await expect(extractClip(source, 1250, 1255, { signal: controller.signal, onProgress }))
      .rejects.toMatchObject({ name: 'AbortError' });
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('无编码环境时返回可操作的错误，不默认保存整场', async () => {
    vi.stubGlobal('MediaRecorder', undefined);
    const onProgress = vi.fn();
    try {
      await expect(extractClip(source, 1250, 1255, { signal: new AbortController().signal, onProgress }))
        .rejects.toThrow('当前浏览器不支持单独保存选段');
      expect(onProgress).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
