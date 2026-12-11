// “Brackish Current”: original drop-D garage metal, 16 bars at 156 BPM.
// Render the short one-shots once on unlock. At runtime the whole band costs
// two phase-locked buffer voices, regardless of FPS, horde size, or song age.
export const METAL_RATE = 22050;
const STEP = 60 / 156 / 4;
const BARS = 16;
const TAU = Math.PI * 2;
const ROOTS = [38, 38, 41, 39, 38, 43, 41, 37, 46, 43, 38, 39, 38, 38, 41, 37];
// 0 = mute, 1 = ringing power chord, . = rest; accents push against the backbeat.
const GROOVES = ['100.0.00.1000.0.', '0.001..00.001.0.', '1...0.001..0.00.', '000.1...0.0.1...'];
const BRIDGE = ['1.....0.1...0.0.', '1...1.....0.00..'];
type Voice = 'chug' | 'chord' | 'bass' | 'kick' | 'snare' | 'hat' | 'crash' | 'lead';
type Hit = (step: number, voice: Voice, pitch: number, gain: number, battle?: boolean) => void;

function arrange(hit: Hit) {
  for (let bar = 0; bar < BARS; bar++) {
    const bridge = bar >= 8 && bar < 12;
    const groove = bridge ? BRIDGE[bar % 2] : GROOVES[bar % 4];
    const root = ROOTS[bar];
    for (let i = 0; i < 16; i++) {
      const at = bar * 16 + i;
      if (groove[i] !== '.') {
        const ring = groove[i] === '1';
        const pitch = ring ? root : 38;
        hit(at, ring ? 'chord' : 'chug', pitch, ring ? 0.26 : i % 2 ? 0.17 : 0.22);
        hit(at, 'bass', pitch - 12, ring ? 0.2 : 0.15);
      }
      if (i === 0 || i === 8 || (!bridge && (i === 6 || (bar % 2 && i === 11))))
        hit(at, 'kick', 0, 0.39);
      else if (i === 1 || i === 7 || i === 9 || (bar % 2 && i >= 13)) hit(at, 'kick', 0, 0.28, true);
      if (bridge ? i === 8 : i === 4 || i === 12) hit(at, 'snare', 0, 0.3);
      else if (bar % 4 === 3 && i >= 13) hit(at, 'snare', 0, 0.1 + (i - 13) * 0.055);
      if (!(i % 2)) hit(at, 'hat', 0, i % 4 ? 0.055 : 0.09);
      if (i === 0 && (bar % 4 === 0 || bar === 15)) hit(at, 'crash', 0, 0.16);
      if ([0, 6, 10].includes(i)) {
        const note = root + 12 + (i === 6 ? 7 : i === 10 ? (bar % 2 ? 3 : 10) : 0);
        hit(at, 'lead', note, bridge ? 0.105 : 0.08, !bridge);
      }
    }
  }
}

const LENGTH: Record<Voice, number> = {
  chug: 0.079,
  chord: 0.31,
  bass: 0.14,
  kick: 0.17,
  snare: 0.17,
  hat: 0.064,
  crash: 0.55,
  lead: 0.22,
};
function oneShot(voice: Voice, pitch: number) {
  const pcm = new Float32Array(Math.round(LENGTH[voice] * METAL_RATE));
  const w = TAU * 440 * 2 ** ((pitch - 69) / 12);
  let seed = 113,
    last = 0,
    cab = 0,
    low = 0;
  for (let n = 0; n < pcm.length; n++) {
    const t = n / METAL_RATE,
      p = w * t;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1,
      high = (noise - last) * 0.5;
    last = noise;
    let x = 0;
    switch (voice) {
      case 'chord':
      case 'chug': {
        // Root + fifth through a saturating preamp and a dark speaker filter.
        const muted = voice === 'chug';
        const strings =
          Math.sin(p) + 0.72 * Math.sin(1.498 * p) + 0.42 * Math.sin(2.008 * p) + 0.27 * Math.sin(3 * p);
        const drive = strings + 0.24 * high * Math.exp(-t * 180);
        cab += (Math.tanh(3.2 * drive) - cab) * (muted ? 0.25 : 0.42);
        low += (cab - low) * 0.014;
        x = (cab - 0.6 * low) * Math.exp(-t * (muted ? 33 : 6));
        break;
      }
      case 'bass':
        x = (0.85 * Math.sin(p) + 0.28 * Math.sin(2 * p)) * Math.exp(-t * 11);
        break;
      case 'kick':
        x =
          Math.sin(TAU * (47 * t + 2.4 * (1 - Math.exp(-t * 65)))) * Math.exp(-t * 23) +
          high * 0.27 * Math.exp(-t * 260);
        break;
      case 'snare':
        x =
          (0.42 * Math.sin(TAU * 183 * t) + 0.22 * Math.sin(TAU * 339 * t)) * Math.exp(-t * 39) +
          noise * 0.8 * Math.exp(-t * 26);
        break;
      case 'hat':
      case 'crash':
        x =
          (high + 0.16 * Math.sin(25313 * t) * Math.sin(33131 * t)) *
          Math.exp(-t * (voice === 'hat' ? 64 : 7));
        break;
      case 'lead': {
        const bend = p + 0.17 * Math.sin(TAU * 5.5 * t);
        x = (Math.sin(bend) + 0.28 * Math.sin(3 * bend)) * Math.exp(-t * 7);
        break;
      }
    }
    pcm[n] = x * Math.min(1, n / 30, (pcm.length - 1 - n) / 90);
  }
  return pcm;
}

export function renderMetalScore() {
  const length = Math.round(BARS * 16 * STEP * METAL_RATE);
  const main = new Float32Array(length),
    battle = new Float32Array(length);
  const cache = new Map<string, Float32Array>();
  arrange((step, voice, pitch, gain, heavy) => {
    const key = `${voice}:${pitch}`;
    let sample = cache.get(key);
    if (!sample) {
      sample = oneShot(voice, pitch);
      cache.set(key, sample);
    }
    const dest = heavy ? battle : main,
      start = Math.round(step * STEP * METAL_RATE);
    for (let n = 0; n < sample.length; n++) dest[(start + n) % length] += sample[n] * gain * 0.78;
  });
  return { main, battle };
}

export function dispatchLoops(ac: AudioContext) {
  const { main, battle } = renderMetalScore();
  return [main, battle].map((pcm) => {
    const buffer = ac.createBuffer(1, pcm.length, METAL_RATE);
    buffer.getChannelData(0).set(pcm);
    return buffer;
  });
}
