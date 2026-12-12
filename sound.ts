export function playReminderTone(tone: 'chime' | 'bell' | 'soft' = 'chime'): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const scheduleNote = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = tone === 'bell' ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);

      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.05);
    };

    if (tone === 'chime') {
      scheduleNote(587.33, 0, 0.35, 0.12); // D5
      scheduleNote(880.0, 0.14, 0.45, 0.1); // A5
    } else if (tone === 'bell') {
      scheduleNote(659.25, 0, 0.5, 0.14); // E5
      scheduleNote(987.77, 0.12, 0.55, 0.09); // B5
    } else {
      scheduleNote(440.0, 0, 0.45, 0.08); // A4
    }

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 1000);
  } catch {
    // Audio playback blocked before user gesture
  }
}
