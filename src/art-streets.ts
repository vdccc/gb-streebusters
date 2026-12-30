import {
  barrier,
  circle,
  cue,
  hit,
  line,
  mech,
  move,
  place,
  plate,
  solid,
  sprinkler,
  trace,
  type Ink,
} from './art-plate';
import type { District, EnemyKind } from './model';
import { threatPattern } from './threats';
import type { MachineId } from './expansion/ids';

// The civic bays share their two-storey, five-window frontage. Roof pitch, shutters,
// pediments and snow caps mirror the district geometry rather than a generic house.
function frontage(district: District, east: boolean) {
  const trim: Ink = east ? 'hazard' : 'water';
  const roofY = district === 'europe' ? 12 : 20;
  const peak = roofY - (east ? 5 : 0);
  let roof =
    line(`M31 30L66 ${peak}H82L111 30Z`, trim, 2, 'inset') +
    line(`M42 25V${peak - 2}H49V20`, 'secondary', 2, 'panel');
  if (district === 'europe') {
    roof += line(`M52 30L71 ${peak + 3}L90 30ZM67 25H75`, 'reading', 2, 'panel');
  }
  if (district === 'canada') {
    const vent = east ? 'M83 25V15H98V25M86 20H95' : 'M41 25V14H54V25M45 18H50';
    roof =
      line(vent, 'secondary', 2, 'inset') +
      line('M31 30V23L37 21H69L74 23H104L111 25V30Z', 'reading', 2, 'line');
  }
  if (district === 'exchange') {
    roof = line('M32 30V19L54 11V22L78 11V22L103 11V30ZM40 26H47M65 26H72M88 26H95', trim, 2, 'panel');
  }
  if (district === 'spillway') {
    roof =
      line('M31 30L71 9L111 30H98L71 17L44 30Z', trim, 2, 'inset') +
      line('M87 17V10H95V21M55 29H87', 'reading', 2);
  }
  if (district === 'lockworks') {
    roof += line('M53 29V17H90V29M58 25H85M71 17V9M62 9H80', 'water', 2);
  }
  const walls = line('M36 30H106V65H36ZM30 66H112M61 65V51H79V65', 'secondary', 2, 'inset');
  const windows = 'M43 40V46M57 40V46M71 40V46M85 40V46M99 40V46M43 52V58M57 52V58M85 52V58M99 52V58';
  const shutters = district === 'croatia' ? line(windows, 'water', 8) : '';
  const blade = line('M37 34H26V47H32V37M54 35H88', trim, 2.5);
  return (
    walls +
    roof +
    blade +
    shutters +
    line(windows, 'reading', 3) +
    line('M64 65V53H76V65', trim, 3) +
    line(east ? 'M52 62H61M94 49H102' : 'M38 62H47M80 49H89', 'ready')
  );
}

function fountain() {
  return (
    line(
      'M32 48Q71 34 110 48V57Q71 74 32 57ZM32 48Q71 62 110 48M65 53V35H77V53',
      'secondary',
      2,
      'inset',
    ) +
    line('M55 29Q71 35 87 29L77 38H65Z', 'reading', 2, 'panel') +
    trace('M71 28V12M68 28Q57 5 46 43M74 28Q85 5 96 43M61 37Q58 40 56 48M81 37Q84 40 86 48', 'water')
  );
}

function monument() {
  return (
    line('M21 45H122L134 65H8ZM45 60H98M55 57V34H88V57M51 34H92', 'secondary', 2, 'inset') +
    line('M59 32L57 21L66 8L81 12L84 26L77 32Z', 'ready', 2, 'line') +
    line('M16 53H37M20 53V59M33 53V59M106 53H127M110 53V59M123 53V59', 'reading', 3) +
    solid('M65 40H78V48H65Z', 'hazard')
  );
}

function commons() {
  return (
    line('M26 51H119L126 62H17ZM24 66H119', 'secondary', 2, 'inset') +
    line('M43 53L40 32H53L56 53ZM64 53L60 22H74L78 53ZM86 53L81 11H96L101 53Z', 'water', 2.5, 'line') +
    line('M40 31H53M60 21H74M81 10H96', 'reading', 3)
  );
}

