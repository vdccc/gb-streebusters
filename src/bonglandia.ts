import { TouchRig, touchLayout } from './touch';
import { BonglandiaView } from './bonglandia-view';
import type { GameEvent, Point } from './model';
import { Sound } from './sound';
import type { MusicTracks } from './opus-music';

export const TICKS_PER_SECOND = 60;
const TICKET_QUOTA = 4;
const SPRINKLER_RADIUS = 1.85;
const SHIFT_TICKS = 42 * TICKS_PER_SECOND;
const SERVICE_TICKS = 81;
const SERVICE_RADIUS = 1.05;
const PLAYER_SPEED = 3.7;
const STREET_LIMIT = { x: 12, z: 4.15 };
const SPRINKLER_CYCLE = 360;
const SPRINKLER_WARNING = 85;
const SPRINKLER_SPRAY = 106;
const SPAWN = { x: -10.25, z: 2.15 };
const RIVAL_SPAWN = { x: 8.5, z: -0.5 };

const WORK_ORDERS = [
  { name: 'Boot Lane drain', x: -9.55, z: 1.85 },
  { name: 'Gutter Row gully', x: -4.4, z: -2.95 },
  { name: 'Bus stop sump', x: 0.35, z: 2.85 },
  { name: 'Kingfisher culvert', x: 5.2, z: -2.75 },
  { name: 'Meter Court grate', x: 9.55, z: 2.35 },
] as const;

const SPRINKLERS = [
  { x: -4.05, z: -2.15, offset: 75 },
  { x: 0.8, z: 2.2, offset: 280 },
  { x: 5.75, z: -2.25, offset: 171 },
] as const;

type Phase = 'ready' | 'work' | 'paused' | 'won' | 'lost';
type Interference = 'sprinkler' | 'rival';
type Ticket = Point & { name: string; done: boolean };
type Sprinkler = Point & { offset: number; stage: 'idle' | 'warning' | 'spray' };
type Rival = Point & {
  stage: 'approach' | 'warning' | 'charge' | 'recover';
  facing: number;
  target: Point;
  until: number;
  hit: boolean;
};
export type BoroughInput = Point & { service: boolean };

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

function newRival(): Rival {
  return {
    ...RIVAL_SPAWN,
    stage: 'approach',
    facing: -Math.PI / 2,
    target: { ...SPAWN },
    until: 300,
    hit: false,
  };
}

export class BoroughShift {
  phase: Phase = 'ready';
  readonly quota = TICKET_QUOTA;
  readonly sprinklerRadius = SPRINKLER_RADIUS;
  readonly player = { ...SPAWN, facing: Math.PI / 2, moving: false };
  readonly tickets: Ticket[] = WORK_ORDERS.map((ticket) => ({ ...ticket, done: false }));
  readonly sprinklers: Sprinkler[] = SPRINKLERS.map((unit) => ({ ...unit, stage: 'idle' }));
  readonly events: GameEvent[] = [];
  rival = newRival();
  completed = 0;
  nearby: Ticket | undefined;
  interference: Interference | undefined;
  private elapsed = 0;
  private serviceTicks = 0;
  private jamUntil = 0;

  get seconds() {
    return this.elapsed / TICKS_PER_SECOND;
  }

  get timeLeft() {
    return (SHIFT_TICKS - this.elapsed) / TICKS_PER_SECOND;
  }

  get repairProgress() {
    return this.serviceTicks / SERVICE_TICKS;
  }

  get nearbySprinkler() {
    return this.sprinklers.find(
      (unit) => unit.stage !== 'idle' && distance(this.player, unit) < SPRINKLER_RADIUS + 0.8,
    );
  }

  restart() {
    this.phase = 'work';
    this.elapsed = 0;
    this.completed = 0;
    this.serviceTicks = 0;
    this.jamUntil = 0;
    this.interference = undefined;
    this.events.length = 0;
    Object.assign(this.player, SPAWN, { facing: Math.PI / 2, moving: false });
    for (const ticket of this.tickets) ticket.done = false;
    this.nearby = this.tickets[0];
    this.rival = newRival();
    this.updateSprinklers();
  }

  togglePause() {
    if (this.phase === 'work') this.phase = 'paused';
    else if (this.phase === 'paused') this.phase = 'work';
  }

