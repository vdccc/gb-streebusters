import type { Point } from './model';
import { itemArt } from './upgrade-art';
import { t } from './i18n';

export function touchLayout() {
  const pointer = matchMedia('(pointer: coarse)');
  const root = document.documentElement;
  const sync = () => root.classList.toggle('touch-play', pointer.matches);
  sync();
  pointer.addEventListener('change', sync);
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') root.classList.add('touch-play');
      else if (!pointer.matches && event.pointerType === 'mouse') root.classList.remove('touch-play');
    },
    { capture: true },
  );
  return () => root.classList.contains('touch-play');
}

type Action = { label: string; press: () => void; release?: (cancelled: boolean) => void };

const actionArt = {
  burst: 'action:counterjet',
  pulse: 'action:pulse',
  glide: 'action:glide',
  dash: 'action:dash',
  use: 'action:use',
} as const;
type TouchAction = keyof typeof actionArt;

export class TouchRig {
  readonly root = document.createElement('div');
  readonly pad = document.createElement('div');
  readonly vector: Point = { x: 0, z: 0 };
  readonly buttons = new Map<string, HTMLButtonElement>();
  private releases: (() => void)[] = [];

  constructor(parent: HTMLElement, actions: Record<TouchAction, Action>) {
    this.root.className = 'touch-rig';
    this.root.hidden = true;
    this.pad.className = 'touch-pad';
    this.pad.setAttribute('role', 'group');
    this.pad.setAttribute('aria-label', t('Movement joystick', 'Джойстик движения'));
    const thumb = document.createElement('span');
    thumb.setAttribute('aria-hidden', 'true');
    const label = document.createElement('small');
    label.textContent = t('Move', 'Двигайся');
    this.pad.append(thumb, label);
    const buttons = document.createElement('div');
    buttons.className = 'touch-actions';

    const vectorAt = ({ clientX, clientY }: PointerEvent) => {
      const area = this.pad.getBoundingClientRect();
      const x = clientX - area.left - area.width / 2;
      const z = clientY - area.top - area.height / 2;
      const distance = Math.hypot(x, z);
      const range = area.width * 0.3;
      const power = distance < 5 ? 0 : Math.min(1, (distance - 5) / (range - 5));
      this.vector.x = distance ? (x / distance) * power : 0;
      this.vector.z = distance ? (z / distance) * power : 0;
      thumb.style.transform = `translate(${this.vector.x * range}px, ${this.vector.z * range}px)`;
    };
    this.bind(
      this.pad,
      vectorAt,
      () => {
        this.vector.x = this.vector.z = 0;
        thumb.style.transform = '';
      },
      vectorAt,
    );

    for (const name of Object.keys(actionArt) as TouchAction[]) {
      const action = actions[name];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'touch-action';
      button.dataset.action = name;
      const caption = document.createElement('span');
      caption.textContent = action.label;
      button.append(itemArt(actionArt[name], 'mark'), caption);
      this.buttons.set(name, button);
      buttons.append(button);

      // Use may open a modal: consume the tap before its click can hit the new surface.
      // Other actions fire on press, except for keyboard and assistive clicks.
      button.addEventListener('click', (event) => {
        if (this.root.hidden || (name !== 'use' && event.detail !== 0)) return;
        action.press();
        action.release?.(false);
      });
      if (name === 'use') continue;

      this.bind(
        button,
        () => {
          button.classList.add('is-held');
          action.press();
        },
        (cancelled) => {
          button.classList.remove('is-held');
          action.release?.(cancelled);
        },
      );
    }
    this.root.append(this.pad, buttons);
    parent.append(this.root);
  }

  private bind(
    node: HTMLElement,
    press: (event: PointerEvent) => void,
    unpress: (cancelled: boolean) => void,
    move?: (event: PointerEvent) => void,
  ) {
    let owner: number | null = null;
    const release = (cancelled = true) => {
      if (owner === null) return;
      const id = owner;
      owner = null;
      if (node.hasPointerCapture(id)) node.releasePointerCapture(id);
      unpress(cancelled);
    };
    this.releases.push(release);
    node.addEventListener('pointerdown', (event) => {
      if (owner !== null || event.button !== 0 || this.root.hidden) return;
      event.preventDefault();
      owner = event.pointerId;
      node.setPointerCapture(owner);
      press(event);
    });
    if (move)
      node.addEventListener('pointermove', (event) => {
        if (event.pointerId === owner) move(event);
      });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      node.addEventListener(type, (event) => {
        if (event.pointerId === owner) release(type !== 'pointerup');
      });
    }
  }

  active(active: boolean) {
    if (this.root.hidden === !active) return;
    this.root.hidden = !active;
    if (!active) this.reset();
  }

  reset() {
    this.releases.forEach((release) => release());
  }
}
