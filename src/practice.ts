import { STEP, type Game } from './game';
import type { Input } from './model';
import { NOZZLES, NOZZLE_ORDER, rotorOffset, type NozzleId } from './nozzles';
import { itemArt, replayArt } from './upgrade-art';
import type { Streets } from './view';
import { PLATES, PLATE_DISTANCE } from './view-garage';

const duration = 1.44;

export class Practice {
  private readonly output = document.getElementById('test-readout')!;
  private readonly strip = document.getElementById('fittings')!;
  private readonly input: Input = {
    aim: { x: 0.5, z: 18.5 },
    x: 0,
    z: 0,
    spray: false,
    refill: false,
    pulse: false,
    burst: false,
    glide: false,
  };
  private remaining = 0;
  private reach = 0;

  constructor(
    private readonly game: Game,
    private readonly streets: Streets,
    unlock: () => void,
    private readonly onReset: () => void,
  ) {
    Object.assign(game.player, { x: 0.5, z: 8.5, mutator: 'standard' });
    Object.assign(game.player.aim, this.input.aim);
    for (const id of NOZZLE_ORDER) {
      const button = document.createElement('button');
      const diagram = itemArt(`nozzle:${id}`, 'demo');
      button.dataset.fitting = id;
      const label = NOZZLES[id].label;
      const split = label.lastIndexOf(' ') + 1;
      const name = document.createElement('span');
      if (split) {
        const prefix = document.createElement('span');
        prefix.textContent = label.slice(0, split);
        name.append(prefix);
      }
      name.append(label.slice(split));
      button.setAttribute('aria-label', label);
      button.append(diagram, name);
      button.onclick = () => {
        unlock();
        this.select(id);
        replayArt(diagram);
        this.output.setAttribute('aria-busy', 'true');
        this.input.spray = true;
        this.remaining = duration;
      };
      this.strip.append(button);
    }
    for (const id of ['open-briefing', 'open-equipment', 'open-settings']) {
      document.getElementById(id)!.addEventListener('click', () => this.stop());
    }
  }

  select(id: NozzleId) {
    this.stop();
    this.game.player.nozzle = id;
    document.getElementById('test-name')!.textContent = NOZZLES[id].label;
    document.getElementById('test-effect')!.textContent = NOZZLES[id].description;
    document.querySelector('.bay-test')!.scrollTop = 0;
    for (const button of this.strip.querySelectorAll('button')) {
      const active = button.dataset.fitting === id;
      button.setAttribute('aria-pressed', String(active));
      if (active) button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  get running() {
    return this.remaining > 0;
  }

  stop() {
    if (this.running) this.release();
    this.game.liters = this.reach = 0;
    this.game.events.length = 0;
    this.streets.clearPractice();
    this.output.textContent = `Calibration lane · ${PLATES.length} targets at ${PLATE_DISTANCE} tiles`;
    this.output.setAttribute('aria-busy', 'false');
    this.onReset();
  }

  private release() {
    this.remaining = 0;
    this.input.spray = false;
    this.game.player.water = this.game.player.tank;
    this.game.stepPractice(0, this.input);
  }

  step() {
    const dt = Math.min(STEP, this.remaining);
    this.game.stepPractice(dt, this.input);
    this.remaining -= dt;
    const player = this.game.player;
    const fitting = NOZZLES[player.nozzle];
    for (const { from, at, spiral } of player.streamLanes) {
      const dx = at.x - from.x;
      const dz = at.z - from.z;
      this.reach = Math.max(this.reach, spiral?.length ?? Math.hypot(dx, dz));
      if ((spiral?.length ?? dz) < PLATE_DISTANCE) continue;
      // The lane runs along +Z, so the positive transverse axis points toward -X.
      const offset = spiral
        ? -rotorOffset(PLATE_DISTANCE, spiral.phase) * spiral.scale
        : (dx * PLATE_DISTANCE) / dz;
      const width = fitting.width + fitting.flare * Math.hypot(offset, PLATE_DISTANCE);
      for (let i = 0; i < PLATES.length; i++) {
        if (Math.abs(offset - PLATES[i]) <= width) this.streets.garageHits |= 1 << i;
      }
    }
    if (this.running) return;
    this.release();
    const hits = this.streets.garageHits;
    const count = (hits & 1) + ((hits >> 1) & 1) + (hits >> 2);
    this.output.textContent = `${count}/${PLATES.length} targets · ${this.reach.toFixed(1)} tiles · ${this.game.liters.toFixed(1)} L`;
    this.output.setAttribute('aria-busy', 'false');
  }
}
