import { nozzle, soakedBot, splashArc } from './art-nozzles';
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
  plate,
  solid,
  sprinkler,
  tank,
  tap,
  trace,
  type Ink,
} from './art-plate';
import { t } from './i18n';

export function clanker(x: number, y: number) {
  return place(
    x,
    y,
    line('M-16-11H16V12H-16ZM0-11V-18M-3-18H3M-12 17H12M-20-4V5M20-4V5', 'reading', 2, 'inset') +
      line('M-7-5V-2M7-5V-2M-5 5H5', 'ready', 3),
  );
}

export function planter(x: number, y: number) {
  return place(
    x,
    y,
    line('M-16 0H16L13 14H-13ZM-17 0V-4H17V0', 'secondary', 2, 'inset') +
      line('M0-4V-12Q0-24 13-22Q11-11 0-11Q-2-19-13-18Q-10-8 0-9', 'ready', 2.5),
  );
}

export function sprayHead() {
  return (
    sprinkler(70, 53) +
    trace('M65 36Q43 1 19 47M75 36Q99 1 121 47M70 34V15', 'water', 3, 0, 690) +
    trace('M65 36Q51 15 38 51M75 36Q89 15 102 51', 'ready', 2, 140, 540) +
    bot(119, 56, 0.75) +
    hit(117, 46, 'water') +
    cue('expand', line('M10 69H43M49 69H58M101 69H130', 'water', 3), 390, 600)
  );
}

function absorb() {
  const sludge = solid('M6 57Q16 49 23 56T39 58Q48 62 37 66H10Q2 66 6 57Z', 'damage');
  return (
    planter(71, 48) +
    sludge +
    move(-25, 9, chip(46, 45, 'damage', 0.68), 70) +
    trace('M22 44Q32 26 52 33L46 26M52 33L43 36', 'ready', 2.5) +
    trace('M128 45Q108 27 89 35L94 28M89 35L98 38', 'ready', 2.5) +
    move(25, 9, chip(98, 47, 'damage', 0.65), 140) +
    line('M49 67H95M105 67H134', 'secondary')
  );
}

function blockade() {
  return (
    line('M7 64H137M6 24H36M42 24H54', 'line') +
    move(-36, 0, bot(51, 45, 1.24), 0, 625) +
    trace('M8 45H32L26 39M32 45L26 51', 'damage') +
    barrier(83, 45, 1.17) +
    hit(63, 39, 'hazard') +
    line('M111 42L123 30L136 42M115 39V60H132V39M121 60V49H126V60', 'secondary')
  );
}

function waterStation() {
  return (
    tap(27, 44, 1.2) +
    trace('M48 44H60Q69 44 69 35V26Q69 17 78 17H108V21') +
    mech(77, 56, 0.82) +
    tank(110, 45, 18, 8)
  );
}

function switchbox() {
  const street = line('M8 10H136V74H8ZM8 42H136M40 10V74M72 10V74M104 10V74', 'line', 1.5);
  const wet = line(
    'M10 12H38V40H10ZM42 12H70V40H42ZM42 44H70V72H42ZM74 44H102V72H74Z',
    'water',
    2,
    'inset',
  );
  const ripples = line('M13 38H24M45 37H53M58 37H64M46 69H61M67 69H77M93 46H99', 'water');
  const box =
    line('M14 18H34V35H14ZM17 35V38M31 35V38', 'reading', 2, 'deep') +
    line('M20 13V18M28 13V18', 'water', 3) +
    solid('M24 20H29L25 25H30L20 33L23 28H18Z', 'hazard');

  // The upper bot is just as close, but the dry tile breaks its circuit.
  return (
    street +
    wet +
    ripples +
    box +
    bot(120, 26, 0.9) +
    bot(88, 58, 0.9) +
    trace('M35 26L45 22L43 29L56 26L52 40L60 37L56 58L68 54L66 61L79 58', 'ready', 3) +
    hit(81, 52, 'reading', 590, 0.85)
  );
}

