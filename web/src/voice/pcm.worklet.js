// 在声音线程里跑：每段采样（-1 到 1 的小数）转成 16 位整数交给页面。单独一个文件：网页的安全头不许内联脚本
registerProcessor('pcm', class extends AudioWorkletProcessor {
  process([[samples]]) {
    if (samples) {
      const out = new Int16Array(samples.length);
      for (let i = 0; i < samples.length; i++) out[i] = Math.max(-1, Math.min(1, samples[i])) * 0x7fff;
      this.port.postMessage(out.buffer, [out.buffer]);
    }
    return true;
  }
});
