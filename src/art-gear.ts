import { clanker, planter, sprayHead } from './art-actions';
import { conductorChain, nozzle } from './art-nozzles';
import {
  barrier,
  bot,
  chip,
  circle,
  cue,
  gauge,
  hit,
  line,
  mech,
  move,
  note,
  place,
  solid,
  tank,
  trace,
} from './art-plate';
import type { UpgradeId } from './model';
import { COAST_REDUCTION } from './movement';
import { MAX_RANK, type FieldCard } from './survivors';

function width() {
  return (
    place(41, 42, nozzle('wide')) +
    cue('load', solid('M42 39L120 24V60L42 45Z', 'water'), 0, 750) +
    line('M42 40L120 30M42 44L120 54', 'deep') +
    trace('M42 42H119', 'reading') +
    trace('M128 42V23L123 28M128 42V61L123 56', 'ready', 2, 330) +
    note(91, 74, '+25%')
  );
}

function reach() {
  return (
    place(41, 42, nozzle('narrow')) +
    line('M42 42H103M103 32V52', 'secondary', 2) +
    trace('M42 42H117', 'water', 4) +
    bot(128, 42, 0.94) +
    hit(117, 42) +
    line('M103 56V61H117V56', 'ready') +
    note(105, 75, '+1.5 m')
  );
}

function pressure() {
  return (
    line('M13 55A24 24 0 1 1 53 55M18 42H21M33 25V29M46 32L49 29', 'secondary', 2.5) +
    line('M41 19Q54 23 57 37', 'hazard', 3) +
    place(33, 42, cue('turn', line('M0 0L13-12', 'ready', 3), 0, 640)) +
    circle(33, 42, 3, 'reading') +
    trace('M60 42H105', 'water', 5, 270) +
    move(-25, 0, bot(122, 42), 400, 630) +
    hit(109, 40) +
    note(33, 70, '+19%')
  );
}

function capacity() {
  return (
    place(
      27,
      47,
      line('M-16-16H16V15H-16ZM-8-16V-21H8V-16', 'secondary', 2) + solid('M-12-11H12V11H-12Z', 'water'),
    ) +
    trace('M51 47H78L72 41M78 47L72 53', 'ready') +
    tank(106, 44, 6, 24) +
    note(105, 78, '+75 L')
  );
}

function plumbing() {
  return (
    tank(30, 43, 10, 5) +
    tank(113, 43, 14, 5) +
    trace('M54 39H89L82 32M89 39L82 46', 'ready') +
    note(71, 61, '+40%')
  );
}

function recycle() {
  return (
    place(41, 27, nozzle('narrow')) +
    trace('M42 27H98', 'water', 4) +
    trace('M99 32Q102 57 79 57H28L36 50M28 57L36 64', 'ready', 2.5, 320, 680) +
    tank(121, 44, 4, 17) +
    note(64, 75, '−12%')
  );
}

function injection() {
  return (
    sprayHead() +
    cue('expand', circle(70, 40, 31, 'evolved', 3), 340, 750) +
    note(113, 18, '9 s', 'evolved')
  );
}

function reinforced() {
  return (
    planter(31, 39) +
    barrier(109, 39) +
    gauge(9, 60, 'ready', 13, 17) +
    gauge(87, 60, 'ready', 23, 7) +
    note(72, 15, '+40 HP')
  );
}

function helper() {
  return (
    clanker(29, 42) +
    line('M61 25H126', 'secondary', 3) +
    line('M61 20V30M77 20V30M93 20V30M109 20V30M125 20V30', 'secondary') +
    trace('M61 45H109L103 39M109 45L103 51', 'ready', 3, 0, 850) +
    note(94, 68, '−1 wave')
  );
}

function permit() {
  return (
    line('M13 15H43L54 26V67H13ZM43 15V27H54', 'secondary', 2, 'inset') +
    trace('M21 43L30 52L46 34', 'ready') +
    note(97, 30, '10 CP', 'secondary') +
    trace('M74 30L120 22', 'damage', 2.5, 170) +
    cue('impact', note(97, 59, '4 CP'), 470, 450)
  );
}

function coins(voucher: boolean) {
  const coin = line('M-15 0V6Q0 14 15 6V0Q0-8-15 0Q0 8 15 0Z', 'hazard', 2, 'panel');
  const before = voucher
    ? line('M7 30H45V39Q37 43 45 47V56H7V47Q15 43 7 39ZM30 30V56M16 43H24', 'ready', 2, 'inset')
    : place(26, 54, coin) + place(26, 45, coin);
  return (
    before +
    trace('M49 44H77L71 38M77 44L71 50', 'ready') +
    place(106, 54, coin) +
    place(106, 45, coin) +
    move(0, -18, place(106, 36, coin), 240, 680) +
    note(105, 77, voucher ? '+12 CP' : '+2 CP')
  );
}