  step(input: BoroughInput) {
    if (this.phase !== 'work') return;
    if (++this.elapsed === SHIFT_TICKS) {
      this.phase = 'lost';
      this.cue('defeat');
      return;
    }

    this.movePlayer(input);
    if (this.elapsed >= this.jamUntil) this.interference = undefined;
    this.updateSprinklers();
    this.updateRival();
    this.service(input.service);
  }

  private movePlayer(input: BoroughInput) {
    const { x, z } = input;
    const stride = PLAYER_SPEED / TICKS_PER_SECOND / Math.max(1, Math.hypot(x, z));
    const nextX = clamp(this.player.x + x * stride, -STREET_LIMIT.x, STREET_LIMIT.x);
    const nextZ = clamp(this.player.z + z * stride, -STREET_LIMIT.z, STREET_LIMIT.z);
    this.player.moving = this.player.x !== nextX || this.player.z !== nextZ;
    this.player.x = nextX;
    this.player.z = nextZ;
    if (x || z) this.player.facing = Math.atan2(x, z);
  }

  private service(held: boolean) {
    const nearby = this.tickets.find(
      (ticket) => !ticket.done && distance(ticket, this.player) <= SERVICE_RADIUS,
    );
    if (this.nearby !== nearby) this.serviceTicks = 0;
    this.nearby = nearby;
    if (!nearby || !held || this.player.moving || this.interference) {
      this.serviceTicks = 0;
      return;
    }
    if (++this.serviceTicks < SERVICE_TICKS) return;

    nearby.done = true;
    this.nearby = undefined;
    this.serviceTicks = 0;
    this.completed++;
    this.cue('upgrade');
    if (this.completed === this.quota) {
      this.phase = 'won';
      this.cue('stamp');
    }
  }

  private updateSprinklers() {
    for (const unit of this.sprinklers) {
      const cycle = (this.elapsed + unit.offset) % SPRINKLER_CYCLE;
      if (cycle < SPRINKLER_WARNING) unit.stage = 'warning';
      else if (cycle < SPRINKLER_WARNING + SPRINKLER_SPRAY) unit.stage = 'spray';
      else unit.stage = 'idle';
      if (unit.stage === 'spray' && distance(this.player, unit) < SPRINKLER_RADIUS) {
        this.jam('sprinkler', 26);
      }
    }
  }

  private updateRival() {
    const rival = this.rival;
    switch (rival.stage) {
      case 'approach': {
        if (this.elapsed >= rival.until) {
          rival.stage = 'warning';
          rival.until = this.elapsed + 77;
          rival.target.x = this.player.x;
          rival.target.z = this.player.z;
          rival.facing = Math.atan2(rival.target.x - rival.x, rival.target.z - rival.z);
          this.cue('claim', rival);
        } else if (distance(rival, this.player) > 2.55) {
          this.moveRival(this.player, 2.05);
        }
        break;
      }
      case 'warning':
        if (this.elapsed >= rival.until) {
          rival.stage = 'charge';
          rival.hit = false;
        }
        break;
      case 'charge': {
        const reached = this.moveRival(rival.target, 12.5);
        if (!rival.hit && distance(rival, this.player) < 0.9) {
          rival.hit = true;
          this.jam('rival', 60);
        }
        if (reached) {
          rival.stage = 'recover';
          rival.until = this.elapsed + 75;
        }
        break;
      }
      case 'recover':
        if (this.elapsed >= rival.until) {
          rival.stage = 'approach';
          rival.until = this.elapsed + 235;
        }
        break;
    }
  }

  private moveRival(target: Point, speed: number) {
    const rival = this.rival;
    const dx = target.x - rival.x;
    const dz = target.z - rival.z;
    const gap = Math.hypot(dx, dz);
    const stride = speed / TICKS_PER_SECOND;
    if (gap <= stride) {
      rival.x = target.x;
      rival.z = target.z;
      return true;
    }
    rival.x += (dx / gap) * stride;
    rival.z += (dz / gap) * stride;
    rival.facing = Math.atan2(dx, dz);
    return false;
  }

  private jam(source: Interference, duration: number) {
    if (!this.interference) this.cue('hit');
    this.interference = source;
    this.jamUntil = Math.max(this.jamUntil, this.elapsed + duration);
  }

