export type PulseMode = 'pulse' | 'counterjet';

export const readPulseMode = (value: unknown): PulseMode =>
  value === 'counterjet' ? 'counterjet' : 'pulse';

const modules = {
  pulse: 'Radial blast. Strongest near the mech; weaker at the edge.',
  counterjet: 'Brief forward deflection instead of the blast. Same water and recharge.',
} satisfies Record<PulseMode, string>;

export function mountPulseMode(
  bench: HTMLElement,
  initial: unknown,
  canFit: () => boolean,
  onChange: (mode: PulseMode) => void,
) {
  let mode = readPulseMode(initial);
  const label = document.createElement('label');
  label.className = 'pulse-fitting';
  label.textContent = 'Pulse module';
  const select = document.createElement('select');
  select.id = 'pulse-mode';
  select.setAttribute('aria-label', 'Pulse module');
  select.setAttribute('aria-describedby', 'pulse-mode-hint');
  select.add(new Option('Pulse', 'pulse'));
  select.add(new Option('Counterjet', 'counterjet'));
  const hint = document.createElement('small');
  hint.id = 'pulse-mode-hint';
  label.append(select, hint);
  bench.append(label);

  const show = () => {
    select.value = mode;
    hint.textContent = modules[mode];
  };
  select.addEventListener('change', () => {
    if (canFit()) {
      mode = readPulseMode(select.value);
      onChange(mode);
    }
    show();
  });
  show();
  return { current: () => mode };
}
