import {
  BACKSTOP,
  HAMMER_MODS,
  compatible,
  MUTATORS,
  NOZZLES,
  NOZZLE_ORDER,
  type Mutator,
  type NozzleId,
} from './nozzles';
import { equip, tune, type NozzlePair } from './nozzle-pair';
import { itemArt, jetPath, replayArt, type ArtKey } from './upgrade-art';

const effects: Record<Mutator, string> = {
  standard: 'Unmodified flow. Keeps the nozzle’s full reach and shove.',
  bank: 'Needle only. Bounce once off a wall. −15% reach, +15% water use.',
  saver: 'Use 20% less water for 30% less shove.',
  gau: HAMMER_MODS.gau.description,
  railgun: HAMMER_MODS.railgun.description,
  backstop:
    `Hammer only. −15% reach. Deal ${BACKSTOP.damage}× damage with a wall or barricade ` +
    `within ${BACKSTOP.distance} tile behind the hull.`,
};

function mountPart(host: HTMLElement, select: HTMLSelectElement) {
  const row = document.createElement('div');
  row.className = 'bench-part';
  const effect = document.createElement('p');
  effect.id = `${select.id}-effect`;
  select.setAttribute('aria-describedby', effect.id);
  row.append(select.parentElement!, effect);
  host.append(row);

  let diagram: SVGSVGElement;
  const replay = () => replayArt(diagram);
  select.addEventListener('focus', replay);
  row.addEventListener('pointerenter', replay);
  return (key: ArtKey, description: string) => {
    if (diagram?.dataset.art === key) return;
    diagram?.remove();
    diagram = itemArt(key, 'demo');
    row.prepend(diagram);
    effect.textContent = description;
    if (!host.closest('[hidden]')) replay();
  };
}

function performanceLine(fitting: NozzleId, modifier: Mutator) {
  const nozzle = NOZZLES[fitting];
  const mod = MUTATORS[modifier];
  const reach = Math.round(100 * nozzle.reach * mod.reach);
  const pressure = Math.round(100 * nozzle.pressure * mod.push);
  if (modifier === 'gau' || modifier === 'railgun')
    return `Reach ${reach}% · ${HAMMER_MODS[modifier].damage} damage · ${mod.consumption} L/shot`;
  const water = Math.round(100 * nozzle.consumption * mod.consumption);
  return `Reach ${reach}% · Pressure ${pressure}% · Flow ${water}%`;
}

function mountAssembly(slot: 0 | 1, change: (apply: typeof equip, value: string) => void) {
  const letter = slot === 0 ? 'a' : 'b';
  const select = document.querySelector<HTMLSelectElement>(`#nozzle-${letter}`)!;
  const mod = document.querySelector<HTMLSelectElement>(`#mutator-${letter}`)!;
  const host = document.createElement('div');
  host.className = 'hose-assembly';
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', `Slot ${letter.toUpperCase()}`);
  select.parentElement!.before(host);
  const status = document.createElement('span');
  status.id = `${select.id}-status`;
  select.before(status);
  host.setAttribute('aria-describedby', status.id);

  const nozzleDemo = mountPart(host, select);
  const patterns = document.createElement('div');
  patterns.className = 'bench-patterns';
  host.append(patterns);
  const alternatives = NOZZLE_ORDER.map((id) => {
    const nozzle = NOZZLES[id];
    select.add(new Option(nozzle.label, id));
    const button = document.createElement('button');
    button.type = 'button';
    button.append(itemArt(`nozzle:${id}`, 'mark'), nozzle.label);
    button.setAttribute('aria-description', nozzle.description);
    button.addEventListener('click', () => change(equip, id));
    patterns.append(button);
    return button;
  });

  const modDemo = mountPart(host, mod);
  for (const [id, part] of Object.entries(MUTATORS)) mod.add(new Option(part.label, id));
  const line = document.createElement('output');
  line.htmlFor.add(select.id, mod.id);
  host.append(line);
  select.addEventListener('change', () => change(equip, select.value));
  mod.addEventListener('change', () => change(tune, mod.value));

  return (pair: NozzlePair) => {
    const fitting = pair.slots[slot];
    const modifier = pair.mutators[slot];
    select.value = fitting;
    for (const option of mod.options)
      option.disabled = compatible(fitting, option.value) !== option.value;
    mod.value = modifier;
    host.dataset.active = String(slot === pair.active);
    status.textContent = slot === pair.active ? 'Active' : 'Standby';
    alternatives.forEach((button, index) => {
      button.setAttribute('aria-pressed', String(NOZZLE_ORDER[index] === fitting));
    });
    nozzleDemo(`nozzle:${fitting}`, NOZZLES[fitting].description);
    modDemo(`mutator:${modifier}`, effects[modifier]);
    line.value = performanceLine(fitting, modifier);
  };
}

function switchLabel(id: NozzleId, modifier: Mutator, label: string) {
  if (modifier === 'gau' || modifier === 'railgun') return MUTATORS[modifier].label;
  if (id !== 'conductor') return label;
  // Match the dial's S for Saver; a pending Field Kit shares this switch's width.
  return modifier === 'saver' ? 'Chain S' : 'Chain';
}

export function mountNozzles(
  pair: NozzlePair,
  onChange: (selection: NozzlePair) => void,
  inField: () => boolean,
  atBench: () => boolean,
) {
  const switcher = document.querySelector<HTMLButtonElement>('#swap-nozzle')!;
  const active = switcher.querySelector('strong')!;
  const standby = switcher.querySelector('small')!;
  const spray = switcher.querySelector('#nozzle-jet')!;
  let stopMark: SVGSVGElement;
  switcher.querySelector('b')!.replaceChildren(itemArt('action:swap', 'mark'));
  const assemblies = ([0, 1] as const).map((slot) =>
    mountAssembly(slot, (apply, value) => {
      if (atBench()) {
        pair = apply(pair, slot, value);
        onChange(pair);
      }
      show();
    }),
  );
  document.getElementById('bench-caption')!.textContent =
    'Pick a nozzle and mutator for each slot. Choosing the other nozzle swaps both fittings. ' +
    'For a chain, soak a group with Street Fan, then switch to Chain Conductor. ' +
    'Readings compare open valves to the standard hose.';

  function show() {
    const id = pair.slots[pair.active];
    const spare = pair.active === 0 ? 1 : 0;
    const other = pair.slots[spare];
    const mod = pair.mutators[pair.active];
    const otherMod = pair.mutators[spare];
    const label = NOZZLES[id].label + (mod === 'standard' ? '' : ` · ${MUTATORS[mod].label}`);
    active.textContent = switchLabel(id, mod, label);
    switcher.dataset.mutator = mod;
    standby.textContent = switchLabel(other, otherMod, NOZZLES[other].label);
    if (otherMod === 'backstop') standby.append((stopMark ??= itemArt('mutator:backstop', 'mark')));
    spray.setAttribute('d', jetPath(id, mod));
    switcher.dataset.nozzle = id;
    switcher.title = label + ': ' + NOZZLES[id].description + ' Edit at the bench between waves.';
    const next =
      NOZZLES[other].label + (otherMod === 'standard' ? '' : ` · ${MUTATORS[otherMod].label}`);
    switcher.setAttribute('aria-label', label + ' equipped. Switch to ' + next);
    for (const render of assemblies) render(pair);
  }

  function swap() {
    if (!inField()) return;
    pair = { ...pair, active: pair.active === 0 ? 1 : 0 };
    show();
    onChange(pair);
  }
  switcher.addEventListener('click', swap);
  show();
  return { swap, current: () => pair };
}
