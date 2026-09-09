export const REVERB_DURATION_SECONDS = 1.6;
const PREDELAY_SECONDS = 0.018;

/** Deterministic stereo room: sparse early reflections followed by a diffuse,
 * progressively darker tail. Built once per rack, never in the audio callback. */
export function createRoomImpulse(sampleRate: number): Float32Array[] {
  const length = Math.ceil(sampleRate * REVERB_DURATION_SECONDS);
  return Array.from({ length: 2 }, (_, channelIndex) => {
    const channel = new Float32Array(length);
    let state = (0x7f4a7c15 ^ Math.imul(channelIndex + 1, 0x9e3779b9)) >>> 0;
    let lowpass = 0;
    let previousInput = 0;
    let highpass = 0;
    const dcCoefficient = Math.exp(-2 * Math.PI * 140 / sampleRate);
    for (let index = Math.ceil(PREDELAY_SECONDS * sampleRate); index < length; index += 1) {
      state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
      const noise = state / 0xffff_ffff * 2 - 1;
      const time = index / sampleRate - PREDELAY_SECONDS;
      const cutoff = 1_200 + 5_300 * Math.exp(-time * 2.8);
      const coefficient = 1 - Math.exp(-2 * Math.PI * Math.min(cutoff, sampleRate * 0.4) / sampleRate);
      lowpass += coefficient * (noise - lowpass);
      highpass = lowpass - previousInput + dcCoefficient * highpass;
      previousInput = lowpass;
      const fade = Math.min(1, (length - 1 - index) / (sampleRate * 0.15));
      channel[index] = highpass * Math.exp(-time * 4.8) * (1 - Math.exp(-time * 65)) * fade * 0.18;
    }
    // Short reflection pulses instead of one-sample bright clicks. Different
    // arrival times decorrelate stereo without polarity inversion of the tail.
    const arrivals = channelIndex === 0 ? [0.023, 0.037, 0.053, 0.079] : [0.029, 0.043, 0.061, 0.089];
    arrivals.forEach((arrival, reflection) => {
      const start = Math.round(arrival * sampleRate);
      const width = Math.max(4, Math.round(sampleRate * 0.001));
      for (let offset = 0; offset < width; offset += 1) {
        // Bipolar pulse has negligible DC and a smooth window.
        const phase = offset / (width - 1);
        channel[start + offset]! += Math.sin(phase * 2 * Math.PI) * Math.sin(phase * Math.PI) ** 2 * 0.32 * 0.7 ** reflection;
      }
    });
    return channel;
  });
}
