import type { UpgradeId } from './model';
import type { FieldCard } from './survivors';
import './upgrade-art.css';

// Each stamped part has a family silhouette and its own pictogram on a 32-unit grid.
type Stamp = 'jet' | 'works' | 'gear' | 'supply' | 'evolution';
const stamps: Record<UpgradeId | FieldCard, [Stamp, string]> = {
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
  breakaway: [
    'gear',
    'M5 16H27L23 27H9ZM16 15V8M16 11Q10 10 8 5Q15 4 16 11M16 11Q22 10 24 5Q17 4 16 11',
  ],
  grinding: ['evolution', 'M6 22L17 11L23 17L12 28ZM20 5L22 8M27 8L24 11M27 15L30 15M11 20L14 23'],
  abrasion: ['jet', 'M4 13H10V19H4ZM13 16H23M21 12L27 8M23 16H29M21 20L27 24M27 5V7M30 22V24'],
  bumper: ['jet', 'M4 6L14 16L4 26M13 6L23 16L13 26M27 5V27'],
  kickturn: ['jet', 'M26 23H13A8 8 0 0 1 13 7H23M18 2L23 7L18 12M4 23H8M5 28H14'],
  magnet: ['gear', 'M5 6H12V17A4 4 0 0 0 20 17V6H27V17A11 11 0 0 1 5 17ZM5 11H12M20 11H27'],
  basin: ['evolution', 'M4 14Q6 26 16 26T28 14M16 4V18M10 12L16 18L22 12M11 28H21'],
  surge: ['evolution', 'M16 5L12 16H20L16 27M9 10Q4 16 9 22M23 10Q28 16 23 22'],
  wing: ['evolution', 'M13 13H19V19L16 23L13 19ZM9 13L4 10L7 18L10 19M23 13L28 10L25 18L22 19M16 9V6'],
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

export function stampUpgrade(button: HTMLButtonElement, id: UpgradeId | FieldCard) {
  const [stamp, path] = stamps[id];
  button.dataset.stamp = stamp;
  const badge = document.createElement('span');
  badge.className = 'part-stamp';
  badge.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  const icon = document.createElementNS(svg.namespaceURI, 'path');
  icon.setAttribute('d', path);
  svg.append(icon);
  badge.append(svg);
  button.prepend(badge);
}