function spray() {
  return (
    mech(25, 42, 1.25) +
    trace('M46 45H76', 'water', 6, 0, 320) +
    trace('M46 44H76', 'reading', 1.6, 0, 320) +
    soakedBot(82, 44, 320) +
    hit(76, 45, 'ready', 320, 0.7) +
    splashArc(82, 44, 45, 330) +
    soakedBot(127, 44, 620) +
    cue('expand', line('M54 62H93M74 68H108', 'water', 3), 370, 650)
  );
}

// Both strips run left to right. The long run gathers speed; the short one brakes.
function drivePlate(fast: string, braking: string) {
  return (
    line('M7 42H137', 'line', 1.5) +
    cue('accelerate', fast, 0, 1050) +
    move(-24, 0, braking, 0, 1050) +
    cue(
      'expand',
      note(23, 24, t('Glide', 'Разгон')) + note(23, 67, t('Brake', 'Тормоз'), 'hazard'),
      805,
      340,
    ) +
    trace('M122 13L129 20L122 27M130 13L137 20L130 27', 'ready', 3, 780, 360)
  );
}

function guard() {
  const fan = line('M39 32L72 5Q100 33 72 61L39 40Z', 'water', 2, 'inset');
  const core = solid('M39 32L57 19Q75 33 57 50L39 40Z', 'water');
  return (
    move(10, 0, mech(18, 34, 1.1), 0, 205) +
    trace('M34 57H7L13 51M7 57L13 63', 'ready', 2.4, 0, 250) +
    cue('load', fan + core, 0, 205) +
    trace('M40 36H82M40 33L72 13M40 39L72 54', 'reading', 1.7, 0, 200) +
    move(68, 0, line('M46 31H54', 'damage', 4), 0, 155) +
    hit(44, 31, 'ready', 140, 0.84) +
    move(-57, 0, bot(124, 34, 1.05), 180, 610) +
    trace('M90 34H108L102 28M108 34L102 40', 'ready', 2, 220, 550) +
    note(27, 78, t('80 ms', '80 мс'), 'secondary') +
    gauge(51, 68, 'ready', 20, 13) +
    cue('impact', note(119, 78, t('−0.5 s', '−0,5 с')), 410, 350)
  );
}

function pulse() {
  return (
    cue('expand', circle(43, 42, 29, 'water', 3) + circle(43, 42, 20, 'ready'), 0, 560) +
    mech(43, 42, 0.84) +
    move(19, 0, bot(10, 42, 0.72), 260, 610) +
    trace('M56 42H90', 'ready', 2, 230, 290) +
    sprinkler(90, 50, 0.84) +
    cue('expand', circle(90, 44, 15, 'ready'), 495, 340) +
    trace('M93 38Q104 8 116 34M94 39Q106 19 115 41', 'water', 2, 705, 380) +
    bot(117, 44, 0.87) +
    hit(115, 37, 'water', 1030)
  );
}

function glide() {
  return (
    trace('M90 14H49M90 21H61', 'ready', 3, 620, 480) +
    drivePlate(mech(101, 18, 0.9), mech(69, 62, 0.9)) +
    trace('M136 63H92L100 55M92 63L100 71', 'hazard', 3, 230, 510) +
    line('M87 52V74', 'reading', 2.5)
  );
}

function dash() {
  const second = move(-46, 36, mech(118, 22), 620, 430);
  return (
    trace('M8 55H70M8 61H72', 'water', 3, 0, 420) +
    trace('M70 55L105 27M73 61L109 33', 'ready', 3, 620, 430) +
    cue('retarget', bot(73, 58, 0.9), 0, 470) +
    hit(73, 58, 'hazard', 330, 1.35) +
    move(-52, 0, second, 0, 420) +
    note(33, 41, t('12 L', '12 л'), 'water') +
    cue('expand', note(104, 67, t('12 L', '12 л')), 620, 330)
  );
}

function dodge() {
  return (
    line('M9 47H135', 'line') +
    trace('M68 57V34M76 57V34', 'water', 3, 120, 310) +
    move(0, 27, mech(72, 20, 0.9), 120, 310) +
    move(109, 0, line('M11 47H23', 'damage', 5), 0, 930) +
    cue('impact', line('M92 29L99 22L106 29M92 20L99 13L106 20', 'ready', 3), 280, 400) +
    gauge(16, 66, 'ready', 9, 24) +
    note(99, 75, t('−0.5 s', '−0,5 с'))
  );
}