function wasp(fleet: boolean) {
  const drone =
    line('M-8 0L-5-6H5L8 0L0 8Z', 'hazard', 2, 'inset') +
    line('M-16-7H-4M4-7H16M-11-6V-1M11-6V-1', 'ready', 2.5);
  const orbit = place(35, 44, cue('orbit', place(21, -19, drone), 0, 420));
  const first = fleet
    ? trace('M62 25L97 19', 'ready', 4, 320, 340)
    : '<path d="M62 25L97 19" stroke="var(--secondary)" stroke-dasharray="3 5"/>' +
      cue('retarget', line('M62 25L97 19', 'ready', 3), 320, 390);
  const second = trace(
    'M61 28L109 55',
    fleet ? 'evolved' : 'ready',
    fleet ? 2 : 3.5,
    fleet ? 320 : 670,
    350,
  );
  return (
    circle(35, 44, 28, 'line', 1.5) +
    mech(35, 44, 0.87) +
    orbit +
    bot(108, 19, 0.84) +
    bot(120, 60, 0.84) +
    first +
    second +
    hit(97, 19, 'ready', 495, 0.79) +
    hit(109, 55, 'ready', fleet ? 495 : 850, 0.8) +
    (fleet ? note(72, 72, '50%', 'evolved') : line('M83 14L88 18M84 23L88 18', 'secondary'))
  );
}

function bell(echo: boolean) {
  const outer = echo ? cue('expand', circle(71, 42, 30, 'evolved', 13), 370, 820) : '';
  return (
    outer +
    cue('expand', circle(71, 42, 22, 'ready', 2.5), 0, 850) +
    mech(71, 42, 0.66) +
    bot(54, 41, 0.56) +
    hit(53, 38, 'ready', 365, 0.72) +
    bot(102, 47, 0.79) +
    (echo ? hit(105, 43, 'evolved', 740, 0.93) : '') +
    bot(126, 28, 0.8)
  );
}

function gate() {
  return (
    line('M65 19H56V63H65M80 19H89V63H80', 'secondary', 3) +
    trace('M8 41H54', 'water', 2, 0, 300) +
    trace('M76 25L64 42H79L68 58', 'hazard', 3, 190, 500) +
    trace('M91 41H114', 'ready', 4, 420, 400) +
    bot(125, 41) +
    hit(114, 41) +
    note(72, 78, '+12%')
  );
}

function coil() {
  const spring =
    'M8 41H27C32 9 50 9 47 41S23 74 31 41S64 9 62 41S40 74 46 41S80 9 77 41S56 74 61 41S85 13 89 41H97';
  return (
    line(spring, 'line', 5) +
    trace(spring, 'ready', 3, 0, 870) +
    circle(117, 41, 15, 'secondary') +
    place(117, 41, cue('turn', line('M0 0V-10M0 0L7 3', 'hazard'), 370, 660)) +
    note(72, 79, '+12%')
  );
}

function reel() {
  return (
    circle(44, 42, 20, 'secondary', 1.5) +
    cue('expand', circle(44, 42, 35, 'ready'), 0, 550) +
    mech(44, 42, 0.8) +
    trace('M102 42H67L74 35M67 42L74 49', 'ready', 2, 250) +
    move(27, 0, chip(78, 42), 260, 730) +
    chip(126, 30, 'secondary') +
    note(112, 67, '+1.4 m')
  );
}

function bearings() {
  const rail = 'M34 14h13m7 0h13m7 0h13m7 0h13m7 0h13';
  const road = line(rail, 'ready') + place(0, 4, line(rail, 'ready'));
  const turbine = line('M0-3Q8-5 5-9M3 0Q5 8 9 5M0 3Q-8 5-5 9M-3 0Q-5-8-9-5', 'ready');
  const hub = circle(0, 0, 11, 'secondary') + circle(0, 0, 3, 'reading');
  const coast = 57;
  const extended = coast / (1 - COAST_REDUCTION * MAX_RANK);
  return (
    place(16, 15, hub) +
    note(16, 36, '0', 'secondary') +
    place(16, 57, hub + cue('turn', turbine, 0, 1040)) +
    note(16, 78, 'I'.repeat(MAX_RANK)) +
    place(0, 18, road) +
    place(0, 60, road) +
    line('M32 42H136', 'line', 1.5) +
    move(-coast, 0, mech(46 + coast, 18, 0.88), 0, 800) +
    move(-extended, 0, mech(46 + extended, 60, 0.88), 0, (800 * extended) / coast)
  );
}

