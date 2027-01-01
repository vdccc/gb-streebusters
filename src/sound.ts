import { dispatchLoops } from './music';
import { noTracks, OpusMusic, type MusicCue, type MusicFader, type MusicTracks } from './opus-music';
import {
  CROSSFADE_SECONDS,
  EQUAL_POWER_STEPS,
  MENU_RAMP_SECONDS,
  MIX_NORMAL,
  MusicMixState,
  MUSIC_TRACK_TRIM,
  clampUnit,
  equalPowerFade,
  reverbImpulse,
} from './music-mix';
import type { GameEvent } from './model';
import type { Game } from './game';
import type { IntentLock } from './expansion/intents';

function rampParam(param: AudioParam, value: number, now: number, seconds: number) {
  const current = param.value;
  param.cancelScheduledValues(now);
  param.setValueAtTime(current, now);
  if (seconds <= 0) param.setValueAtTime(value, now);
  else param.linearRampToValueAtTime(value, now + seconds);
}

type Note = readonly [number, number, number, number, OscillatorType];

const NOTES = {
  spray: [165, 690, 0.13, 0.145, 'triangle'],
  splash: [640, 116, 0.095, 0.09, 'triangle'],
  intercept: [1890, 960, 0.15, 0.105, 'square'],
  gate: [134, 223, 0.42, 0.11, 'sawtooth'],
  current: [280, 64, 0.5, 0.18, 'triangle'],
  freight: [1318, 1318, 0.37, 0.13, 'sine'],
  travel: [87, 136, 0.28, 0.12, 'square'],
  brake: [765, 124, 0.26, 0.09, 'sawtooth'],
  intake: [63, 195, 0.65, 0.19, 'triangle'],
  track: [294, 440, 0.29, 0.115, 'triangle'],
  lock: [932, 466, 0.2, 0.14, 'square'],
  prime: [988, 1976, 0.31, 0.19, 'sine'],
  returned: [523, 1568, 0.5, 0.21, 'triangle'],
  missed: [207, 52, 0.51, 0.15, 'sawtooth'],
  open: [659, 784, 0.37, 0.17, 'sine'],
  broken: [890, 38, 0.42, 0.21, 'sawtooth'],
  relief: [196, 622, 0.43, 0.125, 'square'],
  blast: [330, 49, 0.27, 0.26, 'triangle'],
  victory: [392, 784, 0.9, 0.23, 'triangle'],
  fifth: [587, 1174, 0.9, 0.18, 'sine'],
  railshot: [185, 33, 0.6, 0.62, 'sine'],
  railCrack: [2350, 100, 0.14, 0.28, 'sawtooth'],
  eject: [95, 1320, 1.15, 0.22, 'sawtooth'],
  crackle: [2150, 130, 0.085, 0.09, 'sawtooth'],
  spool: [67, 384, 0.75, 0.155, 'sawtooth'],
  crash: [260, 29, 0.31, 0.17, 'square'],
  dash: [192, 820, 0.125, 0.14, 'sawtooth'],
  dodge: [1120, 2210, 0.16, 0.14, 'triangle'],
  wake: [340, 765, 0.2, 0.083, 'triangle'],
  perfect: [890, 1770, 0.22, 0.18, 'triangle'],
  compress: [312, 62, 0.12, 0.13, 'sawtooth'],
  relay: [587, 1174, 0.18, 0.12, 'sine'],
  hoist: [243, 79, 0.38, 0.15, 'sawtooth'],
  spring: [84, 635, 0.46, 0.14, 'triangle'],
  latch: [980, 211, 0.12, 0.085, 'square'],
  airdrop: [142, 31, 0.48, 0.38, 'triangle'],
  'landing-ramp': [112, 42, 0.21, 0.24, 'triangle'],
  volley: [311, 99, 0.28, 0.16, 'sawtooth'],
  clack: [1340, 187, 0.095, 0.095, 'square'],
  skid: [1660, 735, 0.14, 0.115, 'sawtooth'],
  glide: [92, 178, 0.19, 0.19, 'triangle'],
  graze: [840, 1430, 0.095, 0.07, 'sine'],
  ram: [156, 58, 0.16, 0.25, 'square'],
  burst: [170, 55, 0.28, 0.31, 'triangle'],
  counterjet: [320, 1060, 0.19, 0.17, 'triangle'],
  echo: [760, 205, 0.24, 0.085, 'sine'],
  pulse: [410, 89, 0.43, 0.29, 'sine'],
  shutdown: [260, 37, 0.29, 0.25, 'square'],
  sludge: [116, 37, 0.29, 0.17, 'triangle'],
  hit: [93, 46, 0.18, 0.22, 'triangle'],
  armor: [225, 49, 0.34, 0.53, 'triangle'],
  snap: [910, 142, 0.115, 0.16, 'square'],
  refill: [630, 880, 0.11, 0.055, 'sine'],
  build: [198, 380, 0.16, 0.18, 'triangle'],
  claim: [144, 48, 0.31, 0.24, 'sawtooth'],
  wave: [385, 550, 0.32, 0.18, 'triangle'],
  upgrade: [490, 790, 0.3, 0.16, 'sine'],
  stamp: [64, 32, 0.63, 0.38, 'triangle'],
  defeat: [240, 46, 0.55, 0.23, 'triangle'],
} as const;

