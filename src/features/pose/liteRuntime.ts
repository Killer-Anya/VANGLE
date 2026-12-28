import { getGlobalLiteRtPromise, loadLiteRt, Tensor } from '@litertjs/core';

export type LiteRunner = {
  run(input: Float32Array): Promise<Float32Array[]>;
  close(): void;
};

/** Share the Wasm runtime. Every caller owns a separate model and tensor queue. */
export async function createRunner(path: string): Promise<LiteRunner> {
  const url = new URL(path, location.origin);
  if (
    url.origin !== location.origin ||
    !url.pathname.startsWith('/models/') ||
    !url.pathname.endsWith('.tflite')
  )
    throw new Error('只能加载本站的姿态模型。');

  const [runtime, response] = await Promise.all([
    getGlobalLiteRtPromise() ?? loadLiteRt('/models/litert/'),
    fetch(url, { mode: 'same-origin', redirect: 'error' }),
  ]);
  if (!response.ok) throw new Error(`无法读取本地模型（${response.status}）。`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 8 || String.fromCharCode(...bytes.subarray(4, 8)) !== 'TFL3')
    throw new Error('姿态模型格式不正确。');

  const model = await runtime.loadAndCompile(bytes, { accelerator: 'wasm' });
  const inputs = model.getInputDetails();
  const shape = inputs[0]?.shape;
  if (
    inputs.length !== 1 ||
    shape?.length !== 4 ||
    shape[0] !== 1 ||
    shape[1] !== shape[2] ||
    ![224, 256].includes(shape[1]) ||
    shape[3] !== 3 ||
    inputs[0].dtype !== 'float32'
  ) {
    model.delete();
    throw new Error('姿态模型输入尺寸或类型不匹配。');
  }

  let closed = false;
  let pending = 0;
  let queue: Promise<void> = Promise.resolve();
  return {
    async run(input) {
      if (closed) throw new Error('姿态模型已关闭。');
      const side = Math.sqrt(input.length / 3);
      if (!(input instanceof Float32Array) || side !== shape[1])
        throw new Error(`需要 ${shape[1]} × ${shape[1]} 的 RGB 图像。`);

      // Snapshot before yielding so the caller can reuse its pixel buffer.
      const tensor = new Tensor(input, [1, side, side, 3]);
      pending++;
      const task = queue.then(async () => {
        const outputs = await model.run(tensor);
        try {
          return outputs.map((output) => {
            // LiteRT.js 2.6 copies out of the Wasm heap in toTypedArray().
            const data = output.toTypedArray();
            if (!(data instanceof Float32Array)) throw new Error('姿态模型输出类型不匹配。');
            return data;
          });
        } finally {
          for (const output of outputs) output.delete();
        }
      });
      queue = task.then(
        () => undefined,
        () => undefined,
      );
      try {
        return await task;
      } finally {
        tensor.delete();
        pending--;
        if (closed && !pending) model.delete();
      }
    },
    close() {
      if (closed) return;
      closed = true;
      if (!pending) model.delete();
    },
  };
}