function property(mark: string, draw: () => string) {
  return plate(
    mark,
    () =>
      draw() +
      line('M31 74H63', 'secondary', 4) +
      trace('M68 74H111', 'ready', 4, 240, 720) +
      cue('impact', line('M116 69H128M122 63V75', 'ready', 3), 280, 540),
  );
}

export const propertyArt = {
  'objective:lockworks:0': property('M3 27V11L16 5L29 11V27ZM9 27V15H23V27M10 19H22M10 23H22', () =>
    frontage('lockworks', false),
  ),
  'objective:lockworks:1': property('M3 27V11L16 5L29 11V27ZM7 27V16H15V27M18 27V16H26V27', () =>
    frontage('lockworks', true),
  ),
  'objective:lockworks:2': property(
    'M4 28V5H9V28M23 28V5H28V28M9 10L16 15L23 10M16 15V26M9 21L16 26L23 21',
    () => frontage('lockworks', true) + trace('M47 58H94', 'water'),
  ),
  'objective:exchange:0': property('M4 26V9H28V26ZM9 9V26M23 9V26M10 10L22 25M22 10L10 25', () =>
    frontage('exchange', false),
  ),
  'objective:exchange:1': property('M4 26V9H28V26ZM8 14H24V22H8ZM13 14V22M19 14V22', () =>
    frontage('exchange', true),
  ),
  'objective:exchange:2': property(
    'M4 26V6H28V26ZM8 11H24V21H8ZM8 11L16 17L24 11',
    () => frontage('exchange', true) + trace('M35 55H61L73 44H100', 'ready'),
  ),
  'objective:spillway:0': property('M3 14L16 4L29 14M6 12V27H26V12M10 27V18H16V27M20 17H23', () =>
    frontage('spillway', false),
  ),
  'objective:spillway:1': property('M3 14L16 4L29 14M6 12V27H26V12M17 27V18H23V27M10 17H13', () =>
    frontage('spillway', true),
  ),
  'objective:spillway:2': property(
    'M4 26V8H28V26ZM10 17A6 6 0 1 0 22 17A6 6 0 1 0 10 17M16 17L19 13',
    () => frontage('spillway', true) + trace('M26 61H55V42H72', 'water'),
  ),
  'objective:croatia:0': property(
    'M3 11L13 6H21L29 11ZM5 11V27H27V11M10 15V18M16 15V18M22 15V18M14 27V22H18V27',
    () => frontage('croatia', false),
  ),
  'objective:croatia:1': property(
    'M3 12L16 4L29 12ZM6 12V27H26V12M10 16H22V23H10ZM10 16L16 21L22 16',
    () => frontage('croatia', true),
  ),
  'objective:croatia:2': property(
    'M3 19Q16 24 29 19V24Q16 30 3 24ZM16 21V13M10 12Q16 16 22 12M6 14Q10 1 16 10Q22 1 26 14',
    fountain,
  ),
  'objective:europe:0': property(
    'M3 13L16 4L29 13ZM6 13V27H26V13M11 13V23M21 13V23M3 27H29M15 10H17',
    () => frontage('europe', false),
  ),
  'objective:europe:1': property(
    'M3 12L16 3L29 12ZM6 12V25H26V12M12 17H20V23H12ZM13 23L9 29M19 23L23 29',
    () => frontage('europe', true),
  ),
  'objective:europe:2': property(
    'M3 26H29M10 26V15H22V26M8 15H24M12 14L10 8L15 3L21 6L20 14M14 20H18',
    monument,
  ),
  'objective:canada:0': property(
    'M3 9H29V13H3ZM7 9V4H14V9M5 13V27H27V13M11 18H13M19 18H21M14 27V23H18V27',
    () => frontage('canada', false),
  ),
  'objective:canada:1': property(
    'M3 9H29V13H3ZM18 9V4H25V9M5 13V27H27V13M16 27V17M11 20L16 23L21 20',
    () => frontage('canada', true),
  ),
  'objective:canada:2': property(
    'M3 28H29M6 24L5 15H9L10 24ZM14 24L12 10H16L18 24ZM22 24L20 4H24L26 24Z',
    commons,
  ),
};