// One electrical accent per frame: a multi-kill should sound bigger, not stack
// twenty noise voices on top of the soundtrack.
export function streakZapTier(events: readonly GameEvent[]) {
  let best = 0;
  for (const event of events) if (event.kind === 'shutdown') best = Math.max(best, event.streak ?? 0);
  return best >= 20 ? 2 : best >= 10 ? 1 : 0;
}

// Each family has a timbre and contour. Pitch identifies a chassis within it.
const pitches = {
  A01: 294,
  A02: 370,
  A03: 466,
  A04: 587,
  A05: 740,
  A06: 330,
  A07: 415,
  A08: 523,
  A09: 659,
  A10: 831,
  A11: 147,
  A12: 185,
  A13: 233,
  A14: 294,
  A15: 370,
  S01: 440,
  S02: 494,
  S03: 554,
  S04: 622,
  S05: 698,
  S06: 784,
  S07: 880,
  S08: 988,
  S09: 1109,
  S10: 1245,
  S11: 1397,
  S12: 1568,
  S13: 1760,
  S14: 1976,
  S15: 2217,
  dozer: 110,
  roller: 220,
} satisfies Record<IntentLock['kind'], number>;

function lockNote(kind: IntentLock['kind'], strike: boolean): Note {
  const pitch = pitches[kind];
  if (kind[0] === 'S') return [pitch, pitch * (strike ? 0.75 : 1.5), 0.26, 0.14, 'sine'];
  if (kind <= 'A05') return [pitch, pitch * (strike ? 0.33 : 2), 0.17, 0.085, 'square'];
  if (kind <= 'A10') return [pitch, pitch * (strike ? 2 : 0.6), 0.24, 0.105, 'sawtooth'];
  return [pitch, pitch * (strike ? 0.25 : 3), 0.35, 0.19, 'triangle'];
}

const mechanisms = {
  warning: 'gate',
  flow: 'current',
  idle: undefined,
  warn: 'freight',
  travel: 'travel',
  dwell: 'brake',
  rise: 'intake',
  track: 'track',
  locked: 'lock',
  lock: 'lock',
  exposed: 'open',
  blast: 'blast',
  discharge: undefined,
  return: undefined,
  bypass: undefined,
  recovery: undefined,
  rest: undefined,
  clear: undefined,
  shutdown: undefined,
} as const;

const motorPitch: Partial<Record<keyof typeof mechanisms, number>> = {
  flow: 83,
  travel: 109,
  track: 147,
  locked: 220,
  lock: 220,
};

type Street = Pick<Game, 'locks' | 'combatTick' | 'receiver' | 'machinery'>;