function rider() {
  const wake =
    trace('M-10 0H-43L-36-7M-43 0L-36 7', 'evolved', 3, 425, 480) +
    trace('M-15-5Q-29-12-29-18M-15 5Q-29 12-29 18', 'water', 2, 440, 580);
  return (
    line('M89 9v12m0 8v12m0 8v12m0 8v8M94 9v12m0 8v12m0 8v12m0 8v8', 'ready') +
    trace('M46 54V62A13 13 0 0 0 72 62V8L65 15M72 8L79 15', 'water', 3, 0, 520) +
    move(0, 21, mech(72, 36, 0.85), 135, 340) +
    place(72, 36, wake + `<g transform="scale(-1 1)">${wake}</g>`) +
    move(26, 0, bot(15, 36, 0.91), 530, 650) +
    move(-26, 0, bot(129, 36, 0.91), 530, 650)
  );
}

function rack() {
  const bottle = line('M-3-7V-14H3V-7L6-3V12H-6V-3ZM-3 2H3', 'water', 2, 'inset');
  let row = '';
  for (let slot = 0; slot < 8; slot++) {
    const part = place(16 + slot * 16, 37, bottle);
    row += slot < 5 ? part : cue('impact', part, (slot - 5) * 295, 430);
  }
  return (
    row +
    line('M7 39V54H88V39', 'secondary') +
    trace('M88 54H137V39', 'ready') +
    note(47, 72, '5', 'secondary') +
    note(111, 72, '+3')
  );
}

function echo() {
  const wreck = line('M-6-5L6 5M-6 5L6-5', 'hazard', 3);
  return (
    mech(23, 42, 0.83) +
    cue('expand', circle(23, 42, 21, 'water'), 0, 325) +
    place(37, 42, cue('impact', wreck, 195, 220)) +
    cue('expand', circle(37, 42, 34, 'evolved', 3), 280, 400) +
    place(70, 42, cue('impact', wreck, 605, 245)) +
    cue('expand', circle(70, 42, 31, 'evolved'), 670, 440) +
    bot(103, 42, 0.83) +
    hit(103, 36, 'ready', 1050, 0.9) +
    note(118, 73, '×0.65', 'evolved')
  );
}

function rust() {
  const oxide = solid('M86 34L92 30L101 33L99 41L93 44L86 41ZM102 46L112 38V52H99Z', 'hazard');
  return (
    place(39, 38, nozzle('wide')) +
    trace('M40 38H82', 'water', 4, 0, 360) +
    bot(99, 39, 1.65) +
    cue('rise', oxide, 390, 630) +
    trace('M89 12H108M89 8V16M108 8V16', 'hazard', 2, 875, 280) +
    note(44, 71, '−36–48%', 'hazard') +
    note(106, 71, 'IV: 0.5 s')
  );
}

function abrasion() {
  return (
    place(40, 42, nozzle('narrow')) +
    bot(113, 42, 1.5) +
    line('M89 20L82 26V58L89 64H94V20Z', 'secondary', 2, 'inset') +
    trace('M41 42H99', 'water', 3) +
    trace('M75 41L68 35M77 46L72 53M79 38L76 30', 'hazard', 2, 315, 220) +
    hit(97, 42, 'ready', 515, 1.05) +
    note(58, 75, '+10% / rank')
  );
}

function bumper() {
  return (
    trace('M7 22H53M22 30H52', 'water') +
    move(-46, 0, mech(65, 26), 0, 445) +
    move(-31, 0, bot(124, 26, 0.96), 405, 560) +
    hit(89, 26, 'hazard', 405) +
    line('M10 52H131M10 64H131', 'line', 4) +
    trace('M10 52H68', 'secondary', 4, 465, 515) +
    trace('M10 64H96', 'ready', 4, 465, 515) +
    note(117, 78, 'III')
  );
}

function kickturn() {
  return (
    trace('M9 15H97A13 13 0 0 1 97 41H46A13 13 0 0 0 46 67H98L92 61M98 67L92 73', 'water', 3, 0, 1150) +
    hit(110, 28, 'ready', 365, 0.86) +
    hit(33, 54, 'ready', 770, 0.86) +
    cue('impact', note(67, 32, '4 L'), 310, 380) +
    cue('impact', note(67, 58, '4 L'), 750, 380) +
    mech(117, 65, 0.88)
  );
}

function returnJet() {
  return (
    mech(20, 40) +
    bot(124, 42, 1.2) +
    trace('M108 32H55L61 26M55 32L61 38', 'damage', 3, 0, 470) +
    cue('load', line('M37 39L52 22Q61 42 52 62L37 45Z', 'water', 2, 'inset'), 285, 210) +
    trace('M55 52H108L102 46M108 52L102 58', 'ready', 3, 460, 450) +
    hit(111, 50, 'ready', 890, 0.86)
  );
}