const chassis: Record<EnemyKind, string> = {
  A01: 'M3 25H23L29 21M4 20H23V12H12L5 5V20M12 16H19M24 13H29V8',
  A02: 'M6 17V8H25V17M3 17H29V26H3ZM7 12H10M14 12H17M21 12H24M11 21H21',
  A03: 'M7 25V4H25V25M12 4V15H20V4M10 15H22V19H10ZM4 26H28M16 19V23',
  A04: 'M3 23V7H29V23H23V14H9V23ZM12 19H20V27H12ZM10 10H22',
  A05: 'M4 23H25V28H4ZM5 13A9 9 0 1 0 23 13A9 9 0 1 0 5 13M11 13H17M23 13H29V20',
  A06: 'M3 6H29V11H3ZM8 6V11M15 6V11M22 6V11M14 11V20H18V11M6 20H26V27H6Z',
  A07: 'M4 27V6H10V27ZM10 8H29V14H10M16 8L13 14M24 8L21 14M3 27H17',
  A08: 'M6 5H23V12H6ZM23 7H28V10H23M15 12V18L6 27M15 18L24 27M15 18V28',
  A09: 'M3 18V26H19V22M10 13A9 9 0 1 0 28 13A9 9 0 1 0 10 13M13 7L25 19M19 9V17',
  A10: 'M6 5H26L22 16H10ZM4 16H28V21H4ZM8 21V27L11 24M24 21V27L27 24M12 10H20',
  A11: 'M4 13L27 5V23L4 16ZM10 11V18M16 9V20M22 7V22M7 21V27H21',
  A12: 'M5 11H27L23 24H9ZM9 24V28M23 24V28M10 8L12 4M17 8L19 4M11 16H21',
  A13: 'M6 4L4 10L25 27M26 4L28 10L7 27M13 18H19M12 26H20',
  A14: 'M4 26H24V21H4ZM7 21L18 5L27 10L19 21M14 10L23 15M4 20V14H9',
  A15: 'M4 5L10 22H26M12 17A8 8 0 1 0 28 17A8 8 0 1 0 12 17M20 12V22M15 17H25',
  S01: 'M4 9H28V15H4ZM6 15V26H10V15M14 15V26H18V15M22 15V26H26V15M11 5H21',
  S02: 'M9 15H23V26H9ZM12 20H20M9 17L4 5H10L12 10H6M23 17L28 5H22L20 10H26',
  S03: 'M6 10H24V27H6ZM10 4H20M15 4V10M6 15H24M24 18H29V23M11 22H18',
  S04: 'M25 25H6V5H25V10H12V20H25ZM17 10V15H23V10M15 15H25',
  S05: 'M4 10H28M8 5V22M24 5V22M3 22H13V27H3ZM19 22H29V27H19ZM12 14H20V18H12Z',
  S06: 'M5 14H27V26H5ZM5 17L11 24L16 17L21 24L27 17M5 4L20 13M27 4L12 13',
  S07: 'M7 21V5H12V21M20 21V5H25V21M4 21H28V27H4ZM12 13H20',
  S08: 'M3 13L8 5H24L29 13ZM12 5L10 13M20 5L22 13M7 13V26H25V13M12 19H20',
  S09: 'M5 6V22M19 6V22M5 9H19V19H5M10 9V19M14 9V19M19 12H27V24L23 27L20 24',
  S10: 'M3 5H29V11H3ZM6 11V27H12V11M20 11V27H26V11M12 8H20',
  S11: 'M6 28V4L22 9L6 14M11 18H28V24H11ZM17 21H22',
  S12: 'M5 10H12V26H5ZM20 10H27V26H20ZM8 10V5H24V10M5 15H12M20 15H27',
  S13: 'M3 21H29V26H3ZM5 16H27V21H5ZM9 5H23V10H9ZM13 10V16H19V10',
  S14: 'M5 5H12V17Q16 24 20 17V5H27V19Q16 36 5 19ZM5 12H12M20 12H27',
  S15: 'M6 28V5L29 12V18L6 15M13 7V16M20 10V17M3 28H14',
  clerk: 'M8 7H24V15H8ZM12 11H20M10 15V25H22V15M13 20H19M11 25V29M21 25V29M12 7V3',
  courier: 'M4 23L8 16H23L28 23ZM9 24V27M23 24V27M13 16L10 4L3 7L11 10M13 20H21',
  sludge: 'M6 17V9L10 6H22L26 9V17ZM11 7V17M21 7V17M4 21H28V26H4ZM12 21H20',
  dozer: 'M7 17V8H24V17M11 8V4M12 12H20M3 17H29V26H3ZM8 24L11 19M15 24L18 19M22 24L25 19',
  inspector: 'M6 6H22M8 6V12L14 15L20 12V6M9 15V25H18M18 16L26 14L28 24L20 26Z',
  drone: 'M3 9H9V15H3ZM23 9H29V15H23ZM9 12H23L20 22H12ZM13 17H19M16 23V27',
  replicator: 'M4 6H28V11H4ZM6 11V26H26V11M11 15H21V22H11ZM2 16V23M30 16V23',
  developer: 'M4 25H26V29H4ZM8 25V16H18V25M13 16V7L26 3V14L23 17L21 14M10 20H13',
  permit: 'M4 11H28V26H4ZM9 11V4H16V11M9 15H23M11 20V23M16 20V23M21 20V23',
  fund: 'M6 8H26L29 12V23L24 27H8L3 23V12ZM10 8V4H22V8M10 17A6 6 0 1 0 22 17A6 6 0 1 0 10 17M16 17L20 14',
  market: 'M3 11L16 4L29 11ZM6 11V26H26V11M10 11V26M22 11V26M14 17V21M18 17V21M3 27H29',
};