/** Audio remembers edges, never advances a simulation timer. Pausing keeps the
 * last sample so that resuming a warning doesn't sound like a second attack. */
export class StreetCues {
  private street?: Street;
  private machine?: Game['machinery'] | Game['receiver'];
  private phase?: keyof typeof mechanisms;
  private primeMask = 0;
  private broken = 0;
  private readonly locks = new WeakMap<IntentLock, boolean>();
  readonly notes: Note[] = [];

  sample(street?: Street, paused = false) {
    this.notes.length = 0;
    const machine = street?.receiver ?? street?.machinery;
    if (street !== this.street || machine !== this.machine) {
      this.street = street;
      this.machine = machine;
      this.reset();
    }
    if (!street || paused) return 0;
    this.commitments(street);
    if (!machine) return 0;

    const phase = machine.phase;
    if (phase !== this.phase) {
      this.phase = phase;
      const cue = street.receiver && phase === 'warn' ? 'relief' : mechanisms[phase];
      if (cue) this.notes.push(NOTES[cue]);
      if (phase === 'discharge') {
        const routed = 'returned' in machine ? machine.returned : street.receiver?.routed;
        this.notes.push(routed ? NOTES.returned : NOTES.missed);
      }
    }
    if ('valves' in machine) this.valves(machine.valves, street.receiver?.breakOrder.length ?? 0);
    return motorPitch[phase] ?? 0;
  }

  private reset() {
    this.phase = undefined;
    this.primeMask = this.broken = 0;
  }

  private valves(bank: NonNullable<Game['receiver']>['valves'], broken: number) {
    let mask = 0;
    for (const pad of bank.pads) if (pad.primed) mask |= 1 << pad.id;
    if (mask & ~this.primeMask) this.notes.push(NOTES.prime);
    if (broken > this.broken) this.notes.push(NOTES.broken);
    this.primeMask = mask;
    this.broken = broken;
  }

  private commitments(street: Street) {
    for (const lock of street.locks) {
      if (street.combatTick > lock.end) continue;
      const previous = this.locks.get(lock);
      if (previous) continue;
      const strike = street.combatTick > lock.strike;
      if (previous === undefined) this.notes.push(lockNote(lock.kind, false));
      if (strike) this.notes.push(lockNote(lock.kind, true));
      this.locks.set(lock, strike);
    }
  }
}

export class Sound {
  private context?: AudioContext;
  private output?: GainNode;
  private hose?: GainNode;
  private hiss?: BiquadFilterNode;
  private thruster?: GainNode;
  private lastThrust = false;
  private coil?: { tone: OscillatorNode; level: GainNode };
  private score?: GainNode;
  private dry?: GainNode;
  private wet?: GainNode;
  private tone?: BiquadFilterNode;
  private readonly deckGains = new Map<HTMLAudioElement, GainNode>();
  private readonly mix = new MusicMixState();
  private opus?: OpusMusic;
  private fallbackOpus?: OpusMusic;
  private fallbackDecks: HTMLAudioElement[] = [];
  private setupDone = false;
  private cue: MusicCue = 'calm';
  private battle?: GainNode;
  private lastBattle = 0;
  private playingMusic = false;
  private lastVolume = 0;
  private lastPressure = 0;
  private zapNoise?: AudioBuffer;
  private lastZap = -Infinity;
  private readonly heard = new Set<GameEvent['kind']>();
  private readonly street = new StreetCues();
  private motor?: { tone: OscillatorNode; level: GainNode };

  constructor(private readonly tracks: MusicTracks | null = noTracks) {
    if (!tracks || typeof document === 'undefined' || !(tracks.calm.length || tracks.game.length))
      return;
    // The title can play its soundtrack after the first click/tap or key.
    const unlock = () => {
      this.unlock();
      document.removeEventListener('pointerup', unlock);
      document.removeEventListener('keydown', unlock);
    };
    document.addEventListener('pointerup', unlock, { once: true });
    document.addEventListener('keydown', unlock, { once: true });
  }

