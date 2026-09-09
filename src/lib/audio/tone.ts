/** Partial keyboard tracking: preserve the preset's reference register while
 * letting the cutoff move more slowly than pitch across the keyboard. */
export function trackedCutoffHz(baseHz: number, midi: number, referenceMidi: number, amount: number, sampleRate: number): number {
  const pitch = Math.max(0, Math.min(127, midi));
  const tracking = Math.max(0, Math.min(1, amount));
  return Math.max(20, Math.min(18_000, sampleRate * 0.45, baseHz * 2 ** ((pitch - referenceMidi) / 12 * tracking)));
}