function kickturn() {
  return (
    trace('M13 63H99A21 21 0 0 0 99 21H43L50 14M43 21L50 28', 'water', 3, 0, 1050) +
    cue('kick', mech(29, 21, 0.86), 0, 1050) +
    hit(119, 42, 'ready', 445, 1.2) +
    note(69, 46, t('150 ms', '150 мс'))
  );
}

function ram() {
  return (
    trace('M24 37H7M24 45H12', 'water', 3, 0, 280) +
    move(-20, 0, mech(36, 41, 0.9), 0, 280) +
    move(-15, 0, bot(73, 41, 0.78), 280, 300) +
    move(-13, 0, bot(101, 41, 0.78), 580, 280) +
    move(-10, 0, bot(126, 41, 0.78), 860, 260) +
    hit(50, 41, 'water', 270, 0.85) +
    hit(81, 41, 'hazard', 570, 0.72) +
    hit(109, 41, 'hazard', 850, 0.72) +
    trace('M52 62H80L75 57M80 62L75 67', 'secondary', 2, 280, 300) +
    trace('M83 62H109L104 57M109 62L104 67', 'secondary', 2, 580, 280) +
    cue('impact', note(81, 21, '−8', 'hazard'), 570, 270) +
    cue('impact', note(109, 21, '−8', 'hazard'), 850, 270)
  );
}

function graze() {
  return (
    line('M8 26H133', 'line') +
    move(108, 0, line('M14 26H24', 'damage', 5), 0, 780) +
    trace('M10 47H64M33 53H58', 'water') +
    move(-51, 0, mech(82, 44), 0, 740) +
    hit(66, 27, 'hazard', 290, 0.65) +
    gauge(16, 66, 'ready', 20, 13) +
    note(99, 75, t('−0.25 s', '−0,25 с'))
  );
}

function swap() {
  return (
    place(42, 21, nozzle('narrow')) +
    line('M44 21H96', 'secondary') +
    place(42, 60, nozzle('triple')) +
    trace('M44 60L89 46M44 60H95M44 60L89 74', 'water', 3, 410) +
    trace('M108 20Q138 40 110 61L120 61M110 61V51', 'ready', 3, 0, 500)
  );
}

function service(deployable: boolean) {
  const wrench = line('M8 10L-6-4Q-17-2-16-16L-9-10L-4-15L-11-21Q4-24 2-10L16 4Z', 'reading', 2, 'line');
  const target = deployable ? sprinkler(98, 40, 1.26) : mech(98, 35, 1.32);
  return (
    target +
    place(33, 39, cue('pivot', wrench, 0, 660)) +
    trace('M51 46H69M60 37V55', 'ready', 3, 310) +
    gauge(77, 62, 'ready', 12, 20) +
    note(36, 73, `+${deployable ? 65 : 25} ${t('HP', 'ед.')}`)
  );
}

function refill() {
  return (
    tap(28, 44) +
    trace('M45 45C73 45 63 17 102 17', 'water', 4) +
    tank(106, 44, 23, 7) +
    line('M57 54H75M66 45V63', 'ready', 3)
  );
}

function reserve() {
  return (
    line('M12 30L19 22H37V29H45V62H12ZM23 22V15H35V22M17 37H40', 'reading', 2, 'inset') +
    line('M23 49H34M28 43V55', 'water', 3) +
    trace('M52 42H80L74 36M80 42L74 48') +
    note(65, 66, t('+40 L', '+40 л')) +
    tank(110, 44, 9, 17)
  );
}

function impeller() {
  const vanes = line('M0-4Q8-7 7-14M4 0Q7 8 14 7M0 4Q-8 7-7 14M-4 0Q-7-8-14-7', 'hazard', 3);
  return (
    bot(23, 40, 1.52) +
    hit(40, 40, 'hazard', 120) +
    move(-32, 0, circle(71, 40, 16, 'secondary') + circle(71, 40, 4, 'reading'), 160, 530) +
    move(-32, 0, place(71, 40, cue('turn', vanes, 160, 650)), 160, 530) +
    trace('M91 40H103L98 35M103 40L98 45', 'ready', 2, 610, 300) +
    mech(122, 40) +
    note(71, 75, t('Wave 7+', 'Волна 7+'), 'hazard')
  );
}