function machine(kind: EnemyKind, x: number, y: number, size = 1.4) {
  return place(x, y, place(-16, -16, line(chassis[kind], 'damage', 2, 'panel')), size);
}

function strike(kind: 'clerk' | 'courier' | 'inspector') {
  const runner = kind === 'courier';
  const target = kind === 'inspector' ? sprinkler(112, 47, 1.2) : mech(111, 44);
  const trail = runner ? 'M8 20Q44 8 62 40' : 'M8 42H51';
  return (
    target +
    circle(76, 43, 26, 'hazard') +
    trace(trail, 'damage', 3, 0, 620) +
    move(-50, runner ? -17 : 0, machine(kind, 74, 42, 1.2), 0, 620) +
    hit(95, 43, 'hazard') +
    (kind === 'inspector' ? trace('M99 28L125 57M99 57L125 28', 'damage', 3, 570) : '')
  );
}

function volley(kind: 'dozer' | 'replicator', x: number, y: number, distance: number, wave: number) {
  const pattern = threatPattern(kind, wave)!;
  let bolts = '';
  for (const angle of pattern.offsets) {
    const guide = `<path d="M0 0H${distance}" stroke="var(--hazard)" stroke-dasharray="4 5"/>`;
    const bolt = line(`M${distance - 5} 0h5`, 'damage', 4);
    bolts +=
      `<g transform="rotate(${(angle * 180) / Math.PI})">${guide}` +
      move(18 - distance, 0, bolt, pattern.windup * 1000, 560) +
      '</g>';
  }
  return place(x, y, bolts);
}

function hauler() {
  const charge = 1000 * threatPattern('sludge', 1)!.windup;
  const flame = solid('M40 39L65 32L61 38L76 42L64 45L69 51L40 45Z', 'damage');
  const hose = `<g transform="translate(121 44) scale(-1 1)">${mech(0, 0)}</g>`;
  return (
    machine('sludge', 24, 42) +
    hose +
    trace('M42 42H103', 'hazard', 1.5, 0, charge) +
    cue('load', flame, charge, 300) +
    trace('M41 42H67', 'hazard', 3, charge, 300) +
    trace('M104 42H72', 'water', 5, charge, 310) +
    hit(74, 42, 'reading', charge + 245) +
    cue('expand', circle(74, 21, 5, 'secondary') + circle(80, 14, 3, 'secondary'), charge + 285, 460)
  );
}

