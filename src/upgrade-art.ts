import { actionArt } from './art-actions';
import { gearEffects } from './art-gear';
import { enablePreviews } from './art-motion';
import { fittingArt } from './art-nozzles';
import { plate, type Plate } from './art-plate';
import { machineArt, propertyArt } from './art-streets';
import { transportArt } from './art-transports';
import type { Transport } from './landing';
import type { BuildKind, District, EnemyKind, UpgradeId } from './model';
import type { Mutator, NozzleId } from './nozzles';
import { KIT, type FieldCard } from './survivors';
import './upgrade-art.css';

export { jetPath } from './art-nozzles';
export { replayArt } from './art-motion';

export type ArtKey =
  | `upgrade:${UpgradeId}`
  | `field:${FieldCard}`
  | `build:${BuildKind}`
  | `nozzle:${NozzleId}`
  | `mutator:${Mutator}`
  | `enemy:${EnemyKind}`
  | 'enemy:roller'
  | `transport:${Transport}`
  | `objective:${District}:${0 | 1 | 2}`
  | Extract<keyof typeof actionArt, `action:${string}`>;

// Each stamped part has a family silhouette and its own pictogram on a 32-unit grid.
type Stamp = 'jet' | 'works' | 'gear' | 'supply' | 'evolution';
const stamps: Record<UpgradeId | FieldCard, [Stamp, string]> = {
  G01: ['gear', 'M4 13H14V24H4ZM4 9H14M4 28H14M14 18H24V5M20 9L24 5L28 9M6 17H12M6 20H12'],
  G02: ['gear', 'M4 6H9L23 26H28M4 26H9L23 6H28M15 5H17M15 27H17'],
  G03: ['gear', 'M5 17L9 26H23L27 17M7 6V12M13 6V12M19 6V12M25 6V12M13 19L16 22L20 17'],
  G04: ['gear', 'M4 8L12 5L20 8L28 5V24L20 27L12 24L4 27ZM9 19L14 12L19 19L24 12'],
  G05: ['gear', 'M4 6H24V14M4 14H12Q18 14 18 21V27M13 22L18 27L23 22M4 19H9'],
  G06: ['gear', 'M5 5H12V15L15 19V23H5ZM20 5H27V23H17V19L20 15ZM4 27H28'],
  G07: ['gear', 'M5 6H13V12H5ZM9 12V27M17 9H22A7 7 0 0 1 22 23H14L18 19M14 23L18 27'],
  G08: ['gear', 'M5 21V10L9 6H20L24 10V21H5ZM10 13H19M9 21V25M20 21V25M28 13V25H25'],
  G09: ['gear', 'M5 5H18V27H5ZM5 11H18M5 16H18M5 21H18M28 16H22L26 12M22 16L26 20'],
  G10: ['gear', 'M4 6L10 16L4 26M14 6L20 16L14 26M26 6V26M20 16H26'],
  G11: ['gear', 'M4 7H25V21H4ZM9 25V27M21 25V27M15 10L12 16Q15 20 18 16Z'],
  G12: ['gear', 'M16 3L25 11L16 22L7 11ZM7 11H25M16 3V22Q16 29 7 27'],
  G13: ['gear', 'M5 5H27V10H5ZM13 10V16H19V10M8 16H24V21H8ZM5 27H27'],
  G14: ['gear', 'M4 14L16 4L28 14M8 13V27H24V13M16 14V23M12 18H20'],
  G15: ['evolution', 'M4 8H12M20 8H28M8 8V13H24V8M10 13L16 19L22 13M5 26H27M16 19V26'],
  G16: ['evolution', 'M6 16A10 10 0 1 0 26 16A10 10 0 1 0 6 16M16 3V11M16 21V29M3 16H11M21 16H29'],
  G17: ['evolution', 'M11 7H28V21H11ZM15 25V27M24 25V27M4 10H7M2 16H7M16 11L22 14L16 17'],
  G18: ['evolution', 'M5 27H27M16 27V17M11 17H21M14 13Q9 3 4 11M18 13Q23 3 28 11M16 4V8M5 21H11'],
  width: ['jet', 'M13 26H19V21H13ZM16 17V5M11 17L4 8M21 17L28 8'],
  reach: ['jet', 'M4 13H10V19H4ZM14 16H28M22 10L28 16L22 22M14 9H18M14 23H18'],
  force: [
    'jet',
    'M5 23A12 12 0 1 1 27 23M16 20L24 11M14 20A2 2 0 1 0 18 20A2 2 0 1 0 14 20M8 16H9M16 8V9',
  ],
  tank: ['jet', 'M11 8V4H21V8M7 8H25V27H7ZM7 18Q12 14 16 18T25 18'],
  reserve: ['supply', 'M7 6H13V11L15 14V27H5V14L7 11ZM21 5V15M16 10H26M18 27H27'],
  refill: ['jet', 'M16 5Q8 15 8 20A8 8 0 0 0 24 20Q24 15 16 5ZM12 19H20M16 15V23'],
  recycle: ['jet', 'M6 13A10 10 0 0 1 24 10L26 13M26 7V13H20M26 19A10 10 0 0 1 8 22L6 19M6 25V19H12'],
  sprinkler: ['works', 'M8 27H24M16 27V18M12 17H20M14 13Q9 4 4 12M18 13Q23 4 28 12M16 8V4'],
  barrier: ['works', 'M4 10H28V20H4ZM7 20V26M25 20V26M6 20L13 10M13 20L20 10M20 20L27 10'],
  helper: ['gear', 'M6 10H26V25H6ZM16 10V5M14 5H18M12 16V18M20 16V18M3 15V20M29 15V20'],
  permit: ['works', 'M7 5H20L25 10V27H7ZM19 5V11H25M11 18L15 22L21 15'],
  economy: ['works', 'M6 9C6 3 26 3 26 9S6 15 6 9V23C6 29 26 29 26 23V9M6 16C6 22 26 22 26 16'],
  rotor: ['gear', 'M11 12H21L24 18L16 25L8 18ZM3 8H11M21 8H29M7 8V15M25 8V15M14 17H18'],
  ring: ['gear', 'M5 16A11 11 0 1 0 27 16A11 11 0 1 0 5 16M11 16A5 5 0 1 0 21 16A5 5 0 1 0 11 16'],
  gate: ['gear', 'M9 5H5V27H9M23 5H27V27H23M18 6L11 17H21L14 26'],
  coil: ['gear', 'M4 16H9C9 5 24 5 24 12S8 20 8 13S23 5 23 16S8 27 8 20S23 13 23 16H28'],
  echo: [
    'gear',
    'M5 10Q1 16 5 22M10 7Q1 16 10 25M27 10Q31 16 27 22M22 7Q31 16 22 25M16 10L20 16L16 22L12 16Z',
  ],
  rust: [
    'gear',
    'M16 3Q9 12 9 16A7 7 0 0 0 23 16Q23 12 16 3ZM13 16Q13 19 16 19M5 22L11 28H21L27 22M16 24V28',
  ],
  returnJet: ['gear', 'M26 10H12A6 6 0 0 0 12 22H24M20 17L25 22L20 27M24 6L28 10L24 14'],
  capacitor: ['gear', 'M4 8H26V24H4ZM26 13H29V19H26M9 13V19M15 13V19M21 13V19'],
  lastDrop: [
    'gear',
    'M16 11L21 16L16 21L11 16ZM16 8V2M12 6L16 2L20 6M16 24V30M12 26L16 30L20 26M8 16H2L6 12M2 16L6 20M24 16H30L26 12M30 16L26 20',
  ],
  breakaway: [
    'gear',
    'M5 16H27L23 27H9ZM16 15V8M16 11Q10 10 8 5Q15 4 16 11M16 11Q22 10 24 5Q17 4 16 11',
  ],
  grinding: ['evolution', 'M6 22L17 11L23 17L12 28ZM20 5L22 8M27 8L24 11M27 15L30 15M11 20L14 23'],
  abrasion: ['jet', 'M4 13H10V19H4ZM13 16H23M21 12L27 8M23 16H29M21 20L27 24M27 5V7M30 22V24'],
  bumper: ['jet', 'M4 6L14 16L4 26M13 6L23 16L13 26M27 5V27'],
  kickturn: ['jet', 'M26 23H13A8 8 0 0 1 13 7H23M18 2L23 7L18 12M4 23H8M5 28H14'],
  magnet: ['gear', 'M5 6H12V17A4 4 0 0 0 20 17V6H27V17A11 11 0 0 1 5 17ZM5 11H12M20 11H27'],
  bearings: [
    'gear',
    'M4 16A12 12 0 1 1 28 16A12 12 0 1 1 4 16M11 16A5 5 0 1 1 21 16A5 5 0 1 1 11 16M16 7V8M16 24V25M7 16H8M24 16H25M10 10L11 11M21 21L22 22M22 10L21 11M11 21L10 22',
  ],
  basin: ['evolution', 'M4 14Q6 26 16 26T28 14M16 4V18M10 12L16 18L22 12M11 28H21'],
  surge: ['evolution', 'M16 5L12 16H20L16 27M9 10Q4 16 9 22M23 10Q28 16 23 22'],
  wing: ['evolution', 'M13 13H19V19L16 23L13 19ZM9 13L4 10L7 18L10 19M23 13L28 10L25 18L22 19M16 9V6'],
  rider: [
    'evolution',
    'M9 22A3.5 3.5 0 0 0 16 22V4L11 9M16 4L21 9M12 16H3L7 12M3 16L7 20M20 16H29L25 12M29 16L25 20',
  ],
  patch: ['supply', 'M12 5H20V12H27V20H20V27H12V20H5V12H12Z'],
  flush: ['supply', 'M16 4Q8 14 8 19A8 8 0 0 0 24 19Q24 14 16 4ZM12 19Q12 23 16 23'],
  voucher: [
    'supply',
    'M4 8H28V13A3 3 0 0 0 28 19V24H4V19A3 3 0 0 0 4 13ZM19 8V11M19 15V17M19 21V24M9 16H14',
  ],
};

