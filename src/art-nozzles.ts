import {
  BACKSTOP,
  HAMMER_MODS,
  MUTATORS,
  NOZZLES,
  rotorOffset,
  type Mutator,
  type NozzleId,
} from './nozzles';
import { bot, cue, hit, line, move, note, place, solid, trace } from './art-plate';

// Both gauge slots and the swap control leave the first 12 units for the ferrule.
const jets: Record<NozzleId, string> = {
  narrow: 'M12 12H34',
  triple: 'M12 10L32 4M12 12H34M12 14L32 20',
  wide: 'M12 10L26 2M12 11L30 7M12 12H31M12 13L30 17M12 14L26 22',
  rotary: 'M12 11Q16 15 19 10T26 13T34 3M12 13Q16 9 19 14T26 11T34 21',
  hammer: 'M12 9H19M12 12H19M12 15H19M24 9H30M24 12H30M24 15H30',
  conductor: 'M12 12H21L27 5H34M21 12L27 19H34M29 2V8M29 16V22',
};
const stoppedHammer = jets.hammer + 'M34 4V20';

export function jetPath(id: NozzleId, modifier: Mutator = 'standard') {
  if (modifier === 'gau') return 'M12 9H16M20 9H24M28 9H32M16 15H20M24 15H28';
  if (modifier === 'railgun') return 'M12 12H35M16 7L20 12L16 17M25 7L29 12L25 17';
  return id === 'hammer' && modifier === 'backstop' ? stoppedHammer : jets[id];
}

// Side elevation, ending at the outlet at (0,0). The common coupling stays put as heads change.
const heads: Record<NozzleId, string> = {
  narrow: 'M-14-6L-5-3H0V3H-5L-14 6Z',
  triple: 'M-14-7L-1-10V-6L-8-3H0V3H-8L-1 6V10L-14 7Z',
  wide: 'M-14-5L-2-12H0V12H-2L-14 5ZM-6-4V4',
  rotary: 'M-14-8H-3L0-5V-2H-9V2H0V6L-3 8H-14ZM-8-9V9',
  hammer: 'M-14-10H-4V-7H0V7H-4V10H-14ZM-9-10V10',
  conductor: 'M-14-6L-8-10H0V-6H-6V6H0V10H-8L-14 6ZM-4-10V-6M-4 6V10',
};

export function nozzle(id: NozzleId) {
  return (
    line('M-34-5H-22V5H-34M-29-5V5M-25-5V5', 'secondary', 2, 'line') +
    line(heads[id], 'reading', 2, 'inset') +
    line('M-21-9H-14V9H-21Z', 'water', 2, 'inset') +
    line('M-18-5V2', 'ready')
  );
}

function fittingMark(id: NozzleId) {
  const coupling = '<path d="M2 13H7V19H2M7 11H10V21H7Z"/>';
  return coupling + `<path transform="translate(0 6) scale(.84)" d="${jetPath(id)}"/>`;
}

function sensor(x: number, y: number, scale: number, impact: number) {
  return place(
    x,
    y,
    line('M0-6L4-10H10L14-6V6L10 10H4L0 6Z', 'secondary', 2, 'panel') +
      cue('impact', line('M4-3L8-7M4 3L10-3M6 7L10 3', 'ready', 2.5), impact, 450),
    scale,
  );
}

function stream(id: NozzleId) {
  if (id === 'rotary') return tornado();
  const fitting = NOZZLES[id];
  const length = fitting.reach * 60;
  const start = fitting.width * 6;
  const end = start + fitting.flare * length;
  let water = '';
  let targets = '';
  for (const angle of fitting.angles) {
    const degrees = (angle * 180) / Math.PI;
    const edge = `M0-${start}L${length}-${end}V${end}L0 ${start}Z`;
    water +=
      `<g transform="rotate(${degrees})">` +
      cue('load', solid(edge, 'water'), 0, 550) +
      trace(`M1 0H${length}`, 'reading', 1.6) +
      '</g>';
    const x = Math.cos(angle) * length;
    const y = Math.sin(angle) * length;
    const size = id === 'wide' ? 0.46 : id === 'narrow' ? 1.25 : 0.77;
    const impact = 570;
    targets += sensor(x, y, size, impact) + hit(x, y, 'ready', impact, size * 0.7);
  }
  return targets + water;
}

