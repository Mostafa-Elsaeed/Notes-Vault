// The server reads WebM with Opus, which most browsers record. Everything else is turned into plain 16 kHz sound here,
// where the browser knows how to open it.

const RATE = 16000;

const starts = (b: Uint8Array, at: number, text: string) => [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

export function serverCanRead(bytes: Uint8Array) {
  if (!(bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3)) return false;
  for (let i = 4; i < Math.min(bytes.length, 4096); i++) if (bytes[i] === 0x41 && starts(bytes, i, "A_OPUS")) return true;
  return false;
}

export function toWav(channels: Float32Array[], rate = RATE): Blob {
  const length = channels[0]?.length ?? 0;
  const header = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => [...s].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  header.setUint32(4, 36 + length * 2, true);
  text(8, "WAVEfmt ");
  header.setUint32(16, 16, true);
  header.setUint16(20, 1, true);
  header.setUint16(22, 1, true);
  header.setUint32(24, rate, true);
  header.setUint32(28, rate * 2, true);
  header.setUint16(32, 2, true);
  header.setUint16(34, 16, true);
  text(36, "data");
  header.setUint32(40, length * 2, true);
  const samples = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    let sum = 0;
    for (const channel of channels) sum += channel[i];
    samples[i] = Math.max(-1, Math.min(1, sum / channels.length)) * 32767;
  }
  return new Blob([header.buffer, samples.buffer], { type: "audio/wav" });
}

export async function convertToWav(bytes: Uint8Array): Promise<Blob> {
  const context = new OfflineAudioContext(1, 1, RATE);
  let sound: AudioBuffer;
  try {
    sound = await context.decodeAudioData(bytes.slice().buffer);
  } catch {
    throw new Error("This browser cannot open the sound in this file.");
  }
  return toWav(Array.from({ length: sound.numberOfChannels }, (_, i) => sound.getChannelData(i)));
}
