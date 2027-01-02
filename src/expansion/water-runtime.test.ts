import { expect, test } from 'bun:test';
import { scriptedInput } from '../polygon/controllers';
import { fixture } from '../polygon/fixtures';
import { TrialSession } from '../polygon/session';
import { WATER_IDS, type WaterId } from './ids';

function range(id: WaterId) {
  const spec = fixture('F1');
  spec.pair.slots = [id, 'narrow'];
  return new TrialSession(spec);
}

test.each(WATER_IDS)('%s delays the dry trickle through a swap and cooldown', (id) => {
  const s = range(id);
  const { player, rules, enemies } = s.game;
  const { cost, interval, bubbles } = rules.mechanic[id] as {
    cost: number;
    interval: number;
    bubbles?: number;
  };
  // Hydrogenic charges per bubble, so one full emission costs bubbles × bubble price.
  const emission = id === 'W06' ? cost * Math.max(1, Math.round(bubbles ?? 1)) : cost;
  const input = scriptedInput(s);
  player.water = emission;
  s.advance(input);
  expect(player.water).toBe(0);
  expect(s.action({ kind: 'swap', slot: 1 })).toBeTrue();
  s.advance({ ...input, spray: false });
  expect(s.action({ kind: 'swap', slot: 0 })).toBeTrue();
  for (let tick = s.combatTick; tick < interval; tick++) {
    s.advance(input);
    expect(player.streamLanes).toHaveLength(0);
  }
  player.water = emission / 2;
  const hp = enemies[0].hp;
  for (let i = 0; i < 20; i++) s.advance(input);
  expect(player.streamLanes).toHaveLength(1);
  expect(enemies[0].hp).toBeLessThan(hp);
  expect(player.water).toBe(emission / 2);
  expect(s.game.liters).toBe(emission);
});

test('a paid Loom shot landing after a swap earns Cross Thread with the next Needle hit', () => {
  const session = range('W01');
  const { game } = session;
  game.survivors.gear.G02 = 1;
  const input = scriptedInput(session);
  session.advance(input);
  session.action({ kind: 'swap', slot: 1 });
  for (let i = 0; i < 12; i++) session.advance(input);
  expect(game.effects.filter((e) => e.source === 'G02')).toHaveLength(1);
});