  unlock() {
    if (!this.setupDone) {
      this.setupDone = true;
      this.setup();
    }
    if (this.context?.state === 'suspended') void this.context.resume().catch(() => undefined);
    this.syncMusic();
    this.opus?.retry();
    this.fallbackOpus?.retry();
  }

  nextTrack(): boolean {
    const music = this.opus ?? this.fallbackOpus;
    const advanced = music?.next() ?? false;
    this.syncMusic();
    return advanced;
  }

  hasNextTrack(): boolean {
    return (this.opus ?? this.fallbackOpus)?.canSkip() ?? false;
  }

  hasMusic(): boolean {
    return (this.opus ?? this.fallbackOpus)?.hasTracks() ?? false;
  }

  render(
    events: readonly GameEvent[],
    spraying: boolean,
    water: number,
    volume: number,
    cue: MusicCue,
    enemyCount = 0,
    thrusting = false,
    charge = 0,
    game?: Game,
    menu = false,
    fieldActive = true,
  ) {
    this.cue = cue;
    const ac = this.context;
    if (!ac || !this.hose || !this.output || !this.hiss) {
      if (!ac && this.fallbackOpus) {
        if (volume !== this.lastVolume) this.lastVolume = volume;
        this.syncMusic();
      }
      return;
    }
    const now = ac.currentTime;
    if (volume !== this.lastVolume) {
      this.lastVolume = volume;
      this.output.gain.setTargetAtTime(volume * 0.48, now, 0.025);
    }
    this.setMenuMix(menu, now);
    this.syncMusic();
    const intensity = cue === 'game' ? Math.min(1, Math.max(0, (enemyCount - 5) / 22)) : 0;
    if (intensity !== this.lastBattle) {
      this.lastBattle = intensity;
      this.battle?.gain.setTargetAtTime(intensity, now, 0.4);
    }
    const paused = !fieldActive;
    const audible = volume > 0 && !document.hidden && !paused;
    const pressure = spraying && audible ? (water > 0.18 ? 1 : 0.4) : 0;
    if (pressure !== this.lastPressure) {
      this.lastPressure = pressure;
      this.hose.gain.setTargetAtTime(pressure * 0.29, now, 0.04);
      this.hiss.frequency.setTargetAtTime(pressure === 1 ? 1700 : 680, now, 0.08);
    }
    const thrust = thrusting && audible;
    if (thrust !== this.lastThrust) {
      this.lastThrust = thrust;
      this.thruster?.gain.setTargetAtTime(thrust ? 0.29 : 0, now, thrust ? 0.045 : 0.072);
    }
    this.railHum(ac, this.output, audible ? charge : 0);
    const live = game?.phase === 'combat' || game?.phase === 'eviction';
    const pitch = this.street.sample(live ? game : undefined, paused);
    this.motorHum(ac, this.output, audible && cue === 'game' ? pitch : 0);
    if (!audible) return;
    if (cue === 'game' || game?.phase === 'eviction')
      for (const note of this.street.notes) this.note(ac, this.output, note);
    if (!events.length) return;
    const tier = streakZapTier(events);
    if (tier && !document.hidden && now - this.lastZap >= 0.145 && this.zapNoise) {
      this.lastZap = now;
      this.streakZap(ac, this.output, this.zapNoise, tier);
    }
    const heard = this.heard;
    heard.clear();
    for (const { kind, strength } of events) {
      if (kind === 'arc' || kind === 'shrapnel' || kind === 'waterHit') continue;
      if ((kind === 'spray' || kind === 'splash') && strength !== undefined) continue;
      if (kind === 'defeat' && strength === 1) {
        this.note(ac, this.output, NOTES.airdrop);
        this.note(ac, this.output, NOTES.crash);
        this.note(ac, this.output, NOTES.eject);
        continue;
      }
      if (kind === 'hit' && strength === 1) {
        this.note(ac, this.output, NOTES.armor);
        this.note(ac, this.output, NOTES.snap);
        continue;
      }
      if (kind !== 'crackle' && heard.has(kind)) continue;
      heard.add(kind);
      switch (kind) {
        case 'railshot':
          this.note(ac, this.output, NOTES.railCrack);
          this.note(ac, this.output, NOTES.railshot);
          break;
        case 'stamp':
          this.note(ac, this.output, NOTES.stamp);
          this.note(ac, this.output, NOTES.victory);
          this.note(ac, this.output, NOTES.fifth);
          break;
        case 'flyover':
          this.flyover(ac, this.output, strength ?? 1.65);
          break;
        case 'foghorn':
          this.foghorn(ac, this.output);
          break;
        case 'rotors':
          this.rotors(ac, this.output);
          break;
        default:
          this.note(ac, this.output, NOTES[kind]);
      }
    }
  }