function tornado() {
  const reach = 7.6 * NOZZLES.rotary.reach;
  let strands = '';
  for (const sign of [-1, 1]) {
    let path = `M0 ${sign * 3}`;
    for (let i = 1; i <= 60; i++) {
      const t = i / 60;
      const y = sign * (3 * (1 - t) + rotorOffset(t * reach, 0) * 7);
      path += `L${(t * 74).toFixed(1)} ${y.toFixed(1)}`;
    }
    strands += trace(path, sign === 1 ? 'water' : 'ready', 3.3, 0, 810);
  }
  return (
    strands +
    sensor(77, -23, 0.72, 830) +
    sensor(77, 23, 0.72, 830) +
    hit(75, -23, 'water', 820, 0.5) +
    hit(75, 23, 'ready', 820, 0.5)
  );
}

function hammer() {
  const reach = NOZZLES.hammer.reach * 60;
  const jet = `M1-4L${reach}-7v14L1 4Z`;
  let head =
    nozzle('hammer') +
    cue('slug', solid(jet, 'water') + line(`M5 0H${reach - 5}`, 'reading', 3), 0, 1100);
  let beats = '';
  for (let i = 0; i < 3; i++) {
    const start = i * 480;
    head = move(5, 0, head, start, 160);
    beats += cue('impact', line(`M${22 + i * 25} 24h13`, 'water', 4), start, 160);
  }
  return (
    head +
    move(-22, 0, bot(reach + 31, 0, 1.12), 160, 890) +
    trace(`M${reach} 0h15l-5-5m5 5l-5 5`, 'ready', 2.5, 200) +
    hit(reach, 0) +
    trace('M6 24H-30L-25 19M-30 24L-25 29', 'ready', 2.5, 0, 440) +
    note(-12, -20, '1.5 m/s') +
    beats
  );
}

function soakedBot(x: number, y: number, start: number) {
  const film = line('M-6 2Q-3-1 0 2T6 2M-5 6H5', 'water', 2);
  return bot(x, y, 0.64) + place(x, y, cue('rise', film, start, 160), 0.75);
}

// The same second pass follows the Fan sweep and the charged Counterjet catch.
export function conductorChain(charged: boolean) {
  const ink = charged ? 'hazard' : 'ready';
  let chain =
    place(33, 54, nozzle('conductor'), 0.8) +
    trace('M33 54H51', 'water', 3, 560, 210) +
    soakedBot(57, 54, 350);
  for (let hop = 0; hop < 3; hop++) {
    const x = 82 + 25 * hop;
    const start = 770 + hop * 155;
    const damage = (charged ? 12 : 9) - 3 * hop;
    chain +=
      soakedBot(x, 54, 350) +
      trace(`M${x - 18} 54l5-4v8l6-4`, ink, 2.2, start, 155) +
      cue('impact', note(x, 77, String(damage), ink), start + 140, 230);
  }
  return chain;
}

function fanSwap() {
  return (
    place(33, 19, nozzle('wide'), 0.8) +
    trace('M34 19L47 12M34 19L97 10M34 19H118M34 19L84 29M34 19L61 33', 'water', 2, 0, 330) +
    soakedBot(53, 10, 275) +
    soakedBot(103, 10, 315) +
    soakedBot(124, 19, 335) +
    soakedBot(90, 30, 300) +
    trace('M14 30V42L10 38M14 42L18 38M25 42V30L21 34M25 30L29 34', 'reading', 2, 345, 215) +
    conductorChain(false)
  );
}

function fitting(id: NozzleId) {
  return {
    mark: fittingMark(id),
    demo: () => place(40, 42, id === 'hammer' ? hammer() : stream(id) + nozzle(id)),
  };
}