function dozer() {
  return (
    volley('dozer', 19, 42, 62, 2) +
    trace('M34 42H81m-6 -5 6 5-6 5', 'hazard', 2, 200, 190) +
    machine('dozer', 19, 42, 1.15) +
    trace('M119 42V25l-5 6m5-6 5 6', 'ready', 2, 230, 270) +
    move(0, 17, mech(119, 25, 0.67), 230, 270) +
    machine('courier', 88, 42, 0.86) +
    hit(80, 42, 'hazard', 860, 1.2)
  );
}

const rollerBody = 'M3 19V8H15V14L22 17V22H12M8 12H12M3 7H16M6 4V7';
const rollerDrum = 'M16 21A7 7 0 1 0 30 21A7 7 0 1 0 16 21M19 23L23 16M23 26L27 19';
const rollerWheel = 'M3 23A5 5 0 1 0 13 23A5 5 0 1 0 3 23';

function roller() {
  const rig =
    line(rollerBody + rollerWheel, 'damage', 2, 'panel') + line(rollerDrum, 'hazard', 2, 'deep');
  const lanes = 'M10 31H123M10 53H123';
  return (
    line(lanes, 'damage', 1.5) +
    `<path d="${lanes}" stroke="var(--hazard)" stroke-width="3" stroke-dasharray="5 6"/>` +
    trace('M13 42H86l-6-5m6 5-6 5', 'hazard', 2, 0, 750) +
    trace('M55 42V23l-5 5m5-5 5 5', 'ready', 2, 160, 360) +
    move(0, 27, mech(55, 15, 0.74), 160, 360) +
    move(-8, -26, machine('clerk', 89, 68, 0.82), 910, 290) +
    hit(81, 42, 'damage', 910, 0.75) +
    move(-87, 0, place(91, 26, rig), 750, 590) +
    line('M124 23H135V61H124ZM125 35L134 26M125 46L134 37M125 57L134 48', 'secondary', 2, 'inset') +
    hit(123, 42, 'hazard', 1320, 1.45)
  );
}

function printer() {
  return (
    volley('replicator', 44, 42, 38, 7) +
    machine('replicator', 44, 42, 1.32) +
    trace('M70 42H91L85 36M91 42L85 48', 'secondary', 2, 0, 420) +
    move(-27, 0, machine('clerk', 101, 42, 0.78), 160) +
    cue('impact', machine('clerk', 125, 42, 0.78), 520, 545)
  );
}

function warning(x: number, y: number, radius: number) {
  return (
    circle(x, y, radius, 'hazard', 1.8) +
    cue('expand', circle(x, y, radius - 4, 'damage', 2.5), 0, 790) +
    line(`M${x - 6} ${y}h12m-6-6v12`, 'hazard')
  );
}

function airStrike() {
  return (
    warning(104, 57, 18) +
    barrier(54, 62, 0.84) +
    move(-60, 0, machine('drone', 91, 17, 1.25), 0, 640) +
    trace('M92 27L103 51', 'damage', 3, 460, 420) +
    hit(104, 55, 'hazard', 760)
  );
}

function redevelopment() {
  return (
    machine('developer', 32, 42, 1.55) +
    warning(106, 40, 25) +
    line('M88 38L106 24L124 38M92 35V54H120V35', 'secondary') +
    trace('M48 23H69V48L77 50', 'hazard', 2, 130) +
    cue('impact', barrier(106, 46, 1.1), 690, 490) +
    line('M88 73H124', 'line', 4) +
    line('M88 73H101', 'damage', 4)
  );
}