  private motorHum(ac: AudioContext, output: GainNode, pitch: number) {
    if (!pitch) {
      if (!this.motor) return;
      this.motor.level.gain.setTargetAtTime(0, ac.currentTime, 0.008);
      this.motor.tone.stop(ac.currentTime + 0.05);
      this.motor = undefined;
      return;
    }
    if (!this.motor) {
      const tone = ac.createOscillator(),
        level = ac.createGain();
      tone.type = 'triangle';
      tone.frequency.value = pitch;
      level.gain.value = 0;
      tone.connect(level).connect(output);
      tone.start();
      level.gain.setTargetAtTime(0.072, ac.currentTime, 0.045);
      this.motor = { tone, level };
    } else if (this.motor.tone.frequency.value !== pitch) {
      this.motor.tone.frequency.setTargetAtTime(pitch, ac.currentTime, 0.025);
    }
  }

  private railHum(ac: AudioContext, output: GainNode, charge: number) {
    const now = ac.currentTime;
    if (!charge) {
      if (!this.coil) return;
      this.coil.level.gain.setTargetAtTime(0, now, 0.008);
      this.coil.tone.stop(now + 0.05);
      this.coil = undefined;
      return;
    }
    if (!this.coil) {
      const tone = ac.createOscillator(),
        level = ac.createGain();
      tone.type = 'triangle';
      tone.frequency.value = 52;
      level.gain.value = 0;
      tone.connect(level).connect(output);
      tone.start();
      this.coil = { tone, level };
    }
    this.coil.tone.frequency.setTargetAtTime(52 + 84 * charge * charge, now, 0.018);
    this.coil.level.gain.setTargetAtTime(0.14 + 0.22 * charge, now, 0.014);
  }

  private streakZap(ac: AudioContext, output: GainNode, noise: AudioBuffer, tier: number) {
    const now = ac.currentTime;
    const duration = tier === 2 ? 0.46 : 0.28;
    const source = ac.createBufferSource();
    source.buffer = noise;
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.85;
    filter.frequency.setValueAtTime(tier === 2 ? 2850 : 2400, now);
    filter.frequency.exponentialRampToValueAtTime(1100, now + 0.075);
    filter.frequency.exponentialRampToValueAtTime(1850, now + duration);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(tier === 2 ? 0.36 : 0.245, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.044, now + 0.05);
    // Two (or three) sharp re-strikes followed by a low sizzling tail.
    gain.gain.linearRampToValueAtTime(tier === 2 ? 0.24 : 0.13, now + 0.068);
    gain.gain.exponentialRampToValueAtTime(0.033, now + 0.13);
    if (tier === 2) {
      gain.gain.linearRampToValueAtTime(0.15, now + 0.154);
      gain.gain.exponentialRampToValueAtTime(0.027, now + 0.19);
    }
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    source.connect(filter).connect(gain).connect(output);
    source.onended = () => {
      source.disconnect();
      filter.disconnect();
      gain.disconnect();
    };
    source.start(now, 0.17);
    source.stop(now + duration);
  }

