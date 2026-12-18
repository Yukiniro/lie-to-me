class Sampler extends AudioWorkletProcessor {
  buffer = new Float32Array(1024);
  n = 0;
  process(inputs) {
    const channel = inputs[0][0];
    if (!channel) return true;
    this.buffer.set(channel, this.n);
    this.n += channel.length;
    if (this.n === 1024) {
      this.port.postMessage(this.buffer);
      this.n = 0;
    }
    return true;
  }
}
registerProcessor("sampler", Sampler);
