import { STEP, type Game } from './game';
import { decimal, language, t } from './i18n';
import type { Input } from './model';
import {
  CASUAL_NOZZLE_ORDER,
  compatible,
  HAMMER_MODS,
  isCasualNozzle,
  isWater,
  MUTATORS,
  NOZZLES,
  type Mutator,
  type NozzleId,
} from './nozzles';
import { modifierDescription, performanceLine } from './nozzle-controls';
import { itemArt, replayArt } from './upgrade-art';
import type { Streets } from './view';
import { PLATES, PLATE_DISTANCE } from './view-garage';

const duration = 1.44;

function fittingRack(strip: HTMLElement) {
  const rack = document.createElement('div');
  rack.className = 'bay-rack';
  strip.before(rack);
  const page = (direction: number, label: string) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-controls', strip.id);
    button.onclick = () => {
      const last = strip.scrollWidth - strip.clientWidth;
      const next = strip.scrollLeft + direction * strip.clientWidth;
      if (direction > 0) strip.scrollLeft = strip.scrollLeft >= last - 1 ? 0 : next;
      else strip.scrollLeft = strip.scrollLeft <= 1 ? last : next;
    };
    return button;
  };
  rack.append(
    page(-1, t('Previous fittings', 'Предыдущие насадки')),
    strip,
    page(1, t('Next fittings', 'Следующие насадки')),
  );
}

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
  private readonly mode = document.querySelector<HTMLSelectElement>('#test-mutator')!;
  private remaining = 0;
  private reach = 0;
  private replayDelay = 0;

  constructor(
    private readonly game: Game,
    private readonly streets: Streets,
    unlock: (id: NozzleId) => Mutator,
    private readonly onReset: () => void,
  ) {
    Object.assign(game.player, { x: 0.5, z: 8.5, mutator: 'standard' });
    Object.assign(game.player.aim, this.input.aim);
    fittingRack(this.strip);
    for (const [value, mod] of Object.entries(MUTATORS)) this.mode.add(new Option(mod.label, value));
    this.mode.onchange = () => {
      const id = game.player.nozzle;
      unlock(id);
      this.play(id, compatible(id, this.mode.value));
    };
    for (const id of CASUAL_NOZZLE_ORDER) {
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
        const equipped = unlock(id);
        this.play(id, game.player.nozzle === id ? game.player.mutator : equipped);
        replayArt(diagram);
      };
      this.strip.append(button);
    }
    for (const id of ['open-briefing', 'open-equipment', 'open-settings', 'garage-bench', 'polygon']) {
      document.getElementById(id)!.addEventListener('click', () => this.stop());
    }
  }

  private play(id: NozzleId, modifier: Mutator) {
    this.select(id, modifier);
    this.output.setAttribute('aria-busy', 'true');
    this.input.spray = true;
    this.remaining = duration;
    if (modifier === 'railgun') this.remaining = 2.4 + HAMMER_MODS.railgun.cooldown;
    if (modifier === 'gau') this.remaining = 2.4;
  }

  select(id: NozzleId, modifier: Mutator = 'standard') {
    if (!isCasualNozzle(id)) id = 'narrow';
    const variant = compatible(id, modifier);
    this.game.player.nozzle = id;
    this.game.player.mutator = variant;
    this.stop();
    this.mode.hidden = isWater(id);
    for (const option of this.mode.options) {
      option.hidden = option.disabled = compatible(id, option.value) !== option.value;
    }
    this.mode.value = variant;
    const { label, description } = NOZZLES[id];
    document.getElementById('test-name')!.textContent = label;
    const effect = variant === 'standard' ? description : modifierDescription(id, variant);
    document.getElementById('test-effect')!.textContent = `${performanceLine(id, variant)} · ${effect}`;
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
    this.remaining = 0;
    this.replayDelay = 0;
    this.input.spray = false;
    const { player } = this.game;
    player.water = player.tank;
    player.railShot = undefined;
    if (player.rounds) player.rounds.length = 0;
    this.input.aim.x = player.x;
    Object.assign(player.aim, this.input.aim);
    this.game.resetPractice(PLATES, PLATE_DISTANCE);
    this.game.liters = this.reach = 0;
    this.game.events.length = 0;
    this.streets.clearPractice();
    this.output.textContent =
      language === 'ru'
        ? `Тир · Мишени: ${PLATES.length} · ${PLATE_DISTANCE} кл.`
        : `Calibration lane · ${PLATES.length} targets at ${PLATE_DISTANCE} tiles`;
    this.output.setAttribute('aria-busy', 'false');
    this.onReset();
  }

  private release() {
    this.remaining = 0;
    this.input.spray = false;
    this.game.player.water = this.game.player.tank;
    this.game.stepPractice(0, this.input);
  }

  private aimCast(id: NozzleId) {
    const { combatTick: tick, player } = this.game;
    // Aim through the gap so both flanks, not the capsule nose, hit the plates.
    let offset = id === 'W04' ? PLATES[2] / 2 : 0;
    if (id === 'W08' && tick > 10) offset = 4 * Math.sin(((tick - 10) * Math.PI) / 30);
    const hold = id === 'W08' ? 70 : id === 'W06' ? 36 : 18;
    this.input.spray = tick < hold;
    this.input.aim.x = player.x + (offset * (this.input.aim.z - player.z)) / PLATE_DISTANCE;
  }

  private castContacts() {
    const { player, effects, enemies, flights } = this.game;
    for (const mark of effects) {
      if (mark.source !== player.nozzle) continue;
      // Return Main's end is a heading guide one tile ahead, not a contact.
      const far = mark.shape === 'line' ? Math.max(mark.z, mark.end.z) : mark.z;
      this.reach = Math.max(this.reach, far - player.z);
    }
    for (let i = 0; i < enemies.length; i++) {
      if (enemies[i].directHit) {
        // Hold the first real impact long enough to read a burst or split at 60 Hz.
        if (!this.streets.garageHits && isWater(player.nozzle)) this.replayDelay = 16;
        this.streets.garageHits |= 1 << i;
        this.reach = Math.max(this.reach, PLATE_DISTANCE);
      }
    }
    for (const shot of flights) {
      if (shot.source === player.nozzle) this.reach = Math.max(this.reach, shot.travel);
    }
  }

  step() {
    const dt = Math.min(STEP, this.remaining);
    const player = this.game.player;
    if (isWater(player.nozzle)) {
      // Show the actual opening sweep in slow motion. Never change physics or charge twice.
      if (this.replayDelay > 0) {
        this.replayDelay--;
        return;
      }
      if (this.game.combatTick < 16) this.replayDelay = 4;
      this.aimCast(player.nozzle);
    }
    this.game.stepPractice(dt, this.input);
    this.remaining -= dt;
    this.castContacts();
    // The garage turntable anchors the chassis, not the recoiling pressure arm.
    player.glideVelocity.x = player.glideVelocity.z = 0;
    if (player.rounds)
      for (const round of player.rounds) {
        this.reach = Math.max(this.reach, round.travel);
      }
    if (player.railShot) {
      const { at, from } = player.railShot;
      this.reach = Math.max(this.reach, Math.hypot(at.x - from.x, at.z - from.z));
    }
    if (this.running) return;
    if (player.rounds?.length || this.game.flights.length || this.game.splashes.length) {
      this.input.spray = false;
      this.remaining = STEP;
      return;
    }
    this.release();
    const hits = this.streets.garageHits;
    const count = (hits & 1) + ((hits >> 1) & 1) + (hits >> 2);
    const reach = decimal(this.reach, 1);
    const liters = decimal(this.game.liters, 1);
    this.output.textContent =
      language === 'ru'
        ? `Попадания: ${count}/${PLATES.length} · ${reach} кл. · ${liters} л`
        : `${count}/${PLATES.length} targets · ${reach} tiles · ${liters} L`;
    this.output.setAttribute('aria-busy', 'false');
  }
}
