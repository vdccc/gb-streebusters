import {
  HAMMER_INTERVAL,
  HAMMER_MODS,
  isWater,
  MUTATORS,
  NOZZLES,
  rotorAngles,
  rotorOffset,
  type Mutator,
  type NozzleId,
} from './nozzles';
import {
  barrier,
  bot,
  circle,
  cue,
  hit,
  line,
  mech,
  move,
  note,
  place,
  solid,
  sprinkler,
  tap,
  tank,
  trace,
} from './art-plate';
import { t } from './i18n';
import type { ModId, WaterId } from './expansion/ids';

// Both gauge slots and the swap control leave the first 12 units for the ferrule.
const jets: Record<NozzleId, string> = {
  narrow: 'M12 12H34',
  triple: 'M12 10L32 4M12 12H34M12 14L32 20',
  wide: 'M12 10L26 2M12 11L30 7M12 12H31M12 13L30 17M12 14L26 22',
  rotary: 'M12 11Q16 15 19 10T26 13T34 3M12 13Q16 9 19 14T26 11T34 21',
  hammer: 'M12 9H19M12 12H19M12 15H19M24 9H30M24 12H30M24 15H30',
  conductor: 'M12 12H21L27 5H34M21 12L27 19H34M29 2V8M29 16V22',
  W01: 'M12 12H23M23 3V21M30 3V21',
  W02: 'M12 12H31M17 7V17M24 5V19M31 3V21',
  W03: 'M12 12H17M18 12A6 6 0 1 0 30 12A6 6 0 1 0 18 12M31 6L34 4M31 18L34 20',
  W04: 'M12 12H25M25 2V22M21 6L25 2L29 6M21 18L25 22L29 18',
  W05: 'M12 7H27A5 5 0 0 1 27 17H15L19 13M15 17L19 21',
  W06: 'M12 12H19M19 7H27V17H19ZM23 3V5M23 19V21M30 8L34 5M30 16L34 19',
  W07: 'M12 17L21 8H34M18 4H34',
  W08: 'M12 17H22V8H34M18 20H26M18 10V6H25V10Z',
  W09: 'M12 12H20M20 3V21M24 3V21M25 12H34L30 8M34 12L30 16',
  W10: 'M12 7H34M12 17H34M15 12H18M23 12H26M31 12H34',
  W11: 'M12 12L28 4V20ZM25 4H31M25 20H31',
  W12: 'M12 8H32M16 17Q21 5 26 17A5 5 0 0 1 16 17M19 13H23',
};