  private setMenuMix(menu: boolean, now: number) {
    if (!this.mix.setMenu(menu, now)) return;
    if (!this.dry || !this.wet || !this.tone) return;
    const target = this.mix.target;
    rampParam(this.dry.gain, target.dry, now, MENU_RAMP_SECONDS);
    rampParam(this.wet.gain, target.wet, now, MENU_RAMP_SECONDS);
    rampParam(this.tone.frequency, target.tone, now, MENU_RAMP_SECONDS);
  }

  private syncMusic() {
    const visible = !document.hidden;
    if (!this.context) {
      if (!this.fallbackOpus) return;
      this.fallbackOpus.select(this.cue, visible);
      const level = clampUnit(this.lastVolume * 0.48 * MUSIC_TRACK_TRIM);
      for (const audio of this.fallbackDecks) audio.volume = level;
      return;
    }
    const custom = this.opus?.select(this.cue, visible);
    this.playMusic(visible && !custom);
  }

  private playMusic(active: boolean) {
    if (active === this.playingMusic || !this.score || !this.context) return;
    this.playingMusic = active;
    rampParam(this.score.gain, Number(active), this.context.currentTime, CROSSFADE_SECONDS);
  }

  private setup() {
    try {
      this.setupWebAudio();
    } catch {
      this.setupFallbackMusic();
    }
  }

  private setupWebAudio() {
    if (typeof AudioContext === 'undefined') {
      this.setupFallbackMusic();
      return;
    }
    const ac = new AudioContext();
    const output = ac.createGain();
    output.gain.value = 0;
    output.connect(ac.destination);

    const hiss = ac.createBiquadFilter();
    hiss.type = 'bandpass';
    hiss.Q.value = 0.83;
    const hose = ac.createGain();
    hose.gain.value = 0;
    hiss.connect(hose).connect(output);

    const noise = ac.createBufferSource();
    const buffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
    noise.buffer = this.zapNoise = buffer;
    noise.loop = true;
    noise.connect(hiss);
    // A lower, wider rush than the hose. Reuse its noise source and cross-fade without clicks.
    const rumble = ac.createBiquadFilter();
    rumble.type = 'bandpass';
    rumble.frequency.value = 540;
    rumble.Q.value = 0.48;
    const thruster = ac.createGain();
    thruster.gain.value = 0;
    noise.connect(rumble).connect(thruster).connect(output);
    noise.start();

    if (this.tracks) {
      const musicIn = ac.createGain();
      const musicMaster = ac.createGain();
      musicMaster.gain.value = 1;
      const tone = ac.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = MIX_NORMAL.tone;
      tone.Q.value = 0.7;
      const dry = ac.createGain();
      dry.gain.value = MIX_NORMAL.dry;
      const wet = ac.createGain();
      wet.gain.value = MIX_NORMAL.wet;
      const convolver = ac.createConvolver();
      const [left, right] = reverbImpulse(ac.sampleRate);
      const impulse = ac.createBuffer(2, left.length, ac.sampleRate);
      impulse.getChannelData(0).set(left);
      impulse.getChannelData(1).set(right);
      convolver.buffer = impulse;
      musicIn.connect(tone);
      tone.connect(dry).connect(musicMaster);
      tone.connect(convolver).connect(wet).connect(musicMaster);
      musicMaster.connect(output);
      this.dry = dry;
      this.wet = wet;
      this.tone = tone;

      if (typeof Audio !== 'undefined' && (this.tracks.calm.length || this.tracks.game.length)) {
        const media = [new Audio(), new Audio()] as const;
        for (const audio of media) {
          const deckGain = ac.createGain();
          deckGain.gain.value = 0;
          ac.createMediaElementSource(audio).connect(deckGain).connect(musicIn);
          this.deckGains.set(audio, deckGain);
        }
        const fader: MusicFader = {
          fade: (incoming, outgoing, seconds, released) =>
            this.fadeDecks(ac, incoming, outgoing, seconds, released),
          fadeOut: (deck, seconds, released) => this.fadeOutDeck(ac, deck, seconds, released),
          silence: () => this.silenceDecks(ac),
        };
        this.opus = new OpusMusic(media, this.tracks, Math.random, fader);
      }

      const score = ac.createGain();
      score.gain.value = 0;
      const battle = ac.createGain();
      battle.gain.value = 0;
      battle.connect(score);
      score.connect(musicIn);
      const buffers = dispatchLoops(ac);
      const downbeat = ac.currentTime + 0.01;
      for (const [index, buffer] of buffers.entries()) {
        const track = ac.createBufferSource();
        track.buffer = buffer;
        track.loop = true;
        track.connect(index === 0 ? score : battle);
        track.start(downbeat);
      }
      this.battle = battle;
      this.score = score;
    }
    document.addEventListener('visibilitychange', () => {
      this.syncMusic();
      if (document.hidden) {
        this.railHum(ac, output, 0);
        this.motorHum(ac, output, 0);
        this.lastPressure = 0;
        hose.gain.setTargetAtTime(0, ac.currentTime, 0.025);
        this.lastThrust = false;
        thruster.gain.setTargetAtTime(0, ac.currentTime, 0.045);
      }
    });

    this.context = ac;
    this.output = output;
    this.hiss = hiss;
    this.hose = hose;
    this.thruster = thruster;
  }

