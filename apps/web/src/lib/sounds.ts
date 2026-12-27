import { usePrefs } from "./prefs.ts";

/** Every sound is made here with oscillators and noise, so there are no audio files. */
let ctx: AudioContext | undefined;
const context = () => {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
};

function notes(list: [frequency: number, at: number][], length = 0.22, volume = 0.12) {
  const c = context();
  for (const [frequency, at] of list) {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "triangle";
    osc.frequency.value = frequency;
    const start = c.currentTime + at;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(volume, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
    osc.connect(gain).connect(c.destination);
    osc.start(start);
    osc.stop(start + length);
  }
}

function applause() {
  const c = context();
  const seconds = 2.2;
  const buffer = c.createBuffer(1, c.sampleRate * seconds, c.sampleRate);
  const data = buffer.getChannelData(0);
  // Around 150 claps: short bursts of noise that thin out toward the end.
  for (let k = 0; k < 150; k++) {
    const start = Math.floor(Math.random() ** 1.5 * (data.length - 1200));
    const strength = 0.25 + Math.random() * 0.4;
    for (let i = 0; i < 1000; i++)
      data[start + i] = (data[start + i] as number) + (Math.random() * 2 - 1) * strength * Math.exp(-i / 160);
  }
  const source = c.createBufferSource();
  const filter = c.createBiquadFilter();
  const gain = c.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.value = 1500;
  filter.Q.value = 0.6;
  gain.gain.value = 0.35;
  source.connect(filter).connect(gain).connect(c.destination);
  source.start();
}

const SOUNDS = {
  wave: () =>
    notes([
      [660, 0],
      [880, 0.1],
    ]),
  request: () =>
    notes([
      [523, 0],
      [659, 0.12],
      [784, 0.24],
      [659, 0.5],
      [784, 0.62],
    ]),
  knock: () =>
    notes(
      [
        [180, 0],
        [180, 0.16],
        [180, 0.32],
      ],
      0.09,
      0.35,
    ),
  nearby: () => notes([[587, 0]], 0.3, 0.06),
  chat: () => notes([[740, 0]], 0.12, 0.05),
  hand: () => notes([[494, 0]], 0.18, 0.08),
  applause,
};

export function play(sound: keyof typeof SOUNDS) {
  if (!usePrefs.getState().sounds) return;
  try {
    SOUNDS[sound]();
  } catch {
    // A browser without audio still has to show what happened.
  }
}