  private cue(kind: GameEvent['kind'], at: Point = this.player) {
    this.events.push({ kind, at });
  }
}

const CONTROLS: Readonly<Record<string, true | undefined>> = {
  KeyW: true,
  ArrowUp: true,
  KeyS: true,
  ArrowDown: true,
  KeyA: true,
  ArrowLeft: true,
  KeyD: true,
  ArrowRight: true,
  KeyE: true,
};
const FRAME_STEP = 1 / TICKS_PER_SECOND;
const SETTINGS_KEY = 'streetbusters.v1.bonglandia';
const CAMPAIGN_SETTINGS_KEY = 'streetbusters.v1.settings';

function loadSettings() {
  const defaults = { volume: 0.6, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches };
  try {
    const stored = JSON.parse(
      localStorage.getItem(SETTINGS_KEY) ?? localStorage.getItem(CAMPAIGN_SETTINGS_KEY) ?? '{}',
    );
    if (typeof stored?.volume === 'number') defaults.volume = clamp(stored.volume, 0, 1);
    if (typeof stored?.reduced === 'boolean') defaults.reduced = stored.reduced;
  } catch {
    // The local settings are optional when browser storage is unavailable.
  }
  return defaults;
}

export function startBonglandia(canvas: HTMLCanvasElement, music: MusicTracks): void {
  const shift = new BoroughShift();
  const settings = loadSettings();
  const sound = new Sound(music);
  const keys = new Set<string>();
  const input: BoroughInput = { x: 0, z: 0, service: false };
  let previous = performance.now();
  let carried = 0;
  const isTouch = touchLayout();
  let touchService = false;
  let overview = false;

  const has = (first: string, second: string) => keys.has(first) || keys.has(second);
  const restart = () => {
    resetInput();
    shift.restart();
    sound.unlock();
  };
  const resetInput = () => {
    keys.clear();
    rig.reset();
    touchService = false;
    carried = 0;
    previous = performance.now();
  };
  const pause = () => {
    shift.togglePause();
    resetInput();
  };
  const view = new BonglandiaView(canvas, shift, {
    restart,
    pause,
    settings,
    isTouch,
    toggleMap() {
      overview = !overview;
      document.getElementById('bonglandia-map')?.setAttribute('aria-pressed', String(overview));
    },
    save() {
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      } catch {
        // Controls remain usable without persisted preferences.
      }
    },
  });
  const rig = new TouchRig(document.querySelector<HTMLElement>('.bonglandia')!, {
    service: {
      label: 'Hold to service',
      press: () => {
        touchService = true;
        sound.unlock();
      },
      release: () => {
        touchService = false;
      },
    },
  });
  const desk = document.querySelector<HTMLElement>('#desk');
  if (desk) desk.hidden = true;

  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.code === 'Escape' && (shift.phase === 'work' || shift.phase === 'paused')) {
      event.preventDefault();
      if (!event.repeat) pause();
      return;
    }
    if (shift.phase !== 'work' || !CONTROLS[event.code]) return;
    event.preventDefault();
    keys.add(event.code);
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  window.addEventListener('blur', () => {
    if (shift.phase === 'work') pause();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && shift.phase === 'work') pause();
  });

  function frame(now: number) {
    carried += clamp((now - previous) / 1000, 0, 0.1);
    previous = now;
    rig.active(isTouch() && shift.phase === 'work');
    if (shift.phase === 'work') {
      input.x = Number(has('KeyD', 'ArrowRight')) - Number(has('KeyA', 'ArrowLeft')) || rig.vector.x;
      input.z = Number(has('KeyS', 'ArrowDown')) - Number(has('KeyW', 'ArrowUp')) || rig.vector.z;
      input.service = keys.has('KeyE') || touchService;
      while (carried >= FRAME_STEP && shift.phase === 'work') {
        shift.step(input);
        carried -= FRAME_STEP;
      }
    } else {
      carried = 0;
    }
    view.draw(shift, settings.reduced, isTouch() && !overview);
    sound.render(shift.events, false, 0, settings.volume, shift.phase === 'work' ? 'game' : 'calm');
    shift.events.length = 0;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