const modJets: Record<Exclude<Mutator, 'standard' | 'saver' | 'bank'>, string> = {
  quad: 'M12 12H16M25 2h1M25 22h1M34 12h1',
  octo: 'M12 12H16M18 5h1M25 2h1M32 5h1M34 12h1M32 19h1M25 22h1M18 19h1',
  gau: 'M12 9H16M20 9H24M28 9H32M16 15H20M24 15H28',
  railgun: 'M12 12H35M16 7L20 12L16 17M25 7L29 12L25 17',
  M01: 'M12 12H20M24 12H33M17 6V18M29 6V18',
  M02: 'M12 7L22 12L12 17M22 12H34M28 6V3M28 18V21',
  M03: 'M12 12H26L22 8M26 12L22 16M30 3L27 9L33 13L29 21',
  M04: 'M12 10L18 4L34 20M12 12H34M12 14L18 20L34 4',
  M05: 'M12 12H34M13 8L18 6M25 4L30 2M13 16L18 18M25 20L30 22',
  M07: 'M12 11L31 3V9L27 6M12 13L31 21V15L27 18M12 12H34',
  M08: 'M12 10L34 2M12 11L25 8M12 12H25M12 13L25 16M12 14L34 22',
  M09: 'M12 10L30 5M12 12H25V8M25 12V16M12 14L30 19',
  M10: 'M12 6Q24 17 34 3M12 18Q24 7 34 21M21 8V16M25 8V16',
  M11: 'M12 12Q18 2 24 6T34 10M12 12Q18 22 24 18T34 14M20 10V14M25 10V14',
  M12: 'M12 12Q23 0 32 7L27 8M32 7L31 2M34 12Q23 24 14 17L19 16M14 17L15 22',
  M13: 'M13 7H20V17H13ZM26 7H33V17H26Z',
  M14: 'M12 12H23M23 9V15M27 8L32 3M27 16L32 21M28 12H34',
  M16: 'M12 12H21L28 4H34M21 12H34M21 12L28 20H34',
  M17: 'M12 12H18L22 6V18L27 12H34M33 8V16',
  M18: 'M12 12H20L23 7V16M27 7L34 17M27 17L34 7',
  M19: 'M12 12H34L30 8M34 12L30 16M18 12L15 5H12M18 12L15 19H12',
  M20: 'M12 12H34M12 7Q21 2 32 5M12 17Q21 22 32 19',
  M21: 'M12 7H22M12 17H22M25 6L30 12L25 18M30 6L35 12L30 18',
  M22: 'M12 12H22M22 6A6 6 0 1 0 22 18A6 6 0 1 0 22 6',
  M23: 'M12 12L32 4M12 12H34M12 12L32 20M22 8V16',
  M24: 'M12 11H34V13H12ZM12 9V15M28 9V15',
  M25: 'M12 12H20M19 9A3 3 0 1 1 19 15M25 6A6 6 0 1 1 25 18',
  M26: 'M12 12H20M20 12L30 5M20 12H34M20 12L30 19M25 8L29 5M25 16L29 19',
  M27: 'M12 12H18M22 4A8 8 0 1 0 22 20A8 8 0 1 0 22 4M18 12L22 12M28 8L22 12M28 16L22 12',
  M28: 'M12 12H16M22 6A6 6 0 1 0 22 18A6 6 0 1 0 22 6M29 3V7M29 17V21M33 12H29',
  M29: 'M12 12H19M24 7A5 5 0 1 0 24 17M30 8L33 6M30 16L33 18M28 12H33',
  M30: 'M12 12H18M22 12H34M18 12L28 4M18 12L28 20M24 12A4 4 0 1 0 32 12A4 4 0 1 0 24 12',
};

export function jetPath(id: NozzleId, modifier: Mutator = 'standard') {
  if (modifier === 'standard' || modifier === 'saver' || modifier === 'bank') return jets[id];
  return modJets[modifier];
}

