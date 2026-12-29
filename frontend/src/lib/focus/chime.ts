// Two soft tones when the time is over. They are made here, so there is no file to load.

let context: AudioContext | undefined;

/** Browsers only allow sound after a press, so this belongs to the one that starts the timer. */
export function allowChime() {
  context ??= new AudioContext();
  void context.resume();
}

export function chime() {
  if (context?.state !== "running") return;
  const start = context.currentTime;
  for (const [i, pitch] of [660, 880].entries()) {
    const tone = context.createOscillator();
    const volume = context.createGain();
    const at = start + i * 0.28;
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.25, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.9);
    tone.connect(volume).connect(context.destination);
    tone.start(at);
    tone.stop(at + 1);
  }
}
