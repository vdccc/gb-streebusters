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

export const machineArt = {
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