  private setupFallbackMusic() {
    if (
      !this.tracks ||
      typeof Audio === 'undefined' ||
      !(this.tracks.calm.length || this.tracks.game.length)
    )
      return;
    try {
      const decks = [new Audio(), new Audio()] as const;
      for (const audio of decks) audio.preload = 'none';
      this.fallbackDecks = [...decks];
      this.fallbackOpus = new OpusMusic(decks, this.tracks);
      document.addEventListener('visibilitychange', () => this.syncMusic());
    } catch {
      this.fallbackDecks = [];
      this.fallbackOpus = undefined;
    }
  }

  private fadeDecks(
    ac: AudioContext,
    incoming: HTMLAudioElement,
    outgoing: HTMLAudioElement | null,
    seconds: number,
    released: () => void,
  ) {
    const incomingGain = this.deckGains.get(incoming);
    const outgoingGain = outgoing ? this.deckGains.get(outgoing) : undefined;
    if (!incomingGain) {
      released();
      return;
    }
    const now = ac.currentTime;
    const inParam = incomingGain.gain;
    const outParam = outgoingGain?.gain;
    const inCurrent = inParam.value;
    const outCurrent = outParam?.value ?? 0;
    inParam.cancelScheduledValues(now);
    outParam?.cancelScheduledValues(now);
    if (outParam && outCurrent >= MUSIC_TRACK_TRIM * 0.9 && inCurrent <= 0.02) {
      const curve = equalPowerFade(EQUAL_POWER_STEPS);
      inParam.setValueAtTime(curve.incoming[0], now);
      outParam.setValueAtTime(curve.outgoing[0], now);
      if (seconds <= 0) {
        inParam.setValueAtTime(MUSIC_TRACK_TRIM, now);
        outParam.setValueAtTime(0, now);
      } else {
        for (let i = 1; i < curve.incoming.length; i++) {
          const at = now + (seconds * i) / (curve.incoming.length - 1);
          inParam.linearRampToValueAtTime(curve.incoming[i], at);
          outParam.linearRampToValueAtTime(curve.outgoing[i], at);
        }
      }
    } else if (outParam) {
      outParam.setValueAtTime(outCurrent, now);
      inParam.setValueAtTime(inCurrent, now);
      if (seconds <= 0) {
        inParam.setValueAtTime(MUSIC_TRACK_TRIM, now);
        outParam.setValueAtTime(0, now);
      } else {
        inParam.linearRampToValueAtTime(MUSIC_TRACK_TRIM, now + seconds);
        outParam.linearRampToValueAtTime(0, now + seconds);
      }
    } else if (seconds <= 0) {
      inParam.setValueAtTime(MUSIC_TRACK_TRIM, now);
    } else {
      // Fresh track or resume: fade up from silence without a click.
      inParam.setValueAtTime(0, now);
      inParam.linearRampToValueAtTime(MUSIC_TRACK_TRIM, now + seconds);
    }
    if (outParam && seconds > 0) window.setTimeout(released, seconds * 1000 + 35);
    else released();
  }

