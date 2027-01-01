// Local coordinates are in the 144 × 84 instrument plate. Marks use a separate 32-unit grid.
export type Ink =
  | 'deep'
  | 'panel'
  | 'inset'
  | 'line'
  | 'reading'
  | 'secondary'
  | 'water'
  | 'ready'
  | 'evolved'
  | 'damage'
  | 'hazard';
export type Plate = { mark: string; demo: () => string };

export function plate(d: string, demo: () => string) {
  return { mark: `<path d="${d}"/>`, demo };
}

export function line(d: string, ink: Ink = 'reading', width = 2, fill?: Ink) {
  const face = fill ? `var(--${fill})` : 'none';
  return `<path d="${d}" stroke="var(--${ink})" stroke-width="${width}" fill="${face}"/>`;
}

export function solid(d: string, ink: Ink) {
  return `<path d="${d}" fill="var(--${ink})"/>`;
}

export function place(x: number, y: number, body: string, scale = 1) {
  return `<g transform="translate(${x} ${y}) scale(${scale})">${body}</g>`;
}

export function circle(x: number, y: number, radius: number, ink: Ink, width = 2) {
  return `<circle cx="${x}" cy="${y}" r="${radius}" stroke="var(--${ink})" stroke-width="${width}"/>`;
}

export function note(x: number, y: number, value: string, ink: Ink = 'ready') {
  return `<text x="${x}" y="${y}" text-anchor="middle" fill="var(--${ink})">${value}</text>`;
}

// Motion always ends at the authored pose. The static plate needs no animation state.
export type Cue =
  | 'trace'
  | 'impact'
  | 'expand'
  | 'rise'
  | 'load'
  | 'turn'
  | 'slug'
  | 'move'
  | 'pivot'
  | 'orbit'
  | 'kick'
  | 'lob'
  | 'accelerate'
  | 'retarget';

export function cue(effect: Cue, body: string, start = 0, duration = 900) {
  return `<g data-cue="${effect}" data-start="${start}" data-duration="${duration}">${body}</g>`;
}

export function move(dx: number, dy: number, body: string, start = 0, duration = 850) {
  return `<g data-cue="move" data-start="${start}" data-duration="${duration}" data-from="${dx}px,${dy}px">${body}</g>`;
}

export function trace(d: string, ink: Ink = 'water', width = 3, start = 0, duration = 620) {
  const stroke = `<path d="${d}" pathLength="1" stroke="var(--${ink})" stroke-width="${width}"/>`;
  return cue('trace', stroke, start, duration);
}

export function hit(x: number, y: number, ink: Ink = 'ready', start = 570, scale = 1) {
  const flash = line('M-3-7L-6-12M3-6L7-10M-4 5L-9 10M4 6L9 9M-6 0H-11', ink, 2.5);
  return place(x, y, cue('impact', flash, start, 390), scale);
}

export function bot(x: number, y: number, size = 1, ink: Ink = 'damage') {
  return place(
    x,
    y,
    line('M-9-6L-5-10H6L10-6V6L6 10H-6L-9 7ZM-5-10V-13', ink, 2, 'panel') +
      solid('M-6-5H6V-1H-6ZM-8 9H-3V13H-8ZM3 9H8V13H3Z', ink) +
      line('M-4 4H4', 'secondary'),
    size,
  );
}

export function mech(x: number, y: number, size = 1) {
  return place(
    x,
    y,
    line('M-14-10H-9V6H-14ZM-7 7H-1V14H-9ZM4 7H10L12 14H4Z', 'secondary', 2, 'inset') +
      line('M-10-8L-5-13H6L11-7V4L7 9H-7L-10 5Z', 'reading', 2, 'inset') +
      solid('M-4-8H6L8-3H-4Z', 'ready') +
      line('M-1 0H16V5H-1ZM12-1V6', 'water', 2, 'panel'),
    size,
  );
}

export function chip(x: number, y: number, ink: Ink = 'ready', size = 1) {
  return place(x, y, line('M0-8L7 0L0 8L-7 0ZM-7 0H7M0-8V8', ink, 1.75, 'panel'), size);
}

export function gauge(x: number, y: number, ink: Ink, before: number, gain: number) {
  return place(
    x,
    y,
    line('M0 0H44V10H0Z', 'secondary', 1.5, 'deep') +
      line(`M3 5h${before}`, 'secondary', 5) +
      (gain ? cue('load', line(`M${before + 8} 5h${gain}`, ink, 5), 400, 610) : ''),
  );
}

export function tank(x: number, y: number, gain: number, base = 12) {
  return place(
    x,
    y,
    line('M-7-21V-26H7V-21M-16-16L-10-21H10L16-16V17L12 21H-12L-16 17Z', 'reading', 2, 'panel') +
      solid(`M-12 17v-${base}h24v${base}Z`, 'water') +
      (gain ? cue('rise', solid(`M-12 ${17 - base}v-${gain}h24v${gain}Z`, 'ready'), 180, 810) : '') +
      line('M-12 11H-7M-12 4H-7M-12-3H-7M-12-10H-7', 'deep', 1.5),
  );
}

export function barrier(x: number, y: number, scale = 1) {
  return place(
    x,
    y,
    line('M-18-11H18V8H-18ZM-13 8V13M13 8V13M-20 14H20', 'secondary', 2.5, 'inset') +
      line('M-13 3L-8-6M-3 3L2-6M7 3L12-6', 'hazard', 4),
    scale,
  );
}

export function sprinkler(x: number, y: number, scale = 1) {
  return place(
    x,
    y,
    line('M-15 9H15L11 3H-11ZM-3 3V-10H3V3M-10-10H10V-15H-10Z', 'secondary', 2, 'panel') +
      line('M-8-13H8M0-10V1', 'water', 3),
    scale,
  );
}

export function tap(x: number, y: number, scale = 1) {
  return place(
    x,
    y,
    line('M-10 17V-11L-6-15H5L10-11V17M-14 17H14M-12-8H12M-5-19H5M0-19V-15', 'reading', 2, 'inset') +
      line('M-15-3H-10V4H-15ZM10-4H17V5H10ZM-5 0A5 5 0 1 0 5 0A5 5 0 1 0-5 0', 'water', 2.5, 'panel'),
    scale,
  );
}
