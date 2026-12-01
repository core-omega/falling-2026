export function prepareMusicLoop(buffer, { start, end = buffer.duration, overlap, equalPower = false }) {
  const rate = buffer.sampleRate;
  const startFrame = Math.round(rate * start);
  const endFrame = Math.round(rate * end);
  const blendFrames = Math.round(rate * overlap);
  const headStart = startFrame - blendFrames;
  const tailStart = endFrame - blendFrames;
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) => buffer.getChannelData(channel));
  for (let frame = 0; frame < blendFrames; frame += 1) {
    const progress = frame / (blendFrames - 1);
    const mix = progress * progress * (3 - 2 * progress);
    const outgoing = equalPower ? Math.cos(mix * Math.PI / 2) : 1 - mix;
    const incoming = equalPower ? Math.sin(mix * Math.PI / 2) : mix;
    const tailFrame = tailStart + frame;
    for (const samples of channels) {
      samples[tailFrame] = samples[tailFrame] * outgoing + samples[headStart + frame] * incoming;
    }
  }
  return { start: startFrame / rate, end: endFrame / rate };
}

export function createLoopSource(context, buffer, loop) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = loop.start;
  source.loopEnd = loop.end;
  return source;
}
