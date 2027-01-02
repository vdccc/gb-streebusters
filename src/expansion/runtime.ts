import type { Enemy, Input, ThreatBolt } from '../model';
import type { Frame, Mechanic, ContactEvent } from './behavior';
import type { CombatContext } from './contracts';
import { isExpansionId, type ExpansionId, type GearId } from './ids';
import { entries } from './registry';

interface Mount {
  id: ExpansionId;
  handler: Mechanic;
  frame: Frame;
  paidSlot?: 0 | 1;
}

export class Mechanics {
  readonly mounted = new Map<string, Mount>();
  private readonly actors = new Map<number, Mount>();
  private readonly aim = { x: 0, z: -1 };
  private input!: Input;
  mod?: Mount;
  water?: Mount;
  paid = false;
  unaffordable = false;
  private reporting = false;
  constructor(readonly ctx: CombatContext) {}

  private create(id: ExpansionId, actor?: Enemy): Mount {
    const frame: Frame = {
      input: this.input,
      aim: this.aim,
      held: false,
      selected: false,
      paid: false,
      rank: 1,
      actor,
    };
    return { id, handler: entries[id].behavior.create(), frame };
  }
  private equip(id: string): Mount | undefined {
    if (!isExpansionId(id)) return;
    let mount = this.mounted.get(id);
    if (!mount) this.mounted.set(id, (mount = this.create(id)));
    return mount;
  }
  preMove(input: Input) {
    const { ctx } = this;
    this.input = input;
    this.paid = false;
    this.unaffordable = false;
    const { player, game, modifiers } = ctx;
    modifiers.walk = modifiers.drift = modifiers.recoil = modifiers.ram = 1;
    modifiers.guard = 0;
    modifiers.steer = 1;
    modifiers.waspDisabled = modifiers.cutThrust = modifiers.retracing = modifiers.film = false;
    modifiers.decoy = undefined;
    this.water = this.equip(player.nozzle);
    this.mod = this.equip(player.mutator);
    const gear = game.survivors.gear;
    if (gear.G17 || gear.G18) this.mounted.delete('G11');
    for (const id in gear) {
      if (id === 'G11' && (gear.G17 || gear.G18)) continue;
      const mount = this.equip(id);
      if (mount) mount.frame.rank = gear[id as GearId] ?? 1;
    }
    this.updateAim();
    for (const mount of this.mounted.values()) {
      const { frame, handler, id } = mount;
      frame.input = input;
      frame.selected = mount === this.water || mount === this.mod || id[0] === 'G';
      frame.held = input.spray && frame.selected;
      frame.paid = false;
      handler.preMove?.(ctx, frame);
    }
    game.survivors.waspDisabled = modifiers.waspDisabled;
  }
  private updateAim() {
    const dx = this.input.aim.x - this.ctx.player.x,
      dz = this.input.aim.z - this.ctx.player.z;
    const d = Math.hypot(dx, dz);
    this.aim.x = d < 0.03 ? 0 : dx / d;
    this.aim.z = d < 0.03 ? -1 : dz / d;
  }
  run(hook: 'postMove' | 'fire' | 'settle') {
    if (hook === 'postMove') this.updateAim();
    for (const { handler, frame } of this.mounted.values()) {
      frame.paid = this.paid;
      handler[hook]?.(this.ctx, frame);
      if (frame.paid) this.paid = true;
    }
  }
  impact(hit: ContactEvent) {
    if (this.reporting) return;
    this.reporting = true;
    for (const { id, handler, frame } of this.mounted.values()) {
      const active = hit.modifier && id[0] === 'M' ? id === hit.modifier : frame.selected;
      if (active) handler.impact?.(this.ctx, hit);
    }
    this.reporting = false;
  }
  readonly intercept = (bolt: ThreatBolt) => {
    for (const { handler } of this.mounted.values())
      if (handler.intercept?.(this.ctx, bolt)) {
        this.ctx.signal('intercept', bolt);
        this.ctx.observe?.emit('intercept', bolt.ownerId ?? 'bolt', {
          kind: 'action',
          result: 'accepted',
        });
        return true;
      }
    return false;
  };
  intents() {
    const { ctx } = this;
    for (const unit of ctx.units) {
      if (unit.hp <= 0 || !isExpansionId(unit.kind)) continue;
      if (!this.actors.has(unit.id)) this.actors.set(unit.id, this.create(unit.kind, unit));
    }
    for (const { handler, frame } of this.actors.values()) {
      const actor = frame.actor!;
      if (actor.hp <= 0 && !this.pending(actor)) {
        this.dismiss(actor);
        continue;
      }
      frame.input = this.input;
      frame.selected = true;
      handler.intent?.(ctx, frame);
    }
  }
  wreck(unit: Enemy, source: string) {
    for (const { handler } of this.mounted.values()) handler.wreck?.(this.ctx, unit, source);
    const actor = this.actors.get(unit.id);
    actor?.handler.wreck?.(this.ctx, unit, source);
    this.ctx.release(unit.id);
    if (!this.pending(unit)) this.dismiss(unit);
  }
  /** True while a dispatched hostile still owns an active attack or device. */
  get engaged() {
    return this.actors.size > 0;
  }
  private pending(actor: Enemy) {
    const state = this.ctx.statuses.get(actor.id);
    return (
      (actor.hp > 0 && actor.kind[0] === 'A' && state?.attacking && state.phase !== 'recovery') ||
      this.ctx.devices.some((d) => d.owner === actor.id)
    );
  }
  dismiss(unit: Enemy) {
    this.actors.get(unit.id)?.handler.endWave?.(this.ctx);
    this.actors.delete(unit.id);
    this.ctx.statuses.delete(unit.id);
  }
  settle() {
    this.run('settle');
    const { devices } = this.ctx;
    let keep = 0;
    for (const device of devices) if (device.hp > 0 && --device.remaining > 0) devices[keep++] = device;
    devices.length = keep;
    for (const [id, { frame }] of this.actors) {
      const actor = frame.actor;
      if (!actor) {
        this.actors.delete(id);
        continue;
      }
      if (actor.hp <= 0 && !this.pending(actor)) this.dismiss(actor);
    }
  }
  clear() {
    for (const { handler } of this.mounted.values()) handler.endWave?.(this.ctx);
    for (const { handler } of this.actors.values()) handler.endWave?.(this.ctx);
    this.actors.clear();
    this.ctx.devices.length = 0;
    this.ctx.statuses.clear();
  }
}