function pump() {
  return (
    tap(23, 40) +
    line('M49 10V60H137M49 51L130 17', 'secondary') +
    trace('M49 51L98 17H130', 'ready', 3, 0, 1200) +
    trace('M98 23V60', 'water', 2, 720, 340) +
    note(89, 76, t('1.2 s', '1,2 с')) +
    note(128, 76, t('2 s', '2 с'), 'secondary')
  );
}

function clutch() {
  const plates = line('M-3-15V15M3-15V15M-11 0H-3M3 0H11', 'ready', 3);
  return (
    move(-30, 0, mech(53, 38), 0, 355) +
    place(81, 39, cue('expand', plates, 200, 320)) +
    move(-16, 0, bot(116, 39, 1.54), 360, 610) +
    hit(95, 39, 'hazard', 360, 0.9) +
    trace('M10 61H45M10 68H54', 'water', 2) +
    note(98, 75, t('−1.5 m/s', '−1,5 м/с'))
  );
}

function salvage() {
  return (
    chip(24, 39, 'ready', 1.7) +
    trace('M42 39H75L68 32M75 39L68 46', 'ready') +
    mech(106, 34, 1.15) +
    gauge(83, 58, 'ready', 16, 16) +
    note(56, 66, t('XP', 'Опыт'))
  );
}

function pull(ink: Ink) {
  return (
    trace('M13 20L47 34L42 25M47 34L37 37M131 20L97 34L102 25M97 34L107 37', ink, 2.5) +
    move(-26, -11, chip(41, 31), 170) +
    move(26, -11, chip(103, 31), 170) +
    trace('M18 65L46 51M126 65L98 51', ink, 2.5, 80) +
    move(-22, 10, chip(43, 53), 200) +
    move(22, 10, chip(101, 53), 200)
  );
}

function magnet() {
  return (
    pull('evolved') +
    chip(72, 41, 'evolved', 1.95) +
    line('M67 28V25M77 28V25M67 56V59M77 56V59', 'reading')
  );
}

function cache() {
  return (
    pull('hazard') +
    line('M56 30L72 22L88 30V48L72 56L56 48ZM56 30L72 38L88 30M72 38V56', 'hazard', 2, 'inset') +
    move(0, -13, chip(72, 33, 'hazard', 0.9), 170, 620) +
    cue('impact', note(72, 76, t('+12 XP', '+12 опыта'), 'hazard'), 510, 440)
  );
}

function fragrance() {
  return (
    line('M21 27H43L49 35V61L44 66H20L15 61V35ZM27 27V18H37V27M30 18V12H44', 'reading', 2, 'inset') +
    solid('M19 41H45V60L42 62H22L19 60Z', 'evolved') +
    trace('M47 12L60 8M47 12L63 15M47 12L58 21', 'evolved', 2) +
    trace('M58 44H82L76 38M82 44L76 50', 'ready') +
    cue('impact', note(110, 48, t('+9 CP', '+9 ГО'), 'hazard'), 490, 530)
  );
}

function grant() {
  return (
    clanker(30, 43) +
    trace('M53 43H77L71 37M77 43L71 49', 'ready') +
    cue(
      'impact',
      line('M84 17H132V55H107L94 66V55H84Z', 'ready', 2, 'inset') + note(108, 40, t('+5 CP', '+5 ГО')),
      380,
      590,
    )
  );
}

function works(d: string, demo: () => string) {
  return { mark: `<path transform="scale(1.33333)" stroke-width="1.7" d="${d}"/>`, demo };
}