export function upgradePath(id: UpgradeId | FieldCard) {
  return stamps[id][1];
}

function gear(id: UpgradeId | FieldCard) {
  return plate(upgradePath(id), gearEffects[id]);
}

const plates: Record<ArtKey, Plate> = {
  ...actionArt,
  ...fittingArt,
  ...propertyArt,
  ...machineArt,
  ...transportArt,
  'upgrade:width': gear('width'),
  'upgrade:reach': gear('reach'),
  'upgrade:force': gear('force'),
  'upgrade:tank': gear('tank'),
  'upgrade:reserve': gear('reserve'),
  'upgrade:refill': gear('refill'),
  'upgrade:recycle': gear('recycle'),
  'upgrade:sprinkler': gear('sprinkler'),
  'upgrade:barrier': gear('barrier'),
  'upgrade:helper': gear('helper'),
  'upgrade:permit': gear('permit'),
  'upgrade:economy': gear('economy'),
  'field:G01': gear('G01'),
  'field:G02': gear('G02'),
  'field:G03': gear('G03'),
  'field:G04': gear('G04'),
  'field:G05': gear('G05'),
  'field:G06': gear('G06'),
  'field:G07': gear('G07'),
  'field:G08': gear('G08'),
  'field:G09': gear('G09'),
  'field:G10': gear('G10'),
  'field:G11': gear('G11'),
  'field:G12': gear('G12'),
  'field:G13': gear('G13'),
  'field:G14': gear('G14'),
  'field:G15': gear('G15'),
  'field:G16': gear('G16'),
  'field:G17': gear('G17'),
  'field:G18': gear('G18'),
  'field:rotor': gear('rotor'),
  'field:ring': gear('ring'),
  'field:gate': gear('gate'),
  'field:coil': gear('coil'),
  'field:magnet': gear('magnet'),
  'field:bearings': gear('bearings'),
  'field:echo': gear('echo'),
  'field:rust': gear('rust'),
  'field:abrasion': gear('abrasion'),
  'field:bumper': gear('bumper'),
  'field:kickturn': gear('kickturn'),
  'field:returnJet': gear('returnJet'),
  'field:capacitor': gear('capacitor'),
  'field:breakaway': gear('breakaway'),
  'field:lastDrop': gear('lastDrop'),
  'field:grinding': gear('grinding'),
  'field:surge': gear('surge'),
  'field:basin': gear('basin'),
  'field:wing': gear('wing'),
  'field:rider': gear('rider'),
  'field:patch': gear('patch'),
  'field:flush': gear('flush'),
  'field:voucher': gear('voucher'),
};

export function itemArt(key: ArtKey, size: 'mark' | 'demo'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add(`item-${size}`);
  svg.dataset.art = key;
  svg.setAttribute('viewBox', size === 'mark' ? '0 0 32 32' : '0 0 144 84');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  // Only locally authored plate geometry goes into the SVG, never catalogue or player text.
  const art = plates[key];
  svg.innerHTML = size === 'mark' ? art.mark : art.demo();
  if (size === 'demo') enablePreviews();
  return svg;
}

function isFieldCard(id: UpgradeId | FieldCard): id is FieldCard {
  return id in KIT;
}

export function stampUpgrade(button: HTMLButtonElement, id: UpgradeId | FieldCard) {
  const key: ArtKey = isFieldCard(id) ? `field:${id}` : `upgrade:${id}`;
  button.dataset.stamp = stamps[id][0];
  const badge = document.createElement('span');
  badge.className = 'part-stamp';
  badge.setAttribute('aria-hidden', 'true');
  badge.append(itemArt(key, 'mark'), itemArt(key, 'demo'));
  button.prepend(badge);
}
