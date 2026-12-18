import { MUTATORS, NOZZLES, NOZZLE_ORDER, type NozzleId, type Mutator } from './nozzles';
import type { NozzlePair } from './nozzle-pair';

// The same blue ferrule anchors each silhouette. Show the actual spread beyond the tip.
const ferrule = `
  <path fill="#64869b" d="M3 19h27v14H3z"/>
  <path fill="#a2c6d5" d="M3 19h20v5H3z"/>
  <path fill="#fcbb54" d="M12 14h10v24H12z"/>
  <path fill="#ffd994" d="M12 14h10v7H12z"/>
  <path fill="#be743a" d="M12 33h10v5H12z"/>
  <path stroke="#173440" stroke-width="2" d="M7 19v14M23 15v22"/>`;
const tips: Record<NozzleId, string> = {
  narrow: `
    <path fill="#8bb1c4" d="M24 15h13l12 7h12v8H49l-12 7H24z"/>
    <path fill="#e1eff0" d="M24 15h13l12 7h12v3H48l-13-4H24z"/>
    <path fill="#ffb452" d="M54 20h6v12h-6z"/>
    <path stroke="#72e9ff" stroke-width="3" d="M62 26h31"/>
    <path stroke="#d7fbff" stroke-width="2" d="M70 21h11m3 10h6"/>`,
  triple: `
    <path stroke="#72e9ff" stroke-width="3" d="M44 15L87 3M44 26h48M44 37l43 12"/>
    <path fill="#9cbccb" d="M24 11h20v30H24z"/>
    <path stroke="#e1eff0" stroke-width="7" d="M30 17l19-4M30 26h23M30 35l19 4"/>
    <path stroke="#ffb452" stroke-width="5" d="M44 9l2 10M49 21v10M44 43l2-10"/>`,
  wide: `
    <path fill="#367da0" d="M43 16L74 2q17 24 0 48L43 36z"/>
    <path stroke="#72e9ff" stroke-width="3" d="M43 16L72 2M43 21l36-9M43 26h40M43 31l36 9M43 36l29 14"/>
    <path fill="#8bb1c4" d="M24 18L41 6v40L24 34z"/>
    <path fill="#e1eff0" d="M24 18L41 6v9L24 23z"/>
    <path fill="#ffb452" d="M39 6h7v40h-7z"/>`,
  rotary: `
    <path stroke="#72e9ff" stroke-width="3.5" fill="none" d="M47 18C65 2 72 43 91 19M47 34C65 50 72 9 91 33"/>
    <circle cx="34" cy="26" r="18" fill="#6a90a3"/>
    <path fill="#e1eff0" d="M34 14h17v8H34zm0 16h17v8H34z"/>
    <path stroke="#ffb452" stroke-width="5" d="M48 13v10m0 6v10"/>
    <circle cx="31" cy="26" r="9" fill="#20363f"/>
    <circle cx="31" cy="26" r="4" fill="#fcbb54"/>`,
  hammer: `
    <path stroke="#72e9ff" stroke-width="11" d="M52 26h16m6 0h15"/>
    <path stroke="#d7fbff" stroke-width="3" d="M52 23h16m6 0h15"/>
    <path fill="#8bb1c4" d="M24 11h19l7 6v18l-7 6H24z"/>
    <path fill="#e1eff0" d="M24 11h19l7 6H24z"/>
    <path fill="#ffb452" d="M43 11h8v30h-8z"/>
    <path stroke="#20363f" stroke-width="4" d="M29 19v14m7-14v14"/>`,
};

const cartridge = `
  <path fill="#7293a3" d="M7 17h82v18H7z"/>
  <path fill="#d2e7ec" d="M7 17h82v6H7z"/>
  <path stroke="#ffb452" stroke-width="7" d="M15 12v28m66-28v28"/>
  <path fill="#102631" stroke="#90b4c6" stroke-width="3" d="M22 13l6-6h40l6 6v26l-6 6H28l-6-6z"/>`;
const inserts: Record<Mutator, string> = {
  standard: `
    <path stroke="#72e9ff" stroke-width="4" d="M27 26h38"/>
    <path fill="#72e9ff" d="M58 18l11 8-11 8z"/>`,
  bank: `
    <path stroke="#ffb452" stroke-width="4" d="M37 39h22"/>
    <path fill="none" stroke="#72e9ff" stroke-width="4" d="M29 17l19 17 17-17M55 17h10v10"/>`,
  saver: `
    <path fill="#78f6cb" d="M48 10Q38 22 38 29a10 10 0 0 0 20 0Q58 22 48 10"/>
    <path stroke="#143c45" stroke-width="3" d="M42 29h12"/>
    <path stroke="#78f6cb" stroke-width="3" d="M27 26h7m28 0h7"/>`,
};

export function mountBenchArt() {
  const tiles = new Map<string, HTMLElement>();
  function add(row: HTMLElement, id: string, label: string, art: string) {
    const tile = document.createElement('span');
    tile.innerHTML = `<svg viewBox="0 0 96 52" aria-hidden="true">${art}</svg>`;
    tile.append(label);
    row.append(tile);
    tiles.set(id, tile);
  }
  const nozzles = document.getElementById('bench-nozzles')!;
  const mods = document.getElementById('bench-mutators')!;
  for (const id of NOZZLE_ORDER) add(nozzles, id, NOZZLES[id].label, ferrule + tips[id]);
  for (const id of Object.keys(MUTATORS) as Mutator[])
    add(mods, id, MUTATORS[id].label, cartridge + inserts[id]);

  return ({ slots, mutators }: NozzlePair) => {
    for (const [id, tile] of tiles) {
      const a = slots[0] === id || mutators[0] === id;
      const b = slots[1] === id || mutators[1] === id;
      tile.dataset.equipped = a && b ? 'AB' : a ? 'A' : b ? 'B' : '';
    }
  };
}
