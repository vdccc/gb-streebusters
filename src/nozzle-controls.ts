import { mountBenchArt } from './bench-art';
import { MUTATORS, NOZZLES, NOZZLE_ORDER, type NozzleId } from './nozzles';
import { equip, tune, type NozzlePair } from './nozzle-pair';

// Side silhouettes of each jet pattern, inset against the blue hose ferrule.
const jets: Record<NozzleId, string> = {
  narrow: 'M12 12H34',
  triple: 'M12 10L32 4M12 12H34M12 14L32 20',
  wide: 'M12 10L26 2M12 11L30 7M12 12H31M12 13L30 17M12 14L26 22',
  rotary: 'M12 9C20 0 25 21 34 10M12 15C20 24 25 3 34 14',
  hammer: 'M12 9H19M12 12H19M12 15H19M24 9H30M24 12H30M24 15H30',
};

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
  const selectors = [
    document.querySelector<HTMLSelectElement>('#nozzle-a')!,
    document.querySelector<HTMLSelectElement>('#nozzle-b')!,
  ] as const;

  const mods = [
    document.querySelector<HTMLSelectElement>('#mutator-a')!,
    document.querySelector<HTMLSelectElement>('#mutator-b')!,
  ] as const;

  const markFittings = mountBenchArt();

  function show() {
    markFittings(pair);
    const id = pair.slots[pair.active];
    const other = pair.slots[pair.active === 0 ? 1 : 0];
    const mod = pair.mutators[pair.active];
    const label = NOZZLES[id].label + (mod === 'standard' ? '' : ' · ' + MUTATORS[mod].label);
    active.textContent = label;
    switcher.dataset.mutator = mod;
    standby.textContent = NOZZLES[other].label;
    spray.setAttribute('d', jets[id]);
    switcher.dataset.nozzle = id;
    switcher.title = label + ': ' + NOZZLES[id].description + ' Edit at the bench between waves.';
    switcher.setAttribute('aria-label', label + ' equipped. Switch to ' + NOZZLES[other].label);
    for (const i of [0, 1] as const) {
      const fitting = pair.slots[i];
      selectors[i].value = fitting;
      mods[i].value = pair.mutators[i];
      mods[i].querySelector<HTMLOptionElement>('[value=bank]')!.disabled = fitting !== 'narrow';
      selectors[i].title = NOZZLES[fitting].description;
      selectors[i].parentElement!.dataset.active = String(i === pair.active);
    }
  }

  for (const slot of [0, 1] as const) {
    const select = selectors[slot];
    for (const id of NOZZLE_ORDER) {
      const option = new Option(NOZZLES[id].label, id);
      option.title = NOZZLES[id].description;
      select.add(option);
    }
    for (const [id, mod] of Object.entries(MUTATORS)) mods[slot].add(new Option(mod.label, id));
    mods[slot].addEventListener('change', () => {
      if (atBench()) {
        pair = tune(pair, slot, mods[slot].value);
        onChange(pair);
      }
      show();
    });
    select.addEventListener('change', () => {
      if (atBench()) {
        pair = equip(pair, slot, select.value);
        onChange(pair);
      }
      show();
    });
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