function office() {
  return (
    warning(106, 42, 25) +
    machine('permit', 30, 42, 1.64) +
    move(0, -19, line('M95 34H117V51H95ZM100 39H112M100 45H109', 'hazard', 2, 'panel'), 0, 620) +
    trace('M79 67L42 45', 'water', 4, 100, 560) +
    hit(44, 44, 'ready') +
    trace('M90 26L122 58M90 58L122 26', 'ready', 3, 620, 550)
  );
}

function buyout() {
  return (
    machine('fund', 29, 39, 1.6) +
    warning(92, 48, 29) +
    move(-35, 29, mech(126, 16, 0.78), 110, 710) +
    trace('M96 40L113 22', 'water', 2) +
    hit(92, 48, 'damage', 785)
  );
}

function market() {
  return (
    machine('market', 36, 36, 1.95) +
    warning(104, 45, 32) +
    move(0, -26, line('M87 49H121V56H87ZM98 48V29H110V48', 'hazard', 2, 'panel'), 90, 630) +
    hit(104, 58, 'damage', 635) +
    cue('impact', line('M31 38V45M37 38V45M43 38V45', 'water', 3), 680, 400) +
    trace('M9 73L34 44', 'water', 3, 690, 540)
  );
}

function enemy(kind: EnemyKind, demo: () => string) {
  return plate(chassis[kind], demo);
}

// Threat paths and escape/counter strokes share the same 144 × 84 map.
const diagrams: Record<MachineId, [string, string]> = {
  A01: ['M41 43H110V68', 'M108 45L85 26L86 35M85 26L94 27'],
  A02: ['M43 42H110M51 36H59M71 36H79M91 36H99', 'M82 21V62H91V21Z'],
  A03: ['M50 35V53M68 35V53M86 35V53M104 35V53', 'M95 60V24L90 31M95 24L100 31'],
  A04: ['M50 36V19H116V36M50 50V67H116V50', 'M61 43H99L93 39M99 43L93 47'],
  A05: ['M44 43H57V51H69V59H81V67H93', 'M107 38L42 43M40 38L46 48M46 38L40 48'],
  A06: ['M43 50L83 50M67 50A16 16 0 1 0 99 50A16 16 0 1 0 67 50', 'M78 52L111 16L102 18'],
  A07: ['M54 43H101M88 17V70M88 21L110 40', 'M108 43H95L101 38M95 43L101 48'],
  A08: ['M43 43L109 20M104 20H114M109 15V25', 'M109 60V41M100 41H118'],
  A09: ['M45 42L77 13L110 43M57 12H99', 'M85 27V58H94V27Z'],
  A10: ['M45 43L77 43M61 43A16 16 0 1 0 93 43A16 16 0 1 0 61 43', 'M107 43H76M71 38L81 48M81 38L71 48'],
  A11: [
    'M53 42A26 26 0 1 0 105 42A26 26 0 1 0 53 42M65 42A14 14 0 1 0 93 42A14 14 0 1 0 65 42',
    'M109 42H79L85 37M79 42L85 47',
  ],
  A12: ['M44 42Q70 4 87 49M58 54Q76 30 100 54Q76 76 58 54Z', 'M107 39L65 56M107 39L94 55'],
  A13: ['M44 42L87 20H108V30M44 42L87 64H108V54', 'M98 12L107 27M107 12L98 27'],
  A14: ['M44 42Q75 -7 97 41M91 35H103V47H91Z', 'M109 37L74 65L77 57M74 65H83'],
  A15: ['M43 42H108M65 42A11 11 0 1 0 87 42A11 11 0 1 0 65 42', 'M91 26V58H101V26Z'],
  S01: ['M65 13V73M60 18H70M60 42H70M60 66H70', 'M104 43H57M59 37L70 48'],
  S02: ['M44 42H56V16H103V40L98 34M103 40L108 34', 'M80 10V26M72 18H88'],
  S03: ['M104 42H44L52 36M44 42L52 48', 'M87 42A17 17 0 1 0 121 42A17 17 0 1 0 87 42'],
  S04: ['M45 43H101M78 13V33M68 23H88', 'M69 62L84 34M61 55L88 43'],
  S05: ['M47 42H98M89 25V63H127V25', 'M107 9V33L102 27M107 33L112 27'],
  S06: [
    'M50 42A26 26 0 1 0 102 42A26 26 0 1 0 50 42M63 32L74 42L63 52M76 32L87 42L76 52',
    'M99 45L128 17L120 18',
  ],
  S07: ['M51 29H99V53H51ZM75 29V53', 'M120 63L64 42M120 63L88 42'],
  S08: ['M80 15V70M86 15V70M44 42H77M89 42H106', 'M112 41V9H66V26'],
  S09: ['M44 42H107M54 33L44 42L54 51', 'M70 18V65H82V18Z'],
  S10: ['M53 55V27H66V55M85 55V27H98V55M48 42H107', 'M105 64L91 28M86 23L98 33'],
  S11: ['M44 42L85 14H108V28H85ZM84 14V40', 'M107 43L71 61L78 53'],
  S12: ['M92 28L109 19L126 28V49L109 65L92 49Z', 'M46 24L69 41L62 47L91 42M54 64L106 47'],
  S13: ['M48 43H101M68 21L75 31L82 21M68 63L75 53L82 63', 'M114 11L110 37M124 15L114 36'],
  S14: [
    'M46 42L85 17M46 42H85M46 42L85 67M80 12H90V22H80ZM80 37H90V47H80ZM80 62H90V72H80Z',
    'M110 42H39',
  ],
  S15: ['M45 42H92M88 53Q111 71 131 53', 'M50 62H84M121 16L108 42'],
};