// Side elevation, ending at the outlet at (0,0). The common coupling stays put as heads change.
const heads: Record<NozzleId, string> = {
  narrow: 'M-14-6L-5-3H0V3H-5L-14 6Z',
  triple: 'M-14-7L-1-10V-6L-8-3H0V3H-8L-1 6V10L-14 7Z',
  wide: 'M-14-5L-2-12H0V12H-2L-14 5ZM-6-4V4',
  rotary: 'M-14-8H-3L0-5V-2H-9V2H0V6L-3 8H-14ZM-8-9V9',
  hammer: 'M-14-10H-4V-7H0V7H-4V10H-14ZM-9-10V10',
  conductor: 'M-14-6L-8-10H0V-6H-6V6H0V10H-8L-14 6ZM-4-10V-6M-4 6V10',
  W01: 'M-14-9H-3V-3H0V3H-3V9H-14ZM-10-6H-6M-10 6H-6',
  W02: 'M-14-4H0V4H-14ZM-12-10V10M-8-10V10M-4-10V10',
  W03: 'M-14-10H-3V-5H0V5H-3V10H-14ZM-8-10V10',
  W04: 'M-14-4H-9V-11H-4V-4H0V4H-4V11H-9V4H-14Z',
  W05: 'M-14-9H-3V-5H-10V-2H0V4H-14Z',
  W06: 'M-14-5Q-10-14-4-6L0-4V4L-4 6Q-10 12-14 5ZM-12-10H-6',
  W07: 'M-14-8H-2V-4H0V3H-14ZM-11-8V-12M-4-8V-12',
  W08: 'M-14-4H-10V-11H-5V-4H0V4H-14ZM-14-11H-1',
  W09: 'M-14-6H-7V-11H-3V-3H0V3H-3V11H-7V6H-14Z',
  W10: 'M-14-4H0V4H-14ZM-12 4V9H0V4',
  W11: 'M-14-4H-10L-13-11L-3-4H0V4H-3L-13 11L-10 4H-14Z',
  W12: 'M-14-7H-4V-4H0V4H-4V7H-14ZM-14-10H-4M-14 10H-4',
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
  if (isWater(id)) return cast(id);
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

function rotorPlate(modifier: Mutator) {
  const holes = rotorAngles(modifier)
    .map((angle) => `M${(10 * Math.cos(angle)).toFixed(2)} ${(10 * Math.sin(angle)).toFixed(2)}h.2`)
    .join('');
  return {
    mark: `<circle cx="16" cy="16" r="4"/><path transform="translate(16 16)" stroke-width="5" d="${holes}"/>`,
    demo: () => place(40, 42, tornado(modifier) + nozzle('rotary')),
  };
}

function tornado(modifier: Mutator = 'standard') {
  const reach = 7.6 * NOZZLES.rotary.reach;
  const angles = rotorAngles(modifier);
  let strands = '';
  let face = '';
  for (const phase of angles) {
    const lip = Math.cos(phase) * 4;
    let path = `M0 ${lip.toFixed(1)}`;
    for (let i = 1; i <= 48; i++) {
      const t = i / 48;
      const y = lip * (1 - t) + rotorOffset(t * reach, phase) * 7;
      path += `L${(t * 54).toFixed(1)} ${y.toFixed(1)}`;
    }
    const ink = phase === 0 ? 'ready' : 'water';
    strands += trace(path, ink, angles.length === 2 ? 3 : 1.4, 0, 810);
    face += `<g transform="rotate(${(phase * 180) / Math.PI})">${line('M7-5Q15-4 16 1', ink, 4)}</g>`;
  }
  const dial = circle(0, 0, 20, 'secondary') + cue('orbit', face, 0, 1250);
  return strands + place(78, 0, dial) + note(78, 4, String(angles.length), 'reading');
}

function hammer() {
  const reach = NOZZLES.hammer.reach * 60;
  const jet = `M1-4L${reach}-7v14L1 4Z`;
  let head = nozzle('hammer') + solid(jet, 'water') + line(`M5 0H${reach - 5}`, 'reading', 3);
  let beats = '';
  const interval = HAMMER_INTERVAL * 1000;
  for (let i = 0; i < 3; i++) {
    const start = i * interval;
    head = move(5, 0, head, start, interval);
    beats += cue('impact', line(`M${22 + i * 25} 24h13`, 'water', 4), start, interval);
  }
  return (
    head +
    move(-22, 0, bot(reach + 31, 0, 1.12), 160, 890) +
    trace(`M${reach} 0h15l-5-5m5 5l-5 5`, 'ready', 2.5, 200) +
    hit(reach, 0) +
    trace('M6 24H-30L-25 19M-30 24L-25 29', 'ready', 2.5, 0, 440) +
    note(-12, -20, t('1.5 m/s', '1,5 м/с')) +
    beats
  );
}

export function soakedBot(x: number, y: number, start: number) {
  const wet = bot(x, y, 0.64, 'water') + line(`M${x - 6} ${y - 10}h12`, 'water', 1.8);
  return bot(x, y, 0.64) + cue('rise', wet, start, 120);
}

export function splashArc(x: number, y: number, distance: number, start: number) {
  const peak = y - 10 - distance * 0.26;
  const path = `M${x + 5} ${y - 3}Q${x + distance / 2} ${peak} ${x + distance - 5} ${y - 4}`;
  return trace(path, 'water', 1.4, start, 110 + distance * 4);
}

export function conductorChain(charged: boolean) {
  const ink = charged ? 'hazard' : 'ready';
  let chain =
    place(22, 54, nozzle('conductor'), 0.8) +
    trace('M22 54H36', 'water', 3, 680, 210) +
    hit(36, 54, ink, 890, 0.55);
  for (let hop = 0; hop < 4; hop++) {
    const x = 42 + 22 * hop;
    const start = 890 + hop * 95;
    const damage = String((hop < 2 ? 12 : 12 - hop * 3) + (charged ? 3 : 0));
    if (hop) chain += trace(`M${x - 16} 54l5-4v8l5-4`, ink, 2.2, start - 95, 95);
    chain += soakedBot(x, 54, 390 + hop * 80) + cue('impact', note(x, 78, damage, ink), start, 230);
  }
  return chain;
}

function fanSwap() {
  return (
    place(22, 19, nozzle('wide'), 0.8) +
    trace('M22 19L40 8M22 19H36M22 19L40 30', 'water', 2, 0, 245) +
    soakedBot(42, 19, 245) +
    splashArc(42, 19, 22, 245) +
    splashArc(42, 19, 44, 265) +
    splashArc(42, 19, 66, 285) +
    soakedBot(64, 19, 443) +
    soakedBot(86, 19, 551) +
    soakedBot(108, 19, 659) +
    trace('M9 30V42L5 38M9 42L13 38M20 42V30L16 34M20 30L24 34', 'reading', 2, 465, 215) +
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

function cast(id: WaterId) {
  const launch = trace('M0 0H43', 'water', 3, 0, 320);
  switch (id) {
    case 'W01':
      return (
        launch +
        cue('rise', solid('M38-30H50V30H38Z', 'water'), 320, 260) +
        Array.from({ length: 7 }, (_, i) =>
          cue('expand', circle(i % 2 ? 40 : 47, i * 9 - 27, 5, 'reading', 3), 320 + i * 48, 200),
        ).join('') +
        bot(63, 0, 0.9) +
        hit(53, 0, 'ready', 320)
      );
    case 'W02':
      return (
        trace('M0 0H82', 'water', 5) +
        [22, 49, 76]
          .map((x, i) => trace(`M${x} -18v36m-8-8 8 8 8-8`, 'ready', 5, 160 + i * 190, 220))
          .join('') +
        move(0, -26, bot(76, 26, 0.7), 640, 280)
      );
    case 'W03':
      return (
        trace('M0-9H42M0 9H42', 'secondary', 2, 0, 430) +
        move(-38, 0, circle(52, 0, 19, 'water', 7) + circle(52, 0, 10, 'reading', 3), 0, 440) +
        move(-12, 0, bot(92, 0, 0.9), 440, 300) +
        hit(73, 0, 'ready', 430)
      );
    case 'W04':
      return (
        launch +
        bot(54, -28, 0.7) +
        bot(54, 28, 0.7) +
        cue('expand', solid('M43-10L53 0 43 10 33 0Z', 'ready'), 240, 200) +
        trace('M43-6V-28M43 6V28', 'water', 5, 440, 340) +
        hit(43, -28, 'reading', 720, 0.6) +
        hit(43, 28, 'reading', 720, 0.6)
      );
    case 'W05':
      return (
        bot(36, 0, 0.7) +
        bot(72, 0, 0.7) +
        trace('M0-4H74Q91 0 74 7H3L9 12M3 7L9 2', 'water', 3, 0, 1100) +
        hit(72, 0)
      );
    case 'W06':
      return (
        launch +
        soakedBot(48, 0, 330) +
        cue('expand', circle(48, 0, 28, 'water'), 410, 540) +
        soakedBot(65, -17, 790) +
        soakedBot(60, 21, 790)
      );
    case 'W07':
      return (
        barrier(48, -23, 1.1) + trace('M0 0L32-10H76', 'water', 4) + bot(85, -10, 0.8) + hit(75, -10)
      );
    case 'W08':
      return (
        trace('M0 0L36 16', 'secondary', 2, 0, 340) +
        cue('rise', sprinkler(36, 16), 280, 170) +
        trace('M46 3H78', 'water', 4, 440, 380) +
        bot(87, 3, 0.8) +
        hit(77, 3, 'ready', 820)
      );
    case 'W09':
      return (
        launch +
        trace('M43-27V27', 'water', 5, 310, 220) +
        trace('M85-14H47', 'damage', 2, 380, 270) +
        hit(47, -14, 'ready', 610) +
        trace('M43 0H90L84 6M90 0L84-6', 'ready', 4, 680, 320)
      );
    case 'W10':
      return (
        cue('load', solid('M0-9H94V9H0Z', 'water'), 0, 550) +
        trace('M7 0H23M35 0H51M63 0H79', 'deep', 2) +
        bot(88, 0, 0.7) +
        hit(77, 0, 'ready', 450) +
        move(-55, 0, mech(74, 0, 0.8), 510, 600)
      );
    case 'W11':
      return (
        bot(55, -25, 0.7) +
        bot(55, 25, 0.7) +
        trace('M0 0L49-22M0 0L49 22', 'water', 2) +
        trace('M55-17V17', 'ready', 3, 600, 250) +
        move(30, 0, bot(55, 0, 0.75), 690, 410) +
        hit(55, 0, 'ready', 1040)
      );
    case 'W12':
      return (
        trace('M0 0H74') +
        bot(84, 0) +
        hit(73, 0) +
        move(46, 0, place(23, 16, tank(0, 0, 9), 0.48), 620, 550) +
        note(56, 30, t('≤4 L', '≤4 л'))
      );
  }
}

function mod(id: ModId, base: NozzleId, demo: () => string) {
  return {
    mark: `<path transform="translate(-10 2) scale(1.13)" d="${modJets[id]}"/>`,
    demo: () => place(36, 42, nozzle(base), 0.88) + demo(),
  };
}

function fork(count: number) {
  let art = trace('M37 42H66', 'water', 3, 0, 270) + soakedBot(73, 42, 270);
  for (let i = 0; i < count; i++) {
    const y = 16 + (i * 52) / (count - 1);
    art +=
      soakedBot(117, y, 130) +
      trace(`M80 42L93 ${y}l5 4 9-4`, 'ready', 2.5, 340, 330) +
      hit(110, y, 'ready', 670, 0.6);
  }
  return art;
}

const modArt = {
  'mutator:M01': mod(
    'M01',
    'narrow',
    () =>
      bot(76, 42, 0.8) +
      bot(116, 42, 0.8) +
      trace('M37 42H123', 'water', 3, 0, 400) +
      hit(76, 42, 'ready', 200) +
      hit(116, 42, 'ready', 400) +
      trace('M38 66H68M82 66H112', 'water', 4, 100, 650),
  ),
  'mutator:M02': mod(
    'M02',
    'narrow',
    () =>
      bot(115, 42) +
      trace('M37 37L105 42L37 47', 'water', 2) +
      cue('expand', circle(115, 42, 16, 'ready'), 460, 330) +
      trace('M115 20V28M115 56V64M93 42H101M129 42H137', 'reading', 2, 610),
  ),
  'mutator:M03': mod(
    'M03',
    'narrow',
    () =>
      trace('M37 42H82') +
      barrier(97, 42) +
      trace('M98 31L94 40L101 44L96 50', 'damage', 3, 510, 190) +
      hit(78, 42),
  ),
  'mutator:M04': mod(
    'M04',
    'triple',
    () => trace('M37 42H127M37 39L64 22L123 62M37 45L64 62L123 22') + sensor(127, 42, 0.75, 610),
  ),
  'mutator:M05': mod('M05', 'triple', () =>
    [15, 42, 69]
      .map(
        (y, i) =>
          trace(`M37 42L115 ${y}`, 'water', 3, i * 310, 260) + sensor(116, y, 0.65, i * 310 + 260),
      )
      .join(''),
  ),
  'mutator:M07': mod(
    'M07',
    'wide',
    () =>
      trace('M37 42L112 13M37 42L112 71M37 42H112') +
      move(0, -18, bot(105, 33, 0.65), 480, 410) +
      move(0, 18, bot(105, 51, 0.65), 480, 410) +
      trace('M123 12V34L118 29M123 72V50L118 55', 'ready', 2, 540),
  ),
  'mutator:M08': mod(
    'M08',
    'wide',
    () =>
      trace('M37 42L121 14M37 42L121 70') +
      soakedBot(127, 14, 610) +
      soakedBot(127, 70, 610) +
      trace('M37 42L92 34M37 42H92M37 42L92 50', 'reading', 2) +
      hit(94, 42),
  ),
  'mutator:M09': mod(
    'M09',
    'wide',
    () =>
      solid('M70 35H85V50H70Z', 'damage') +
      trace('M37 42L111 21M37 42L111 63M37 42H70') +
      cue('load', solid('M70 35H85V50H70Z', 'water'), 460, 460) +
      trace('M85 42H125', 'ready', 3, 920, 240),
  ),
  'mutator:M10': mod(
    'M10',
    'rotary',
    () =>
      trace('M37 39Q51 11 67 41T94 42T133 16M37 45Q51 73 67 43T94 42T133 68') +
      line('M68 28H94M68 56H94', 'ready'),
  ),
  'mutator:M11': mod(
    'M11',
    'rotary',
    () =>
      trace('M37 42Q57 3 81 20T112 42M37 42Q57 81 81 64T112 42') +
      cue('impact', line('M74 36V48M81 36V48', 'ready', 4), 350, 340) +
      sensor(82, 20, 0.62, 360) +
      sensor(82, 64, 0.62, 360),
  ),
  'mutator:M12': mod(
    'M12',
    'rotary',
    () =>
      trace('M37 42Q73 0 112 22L102 25M112 22L108 12') +
      trace('M112 62Q73 84 37 42L47 43M37 42L40 52', 'ready', 3, 450) +
      move(-25, 0, mech(84, 42, 0.7), 200),
  ),
  'mutator:M13': mod(
    'M13',
    'hammer',
    () =>
      bot(126, 42) +
      [0, 1]
        .map(
          (i) =>
            move(-24, 0, line(`M${57 + i * 40} 42h17`, 'water', 9), i * 280, 270) +
            hit(115, 42, 'ready', 270 + i * 280),
        )
        .join(''),
  ),
  'mutator:M14': mod(
    'M14',
    'hammer',
    () => fork(2) + cue('expand', circle(86, 42, 33, 'water'), 260, 490),
  ),
  'mutator:M16': mod('M16', 'conductor', () => fork(3)),
  'mutator:M17': mod(
    'M17',
    'conductor',
    () =>
      trace('M37 42H57') +
      soakedBot(62, 42, 220) +
      soakedBot(84, 63, 230) +
      soakedBot(127, 42, 290) +
      trace('M69 42H83L92 33V51L101 42H120', 'ready', 3, 400, 330) +
      hit(119, 42, 'ready', 730),
  ),
  'mutator:M18': mod(
    'M18',
    'conductor',
    () =>
      trace('M37 42H69') +
      soakedBot(75, 42, 310) +
      trace('M134 27H103', 'damage', 4, 110, 440) +
      trace('M81 42L91 31V39L103 27', 'ready', 3, 470, 180) +
      hit(104, 27, 'reading', 660),
  ),
  'mutator:M19': mod(
    'M19',
    'narrow',
    () =>
      trace('M16 49L9 64H26M29 49L39 64H47', 'ready', 3, 0, 320) +
      trace('M37 42H92', 'water', 3, 0, 330) +
      trace('M92 42H122', 'ready', 3, 510, 300) +
      sensor(122, 42, 0.9, 820),
  ),
  'mutator:M20': mod(
    'M20',
    'narrow',
    () =>
      tap(21, 14, 0.55) +
      trace('M29 14L47 14V42', 'ready', 2, 0, 340) +
      cue('load', solid('M47 31H128V53H47Z', 'water'), 330, 560) +
      trace('M37 42H128', 'reading', 2, 330) +
      note(78, 72, t('40 L', '40 л')),
  ),
  'mutator:M21': mod(
    'M21',
    'narrow',
    () =>
      bot(79, 24, 0.75) +
      bot(117, 40, 0.75) +
      trace('M37 42L71 24M37 42L109 40') +
      hit(71, 24, 'ready', 270, 0.65) +
      hit(109, 40, 'ready', 590, 0.65) +
      move(-44, 0, mech(98, 66, 0.72), 600, 480) +
      trace('M113 61L120 66L113 71M123 61L130 66L123 71', 'ready', 2, 760, 360),
  ),
  'mutator:M22': mod(
    'M22',
    'W01',
    () =>
      trace('M37 42H92', 'water', 3, 0, 280) +
      cue('expand', circle(100, 42, 26, 'water', 3), 280, 520) +
      bot(100, 42, 0.8) +
      bot(117, 30, 0.6) +
      bot(83, 54, 0.6) +
      hit(92, 42, 'ready', 300),
  ),
  'mutator:M23': mod(
    'M23',
    'W01',
    () =>
      trace('M37 42H92', 'water', 3, 0, 280) +
      cue('expand', line('M92 42L128 18Q136 42 128 66Z', 'water', 2, 'water'), 280, 520) +
      bot(118, 28, 0.62) +
      bot(118, 56, 0.62) +
      soakedBot(128, 42, 500),
  ),
  'mutator:M24': mod(
    'M24',
    'W01',
    () =>
      trace('M37 42H88', 'water', 3, 0, 260) +
      cue('expand', line('M88 35H134V49H88Z', 'water', 2, 'water'), 260, 460) +
      bot(126, 42, 0.62) +
      hit(120, 42, 'ready', 560) +
      trace('M88 29V35M88 55V49', 'reading', 2, 300, 360),
  ),
  'mutator:M25': mod(
    'M25',
    'W01',
    () =>
      trace('M37 42H88', 'water', 2, 0, 260) +
      cue('expand', circle(98, 42, 9, 'water', 2), 280, 340) +
      cue('expand', circle(98, 42, 18, 'water', 2), 460, 420) +
      cue('expand', circle(98, 42, 28, 'reading', 2), 640, 460) +
      soakedBot(124, 42, 840) +
      note(62, 72, t('×0.5 → ×2', '×0,5 → ×2'), 'reading'),
  ),
  'mutator:M26': mod(
    'M26',
    'W04',
    () =>
      bot(92, 42, 0.7) +
      trace('M37 42H76', 'water', 3, 0, 280) +
      cue('expand', circle(92, 42, 13, 'water', 3), 260, 320) +
      trace(
        'M92 26V8M92 58V76M76 42H58M108 42H126M81 31L68 18M103 31L116 18M81 53L68 66M103 53L116 66',
        'ready',
        2.5,
        460,
        400,
      ) +
      hit(92, 42, 'ready', 500, 0.7),
  ),
  'mutator:M27': mod(
    'M27',
    'W04',
    () =>
      bot(96, 26, 0.62) +
      bot(120, 44, 0.62) +
      bot(92, 60, 0.62) +
      trace('M37 42H82', 'water', 3, 0, 260) +
      cue('expand', circle(100, 42, 32, 'reading', 2), 260, 420) +
      cue('expand', circle(100, 42, 10, 'damage', 4), 300, 520) +
      trace('M96 20L99 32M117 38L107 41M92 56L98 50', 'ready', 2.5, 420, 420) +
      hit(100, 42, 'damage', 620, 0.7),
  ),
  'mutator:M28': mod(
    'M28',
    'W05',
    () =>
      cue(
        'expand',
        circle(46, 42, 14, 'water', 2) +
          circle(46, 42, 25, 'water', 2) +
          circle(46, 42, 36, 'reading', 2),
        240,
        520,
      ) +
      trace('M60 42L68 38M46 28L50 20M32 42L24 46M46 56L42 64', 'ready', 3, 320, 500) +
      bot(112, 42, 0.72) +
      hit(98, 42, 'ready', 660, 0.7) +
      note(88, 74, t('3 rings', '3 кольца'), 'reading'),
  ),
  'mutator:M29': mod(
    'M29',
    'W06',
    () =>
      trace('M37 42H78', 'water', 2, 0, 280) +
      cue('expand', circle(62, 32, 6, 'water', 2), 260, 320) +
      cue('expand', circle(70, 52, 4, 'water', 2), 360, 320) +
      soakedBot(104, 42, 420) +
      cue('expand', solid('M104 30L112 42L104 54L96 42Z', 'hazard'), 500, 420) +
      trace('M114 32L120 26M115 52L121 58M94 32L88 26M93 52L87 58', 'damage', 2, 520, 380) +
      hit(104, 42, 'damage', 560, 0.75),
  ),
  'mutator:M30': mod(
    'M30',
    'W08',
    () =>
      trace('M37 42H58', 'secondary', 2, 0, 200) +
      cue('rise', sprinkler(76, 42, 0.8), 180, 280) +
      trace(
        'M76 42H112M76 42L94 73M76 42L58 73M76 42H40M76 42L58 11M76 42L94 11',
        'water',
        2.5,
        360,
        520,
      ) +
      bot(122, 42, 0.72) +
      hit(112, 42, 'ready', 740, 0.7),
  ),
};

export const fittingArt = {
  ...modArt,
  'nozzle:W01': fitting('W01'),
  'nozzle:W02': fitting('W02'),
  'nozzle:W03': fitting('W03'),
  'nozzle:W04': fitting('W04'),
  'nozzle:W05': fitting('W05'),
  'nozzle:W06': fitting('W06'),
  'nozzle:W07': fitting('W07'),
  'nozzle:W08': fitting('W08'),
  'nozzle:W09': fitting('W09'),
  'nozzle:W10': fitting('W10'),
  'nozzle:W11': fitting('W11'),
  'nozzle:W12': fitting('W12'),
  'nozzle:narrow': fitting('narrow'),
  'nozzle:triple': fitting('triple'),
  'nozzle:wide': fitting('wide'),
  'nozzle:rotary': fitting('rotary'),
  'mutator:quad': rotorPlate('quad'),
  'mutator:octo': rotorPlate('octo'),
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
      note(75, 73, t('4 → 18 /s', '4 → 18 /с'), 'reading'),
  },
  'mutator:railgun': {
    mark: '<path d="M2 16H30M9 8L15 16L9 24M19 8L25 16L19 24"/>',
    demo: () =>
      place(39, 42, nozzle('hammer')) +
      bot(74, 42, 0.86) +
      bot(109, 42, 0.86) +
      trace('M40 42H137', 'water', 3, 530, 150) +
      note(78, 73, `1 ${t('s', 'с')} · ${HAMMER_MODS.railgun.damage}`, 'reading'),
  },
  'mutator:saver': {
    mark: '<path d="M11 4Q4 14 4 19A7 7 0 1 0 18 19Q18 14 11 4ZM21 12H29M23 18H27"/>',
    demo: () => straight(true),
  },
};