export const actionArt = {
  'build:planter': works(
    'M4 12h16l-2 8H6zm8 0V7c0-3 5-4 7-4-1 4-3 6-7 6m0 1C8 10 5 8 5 5c4 0 7 2 7 5',
    absorb,
  ),
  'build:barrier': works(
    'M3 7h18v7H3zm3 7v5m12-5v5M5 14l5-7m1 7 5-7m1 7 4-6M3 19H21M6 4H8M16 4H18',
    blockade,
  ),
  'build:sprinkler': works(
    'M6 20h12m-6 0v-8m-4 0h8M3 11c0-3 2-5 5-5m13 5c0-3-2-5-5-5M9 5l3-2 3 2',
    sprayHead,
  ),
  'build:tap': works(
    'M3 10h10c3 0 5 2 5 4v1h-4v-1H3m7-4V5m-4 0h8m2 12c-1 2-2 3-2 4a2 2 0 0 0 4 0c0-1-1-2-2-4Z',
    waterStation,
  ),
  'build:cabinet': works('M4 6H20V19H4ZM8 3V6M16 3V6M7 19V21M17 19V21M13 8L9 13H15L11 17', switchbox),
  'action:spray': plate(
    'M3 21H10V14H3ZM10 15L15 10L18 13L11 20M20 6L23 3M23 10L29 8M23 15L28 17',
    spray,
  ),
  'action:counterjet': plate('M4 13V19H10V13ZM12 16L24 6Q30 16 24 26ZM16 16H23', guard),
  'action:pulse': plate(
    'M11 16A5 5 0 1 1 21 16A5 5 0 1 1 11 16M8 8A11 11 0 0 0 8 24M24 8A11 11 0 0 1 24 24',
    pulse,
  ),
  'action:glide': plate('M4 12H14M8 17H17M3 22H11M17 6L28 16L17 26', glide),
  'action:dash': plate('M3 12H10M3 20H10M10 6L20 16L10 26M19 6L29 16L19 26', dash),
  'action:dodge': plate('M5 19L13 11L21 19M5 11L13 3L21 11M4 26H20L24 23L29 26L24 29L20 26', dodge),
  'action:kickturn': plate('M4 24H20A8 8 0 1 0 20 8H7L12 3M7 8L12 13', kickturn),
  'action:ram': plate('M3 11H11V21H3M12 16H18M20 9L22 4M23 13L29 11M23 19L29 21M20 23L22 28', ram),
  'action:graze': plate('M3 9H16L20 6L24 9L20 12ZM9 26L14 17H25L28 26ZM16 20H22', graze),
  'action:swap': plate('M4 10H27L21 4M27 22H4L10 28', swap),
  'action:use': plate('M5 21V27H27V21M16 4V20L9 13M16 20L23 13', () => service(true)),
  'action:refill': plate(
    'M16 4Q6 16 6 21A10 10 0 0 0 26 21Q26 16 16 4ZM16 24V14L12 18M16 14L20 18',
    refill,
  ),
  'action:reserve': plate('M6 11L11 6H21L26 11V27H6ZM12 6V3H20V6M11 18H21M16 13V23', reserve),
  'action:repair': plate('M10 5A7 7 0 0 0 13 18L23 28L28 23L18 13A7 7 0 0 0 13 4L16 9L11 13L7 9', () =>
    service(false),
  ),
  'action:impeller': plate(
    'M4 16A12 12 0 1 1 28 16A12 12 0 1 1 4 16M13 16A3 3 0 1 1 19 16A3 3 0 1 1 13 16M16 13Q22 11 21 6M19 16Q21 22 26 21M16 19Q10 21 11 26M13 16Q11 10 6 11',
    impeller,
  ),
  'action:pump': plate('M4 26H28M7 25V12H25V25M16 12V5M10 5H22M11 21L16 16L21 21', pump),
  'action:clutch': plate('M4 12V20H12V12ZM12 6V26M20 6V26M20 12H28V20H20M16 10V22', clutch),
  'action:salvage': plate('M16 3L27 16L16 29L5 16ZM5 16H27M16 3V29', salvage),
  'action:magnet': plate(
    'M9 5H14V18A2 2 0 0 0 18 18V5H23V18A7 7 0 1 1 9 18ZM3 11L5 14M29 11L27 14',
    magnet,
  ),
  'action:cache': plate(
    'M4 11L16 5L28 11V23L16 29L4 23ZM4 11L16 17L28 11M16 17V29M10 8L22 14V19',
    cache,
  ),
  'action:fragrance': plate(
    'M8 12H21L24 16V28H5V16ZM12 12V6H17V12M13 6V3H19M23 5L28 3M23 8L28 10M10 19H19',
    fragrance,
  ),
  'action:clanker': plate('M4 6H28V23H17L11 28V23H4ZM11 12V15M21 12V15M13 19H19', grant),
};