function straight(saver: boolean) {
  const mod = saver ? MUTATORS.saver : MUTATORS.standard;
  const push = 30 * mod.push;
  return (
    place(40, 40, nozzle('narrow')) +
    trace('M41 40H87', 'water', 4) +
    trace(`M86 40h${push}l-5-5m5 5l-5 5`, 'ready', 2.5, 370) +
    move(-push, 0, bot(98 + push, 40), 370, 630) +
    hit(85, 40) +
    line('M86 57H116M116 54V60', 'secondary', 1.5) +
    line(`M86 57h${push}`, 'ready', 3) +
    line('M9 62H59', 'line', 6) +
    line(`M9 62h${50 * mod.consumption}`, 'water', 5) +
    note(34, 76, `${100 * mod.consumption}%`, 'water') +
    note(101, 76, `${100 * mod.push}%`)
  );
}

function rebound() {
  return (
    line('M49 10H102V19H49ZM54 19L63 10M68 19L77 10M82 19L91 10', 'secondary', 2, 'inset') +
    place(36, 45, `<g transform="rotate(-34)">${nozzle('narrow')}</g>`) +
    trace('M36 45L75 19L114 45', 'water', 4, 0, 820) +
    hit(75, 21, 'reading', 370, 0.6) +
    bot(124, 51) +
    hit(113, 45, 'ready', 780)
  );
}

function backstop() {
  const wall = 'M118 9H132V75H118ZM118 27L132 13M118 48L132 34M118 69L132 55';
  return (
    place(39, 42, nozzle('hammer')) +
    line(wall, 'secondary', 2, 'line') +
    trace('M98 20H118M98 16V24M118 16V24', 'reading', 2, 0, 250) +
    note(90, 12, `≤${BACKSTOP.distance} m`, 'reading') +
    cue('slug', solid('M40 36H89V48H40Z', 'water'), 245, 900) +
    move(-8, 0, bot(106, 42, 1.1), 300, 360) +
    hit(115, 42, 'hazard', 520) +
    cue('impact', note(81, 74, `+${Math.round((BACKSTOP.damage - 1) * 100)}%`, 'hazard'), 520, 390)
  );
}

export const fittingArt = {
  'nozzle:narrow': fitting('narrow'),
  'nozzle:triple': fitting('triple'),
  'nozzle:wide': fitting('wide'),
  'nozzle:rotary': fitting('rotary'),
  'nozzle:hammer': fitting('hammer'),
  'nozzle:conductor': { mark: fittingMark('conductor'), demo: fanSwap },
  'mutator:standard': {
    mark: '<path d="M4 11V21M9 11V21M9 16H28M22 10L28 16L22 22"/>',
    demo: () => straight(false),
  },
  'mutator:bank': {
    mark: '<path d="M5 5H27M4 25L16 9L28 25H20M28 25V17"/>',
    demo: rebound,
  },
  'mutator:gau': {
    mark: '<path d="M3 11H10M14 11H20M24 11H29M7 21H14M18 21H25"/>',
    demo: () =>
      place(39, 42, nozzle('hammer')) +
      bot(121, 42, 1) +
      trace('M42 42H52M65 42H75M85 42H94M100 42H110', 'water', 5, 0, 490) +
      note(75, 73, '4 → 18 /s', 'reading'),
  },
  'mutator:railgun': {
    mark: '<path d="M2 16H30M9 8L15 16L9 24M19 8L25 16L19 24"/>',
    demo: () =>
      place(39, 42, nozzle('hammer')) +
      bot(74, 42, 0.86) +
      bot(109, 42, 0.86) +
      trace('M40 42H137', 'water', 3, 530, 150) +
      note(78, 73, `1 s · ${HAMMER_MODS.railgun.damage}`, 'reading'),
  },
  'mutator:backstop': {
    mark: '<path d="M3 11H10V21H3ZM13 16H24M18 10L24 16L18 22M28 5V27"/>',
    demo: backstop,
  },
  'mutator:saver': {
    mark: '<path d="M11 4Q4 14 4 19A7 7 0 1 0 18 19Q18 14 11 4ZM21 12H29M23 18H27"/>',
    demo: () => straight(true),
  },
};