  private fadeOutDeck(ac: AudioContext, deck: HTMLAudioElement, seconds: number, released: () => void) {
    const gain = this.deckGains.get(deck);
    if (!gain) {
      released();
      return;
    }
    const now = ac.currentTime;
    const param = gain.gain;
    const current = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
    if (seconds <= 0) {
      param.setValueAtTime(0, now);
      released();
    } else {
      param.linearRampToValueAtTime(0, now + seconds);
      window.setTimeout(released, seconds * 1000 + 35);
    }
  }

  private silenceDecks(ac: AudioContext) {
    const now = ac.currentTime;
    for (const gain of this.deckGains.values()) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setValueAtTime(0, now);
    }
  }

  private flyover(ac: AudioContext, output: GainNode, seconds: number) {
    // An approaching, then receding hum distinguishes the airborne warning from the impact.
    const now = ac.currentTime;
    const pass = now + seconds * 0.6;
    const end = now + seconds;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.15, pass);
    gain.gain.exponentialRampToValueAtTime(0.001, end);
    gain.connect(output);
    let voices = 2;
    for (const pitch of [104, 139]) {
      const motor = ac.createOscillator();
      motor.type = 'triangle';
      motor.frequency.setValueAtTime(pitch, now);
      motor.frequency.linearRampToValueAtTime(pitch * 1.22, pass);
      motor.frequency.exponentialRampToValueAtTime(pitch * 0.67, end);
      motor.connect(gain);
      motor.onended = () => {
        motor.disconnect();
        if (--voices === 0) gain.disconnect();
      };
      motor.start(now);
      motor.stop(end + 0.02);
    }
  }

  private rotors(ac: AudioContext, output: GainNode) {
    const now = ac.currentTime;
    for (const pitch of [64, 73]) {
      const motor = ac.createOscillator();
      motor.type = 'triangle';
      motor.frequency.setValueAtTime(pitch * 1.35, now);
      motor.frequency.linearRampToValueAtTime(pitch, now + 1);
      const rotor = ac.createGain();
      rotor.gain.setValueAtTime(0, now);
      for (let beat = 0; beat < 12; beat++) {
        rotor.gain.linearRampToValueAtTime(0.095, now + beat / 12 + 0.02);
        rotor.gain.linearRampToValueAtTime(0, now + (beat + 1) / 12);
      }
      motor.connect(rotor).connect(output);
      motor.start(now);
      motor.stop(now + 1);
    }
  }

  private foghorn(ac: AudioContext, output: GainNode) {
    const start = ac.currentTime;
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.exponentialRampToValueAtTime(0.16, start + 0.16);
    gain.gain.linearRampToValueAtTime(0.11, start + 0.82);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 1.18);
    gain.connect(output);
    let remaining = 2;
    for (const pitch of [81, 122]) {
      const voice = ac.createOscillator();
      voice.type = 'triangle';
      voice.frequency.setValueAtTime(pitch * 0.96, start);
      voice.frequency.linearRampToValueAtTime(pitch, start + 0.2);
      voice.connect(gain);
      voice.onended = () => {
        voice.disconnect();
        if (--remaining === 0) gain.disconnect();
      };
      voice.start(start);
      voice.stop(start + 1.2);
    }
  }

  private note(ac: AudioContext, output: GainNode, [from, to, seconds, loudness, type]: Note) {
    const now = ac.currentTime;
    const oscillator = ac.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, now);
    oscillator.frequency.exponentialRampToValueAtTime(to, now + seconds);
    const gain = ac.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(loudness, now + 0.013);
    gain.gain.exponentialRampToValueAtTime(0.001, now + seconds);
    oscillator.connect(gain).connect(output);
    oscillator.start(now);
    oscillator.stop(now + seconds + 0.02);
  }
}