function capacitor() {
  const guard = line('M29 18L45 5Q52 19 45 33L29 22Z', 'water', 2, 'inset');
  return (
    mech(17, 19, 0.76) +
    trace('M84 19H50L56 14M50 19L56 24', 'damage', 3, 0, 270) +
    cue('load', guard, 125, 145) +
    hit(49, 19, 'ready', 245, 0.72) +
    line('M97 10H136V28H97ZM110 10V28M123 10V28M136 16H139V22H136', 'secondary', 2, 'inset') +
    cue('rise', solid('M100 13H107V25H100Z', 'hazard'), 280, 220) +
    trace('M104 30V40L100 36M104 40L108 36', 'hazard', 2, 510, 250) +
    note(124, 41, '+3', 'hazard') +
    conductorChain(true)
  );
}

function lastDrop() {
  return (
    mech(72, 42, 0.8) +
    note(19, 43, '0 L', 'hazard') +
    cue('expand', circle(72, 42, 34, 'water', 3), 150, 500) +
    trace('M72 26V6M72 58V78M56 42H36M88 42H108', 'water', 3, 150, 325) +
    move(23, 0, bot(102, 42, 0.7), 275, 420) +
    move(-17, -14, bot(48, 23, 0.7), 275, 420)
  );
}

function breakaway() {
  return (
    planter(72, 43) +
    move(-15, 0, bot(42, 45, 0.85), 0, 325) +
    hit(56, 44, 'hazard', 260, 0.85) +
    trace('M72 44L67 49L74 52L71 58', 'damage', 2, 300, 225) +
    cue('expand', circle(72, 42, 35, 'water', 2), 395, 605) +
    move(36, 0, line('M91 28H101M92 54H102', 'damage', 4), 0, 710) +
    trace('M91 22L101 34M91 34L101 22M92 48L102 60M92 60L102 48', 'reading', 2, 760, 335) +
    note(123, 75, '2.5 m')
  );
}

function grinding() {
  return (
    place(41, 20, nozzle('narrow')) +
    trace('M42 20H96', 'water', 3, 0, 365) +
    bot(108, 20) +
    cue('load', line('M96 37H120', 'hazard', 4), 265, 345) +
    trace('M9 62H47M25 69H49', 'ready', 2, 600, 370) +
    move(-48, 0, mech(68, 61), 555, 455) +
    bot(106, 61, 1.15) +
    hit(93, 61, 'hazard', 980, 1.14) +
    trace('M98 53L114 69M98 69L114 53', 'reading', 3, 1020, 285) +
    note(56, 42, '1.2 s', 'hazard')
  );
}

function basin() {
  return (
    cue('expand', circle(72, 42, 34, 'evolved', 3), 0, 660) +
    mech(72, 42, 0.78) +
    trace('M38 42H17L22 37M17 42L22 47M106 42H127L122 37M127 42L122 47', 'water', 3, 280) +
    move(24, 0, bot(9, 42, 0.62), 280, 720) +
    move(-24, 0, bot(135, 42, 0.62), 280, 720) +
    trace('M18 12L55 29L48 30M126 72L89 55L96 54', 'ready', 2.5, 300) +
    move(-23, -10, chip(51, 26), 300, 770) +
    move(23, 10, chip(93, 58), 300, 770)
  );
}

function patch() {
  return (
    mech(28, 34, 1.12) +
    gauge(7, 58, 'ready', 18, 0) +
    trace('M55 38H82M68 25V51', 'ready', 4) +
    mech(113, 34, 1.12) +
    gauge(91, 58, 'ready', 18, 10) +
    note(70, 77, '+25 HP')
  );
}

function flush() {
  return (
    tank(28, 43, 0, 13) +
    trace('M53 41H88L81 34M88 41L81 48', 'water') +
    tank(113, 43, 7, 13) +
    note(70, 66, '+40 L')
  );
}

export const gearEffects = {
  width,
  reach,
  force: pressure,
  tank: capacity,
  reserve: rack,
  refill: plumbing,
  recycle,
  sprinkler: injection,
  barrier: reinforced,
  helper,
  permit,
  economy: () => coins(false),
  rotor: () => wasp(false),
  ring: () => bell(false),
  gate,
  coil,
  magnet: reel,
  bearings,
  echo,
  rust,
  abrasion,
  bumper,
  kickturn,
  returnJet,
  capacitor,
  breakaway,
  lastDrop,
  grinding,
  wing: () => wasp(true),
  surge: () => bell(true),
  basin,
  rider,
  patch,
  flush,
  voucher: () => coins(true),
} satisfies Record<UpgradeId | FieldCard, () => string>;