function encounter(kind: MachineId) {
  return enemy(kind, () => {
    const [tell, counter] = diagrams[kind];
    const escort = kind[0] === 'S' && !['S03', 'S07', 'S08', 'S14'].includes(kind);
    return (
      machine(kind, 24, 42, 1.35) +
      (escort ? machine('clerk', 113, 43, 0.88) : mech(118, 43)) +
      trace(tell, 'hazard', 2.6, 0, 640) +
      trace(counter, 'water', 3, 530, 580)
    );
  });
}

export const machineArt = {
  'enemy:A01': encounter('A01'),
  'enemy:A02': encounter('A02'),
  'enemy:A03': encounter('A03'),
  'enemy:A04': encounter('A04'),
  'enemy:A05': encounter('A05'),
  'enemy:A06': encounter('A06'),
  'enemy:A07': encounter('A07'),
  'enemy:A08': encounter('A08'),
  'enemy:A09': encounter('A09'),
  'enemy:A10': encounter('A10'),
  'enemy:A11': encounter('A11'),
  'enemy:A12': encounter('A12'),
  'enemy:A13': encounter('A13'),
  'enemy:A14': encounter('A14'),
  'enemy:A15': encounter('A15'),
  'enemy:S01': encounter('S01'),
  'enemy:S02': encounter('S02'),
  'enemy:S03': encounter('S03'),
  'enemy:S04': encounter('S04'),
  'enemy:S05': encounter('S05'),
  'enemy:S06': encounter('S06'),
  'enemy:S07': encounter('S07'),
  'enemy:S08': encounter('S08'),
  'enemy:S09': encounter('S09'),
  'enemy:S10': encounter('S10'),
  'enemy:S11': encounter('S11'),
  'enemy:S12': encounter('S12'),
  'enemy:S13': encounter('S13'),
  'enemy:S14': encounter('S14'),
  'enemy:S15': encounter('S15'),
  'enemy:clerk': enemy('clerk', () => strike('clerk')),
  'enemy:courier': enemy('courier', () => strike('courier')),
  'enemy:sludge': enemy('sludge', hauler),
  'enemy:dozer': enemy('dozer', dozer),
  'enemy:roller': plate(rollerBody + rollerWheel + rollerDrum, roller),
  'enemy:inspector': enemy('inspector', () => strike('inspector')),
  'enemy:drone': enemy('drone', airStrike),
  'enemy:replicator': enemy('replicator', printer),
  'enemy:developer': enemy('developer', redevelopment),
  'enemy:permit': enemy('permit', office),
  'enemy:fund': enemy('fund', buyout),
  'enemy:market': enemy('market', market),
};
