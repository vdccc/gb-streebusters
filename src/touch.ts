import type { Point } from './model';
import { itemArt } from './upgrade-art';
import { t } from './i18n';

const MOBILE_QUERY = '(pointer: coarse), (max-width: 700px), (max-width: 950px) and (max-height: 480px)';

export function touchLayout() {
  const pointer = matchMedia('(pointer: coarse)');
  const mobile = matchMedia(MOBILE_QUERY);
  const root = document.documentElement;
  const sync = () => {
    root.classList.toggle('touch-play', pointer.matches);
    root.classList.toggle('mobile-ui', pointer.matches || mobile.matches);
  };
  sync();
  pointer.addEventListener('change', sync);
  mobile.addEventListener('change', sync);
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') {
        root.classList.add('touch-play', 'mobile-ui');
      } else if (!pointer.matches && event.pointerType === 'mouse') {
        root.classList.remove('touch-play');
        root.classList.toggle('mobile-ui', mobile.matches);
      }
    },
    { capture: true },
  );
  return () => root.classList.contains('touch-play');
}

type Action = { label: string; press: () => void; release?: (cancelled: boolean) => void };

const actionArt = {
  burst: 'action:counterjet',
  pulse: 'action:pulse',
  use: 'action:use',
  tank: 'action:reserve',
} as const;
type TouchAction = keyof typeof actionArt;

type Side = 'move' | 'aim';

export interface TouchHooks {
  prep: () => boolean;
  combat: () => boolean;
  press: (x: number, y: number) => void;
  cancelPress: () => void;
  place: (x: number, y: number) => void;
  counterjet: () => void;
  dash: (direction: Point) => void;
  gliding: () => boolean;
}

interface Stick {
  side: Side;
  pointerId: number;
  anchor: { x: number; y: number };
  node: HTMLElement;
  thumb: HTMLElement;
  range: number;
  mode: 'pending' | 'direct' | 'drag';
  startedAt: number;
  sliding: boolean;
  lastStrongX: number;
  lastStrongY: number;
  lastStrongTime: number;
  reverseLocked: boolean;
}

interface ExtraTap {
  pointerId: number;
  x: number;
  y: number;
  time: number;
  moved: boolean;
}

const DEADZONE = 8;
const PLACE_SLOP = 14;
const RANGE_FACTOR = 0.3;
// Deflection is normalised to the stick's luminous range ring. Small pulls walk;
// pushing past the outer ring engages Glide with a little hysteresis on release.
const SLIDE_ENGAGE = 0.78;
const SLIDE_RELEASE = 0.64;
const REVERSE_POWER = 0.72;
const REVERSE_COS = -0.5;
const REVERSE_WINDOW = 300;
const COAST_WINDOW = 300;
const DOUBLE_TAP_WINDOW = 320;
const TAP_MAX_DURATION = 220;
const TAP_SLOP = 14;

export class TouchRig {
  readonly root = document.createElement('div');
  readonly pad = document.createElement('div');
  readonly aimPad = document.createElement('div');
  readonly actions = document.createElement('div');
  readonly vector: Point = { x: 0, z: 0 };
  readonly aimVector: Point = { x: 0, z: 0 };
  readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly sticks: Partial<Record<Side, Stick>> = {};
  private readonly releases: (() => void)[] = [];
  private pressed: Stick | null = null;
  private extraTap: ExtraTap | null = null;
  private lastTapTime = -Infinity;
  private slideShown = false;
  private slideDirection: Point | null = null;
  private slideEndedAt = -Infinity;

  constructor(
    parent: HTMLElement,
    actions: Record<TouchAction, Action>,
    private readonly hooks: TouchHooks,
  ) {
    this.root.className = 'touch-rig';
    this.root.hidden = true;
    this.root.dataset.sliding = 'false';
    this.root.dataset.slideEngage = String(SLIDE_ENGAGE);
    this.root.dataset.slideRelease = String(SLIDE_RELEASE);
    this.root.dataset.reverseCos = String(REVERSE_COS);
    this.root.dataset.reverseWindow = String(REVERSE_WINDOW);
    this.root.dataset.coastWindow = String(COAST_WINDOW);
    this.root.dataset.doubleTapWindow = String(DOUBLE_TAP_WINDOW);
    const rest = document.createElement('div');
    rest.className = 'touch-rest';
    rest.setAttribute('aria-hidden', 'true');
    const restLabels: [Side, string][] = [
      ['move', t('Move', 'Движение')],
      ['aim', t('Aim + Spray', 'Прицел + струя')],
    ];
    for (const [side, text] of restLabels) {
      const label = document.createElement('span');
      label.className = `touch-rest-label touch-rest-${side}`;
      label.textContent = text;
      rest.append(label);
    }
    this.buildStick(
      this.pad,
      'touch-pad',
      'move',
      t(
        'Movement joystick: drag to walk, push past the ring to slide, reverse while sliding to Counterjet, double-tap while sliding to Dash in the slide direction',
        'Джойстик движения: веди для шага, дальше за кольцо — скольжение, разворот в скольжении — Контрструя, два касания в скольжении — рывок по направлению скольжения',
      ),
      t('Move', 'Движение'),
    );
    this.pad.dataset.sliding = 'false';
    this.pad.dataset.slideEngage = String(SLIDE_ENGAGE);
    this.pad.dataset.slideRelease = String(SLIDE_RELEASE);
    this.buildStick(
      this.aimPad,
      'touch-aim',
      'aim',
      t(
        'Aim and spray joystick: touch the right half and drag to aim and spray',
        'Джойстик прицела и струи: коснись правой половины и веди — прицел и струя',
      ),
      t('Aim + Spray', 'Прицел + струя'),
    );
    this.actions.className = 'touch-actions';

    for (const name of Object.keys(actionArt) as TouchAction[]) {
      const action = actions[name];
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'touch-action';
      button.dataset.action = name;
      if (name === 'tank') button.hidden = true;
      const caption = document.createElement('span');
      caption.textContent = action.label;
      button.append(itemArt(actionArt[name], 'mark'), caption);
      this.buttons.set(name, button);
      this.actions.append(button);

      // Use and tank are one-shot actions: consume the tap before a modal can open
      // underneath it. Other actions fire on press, except for keyboard and assistive clicks.
      button.addEventListener('click', (event) => {
        if (this.root.hidden || (name !== 'use' && name !== 'tank' && event.detail !== 0)) return;
        action.press();
        action.release?.(false);
      });
      if (name === 'use' || name === 'tank') continue;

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
    const tip = document.createElement('p');
    tip.className = 'touch-tip';
    tip.setAttribute('role', 'status');
    tip.textContent = t(
      'Left: drag to walk, push further to slide, reverse while sliding to Counterjet, double-tap while sliding to Dash that way · Right: drag to aim and spray',
      'Слева: веди — шаг, дальше — скольжение, разворот в скольжении — Контрструя, два касания в скольжении — рывок по направлению скольжения · Справа: веди — прицел и струя',
    );
    this.root.append(rest, this.pad, this.aimPad, this.actions, tip);
    parent.append(this.root);

    window.addEventListener('pointerdown', (event) => this.touchDown(event), { capture: true });
    window.addEventListener('pointermove', (event) => this.touchMove(event), { capture: true });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      window.addEventListener(type, (event) => this.touchUp(event, type === 'pointerup'), {
        capture: true,
      });
    }
  }

  get directAim(): { x: number; y: number } | null {
    const aim = this.sticks.aim;
    return aim?.mode === 'direct' ? aim.anchor : null;
  }

  get aiming() {
    return this.sticks.aim?.mode === 'drag';
  }

  get moveDragging() {
    return this.sticks.move?.mode === 'drag';
  }

  /** True while the left stick is pushed past the outer slide ring. */
  get sliding() {
    return this.sticks.move?.sliding ?? false;
  }

  setActionCount(count: number) {
    const value = String(count);
    if (this.actions.dataset.count !== value) this.actions.dataset.count = value;
  }

  private buildStick(
    node: HTMLElement,
    className: string,
    side: Side,
    ariaLabel: string,
    caption: string,
  ) {
    node.className = className;
    node.dataset.stick = side;
    node.setAttribute('role', 'group');
    node.setAttribute('aria-label', ariaLabel);
    node.setAttribute('aria-hidden', 'true');
    const thumb = document.createElement('span');
    thumb.setAttribute('aria-hidden', 'true');
    const label = document.createElement('small');
    label.textContent = caption;
    node.append(thumb, label);
  }

  private stickFor(pointerId: number) {
    const move = this.sticks.move;
    if (move?.pointerId === pointerId) return move;
    const aim = this.sticks.aim;
    if (aim?.pointerId === pointerId) return aim;
    return undefined;
  }

  private blocked() {
    return Boolean(this.root.hidden || this.root.parentElement?.dataset.mobileDrawer);
  }

  private touchDown(event: PointerEvent) {
    if (event.pointerType !== 'touch' || this.blocked()) return;
    const target = event.target;
    if (!(target instanceof HTMLCanvasElement) || target.id !== 'street') return;
    const side: Side = event.clientX < innerWidth / 2 ? 'move' : 'aim';
    if (side === 'move') {
      if (!this.hooks.combat()) {
        this.slideDirection = null;
        this.slideEndedAt = -Infinity;
      }
      const double = this.hooks.combat() && this.consumeDoubleTap(event.timeStamp);
      if (double) {
        const direction = this.slideDashDirection(event.timeStamp);
        if (direction) {
          event.preventDefault();
          this.hooks.dash(direction);
          return;
        }
      }
      if (this.sticks.move) {
        event.preventDefault();
        this.extraTap = {
          pointerId: event.pointerId,
          x: event.clientX,
          y: event.clientY,
          time: event.timeStamp,
          moved: false,
        };
        return;
      }
    }
    if (this.sticks[side]) return;
    event.preventDefault();
    const node = side === 'move' ? this.pad : this.aimPad;
    const mode: Stick['mode'] = this.hooks.prep() ? 'pending' : side === 'aim' ? 'direct' : 'drag';
    const stick: Stick = {
      side,
      pointerId: event.pointerId,
      anchor: { x: event.clientX, y: event.clientY },
      node,
      thumb: node.querySelector('span')!,
      range: 0,
      mode,
      startedAt: event.timeStamp,
      sliding: false,
      lastStrongX: 0,
      lastStrongY: 0,
      lastStrongTime: -Infinity,
      reverseLocked: false,
    };
    this.sticks[side] = stick;
    if (mode !== 'pending') this.show(stick);
    if (mode === 'direct') {
      this.pressed = stick;
      this.hooks.press(event.clientX, event.clientY);
    }
  }

  private touchMove(event: PointerEvent) {
    if (event.pointerType !== 'touch') return;
    const extra = this.extraTap;
    if (extra?.pointerId === event.pointerId) {
      if (Math.hypot(event.clientX - extra.x, event.clientY - extra.y) > TAP_SLOP) extra.moved = true;
      return;
    }
    const stick = this.stickFor(event.pointerId);
    if (!stick) return;
    event.preventDefault();
    const dx = event.clientX - stick.anchor.x;
    const dy = event.clientY - stick.anchor.y;
    const distance = Math.hypot(dx, dy);
    if (stick.mode === 'pending') {
      if (distance < PLACE_SLOP) return;
      this.show(stick);
      stick.mode = 'drag';
    } else if (stick.mode === 'direct') {
      if (distance <= DEADZONE) return;
      stick.mode = 'drag';
      if (this.pressed === stick) {
        this.pressed = null;
        this.hooks.cancelPress();
      }
    }
    const raw = distance > DEADZONE ? Math.min(1, distance / stick.range) : 0;
    const ux = distance ? dx / distance : 0;
    const uz = distance ? dy / distance : 0;
    if (stick.side === 'move') {
      const live = this.hooks.combat();
      if (live) this.updateMoveGesture(stick, ux, uz, raw, event.timeStamp);
      else if (stick.sliding) {
        stick.sliding = false;
        stick.reverseLocked = false;
        stick.lastStrongTime = -Infinity;
        this.slideDirection = null;
        this.slideEndedAt = -Infinity;
        this.setSliding(false);
      }
      const magnitude = live ? (stick.sliding ? 1 : Math.min(1, raw / SLIDE_ENGAGE)) : raw;
      this.vector.x = ux * magnitude;
      this.vector.z = uz * magnitude;
    } else {
      this.aimVector.x = ux * raw;
      this.aimVector.z = uz * raw;
    }
    const travel = Math.min(1, distance / stick.range);
    stick.thumb.style.transform = `translate(${ux * travel * stick.range}px, ${uz * travel * stick.range}px)`;
  }

  private updateMoveGesture(stick: Stick, ux: number, uz: number, power: number, now: number) {
    if (!stick.sliding) {
      if (power < SLIDE_ENGAGE) return;
      stick.sliding = true;
      stick.reverseLocked = false;
      this.slideDirection = { x: ux, z: uz };
      this.setSliding(true);
    } else if (power < SLIDE_RELEASE) {
      stick.sliding = false;
      stick.reverseLocked = false;
      this.slideEndedAt = now;
      this.setSliding(false);
      return;
    }
    this.slideDirection = { x: ux, z: uz };
    if (power < REVERSE_POWER) return;
    if (
      !stick.reverseLocked &&
      Number.isFinite(stick.lastStrongTime) &&
      now - stick.lastStrongTime <= REVERSE_WINDOW &&
      ux * stick.lastStrongX + uz * stick.lastStrongY <= REVERSE_COS
    ) {
      stick.reverseLocked = true;
      this.hooks.counterjet();
    }
    stick.lastStrongX = ux;
    stick.lastStrongY = uz;
    stick.lastStrongTime = now;
  }

  private setSliding(on: boolean) {
    if (this.slideShown === on) return;
    this.slideShown = on;
    this.root.classList.toggle('is-sliding', on);
    this.pad.classList.toggle('is-sliding', on);
    const value = String(on);
    this.root.dataset.sliding = value;
    this.pad.dataset.sliding = value;
  }

  private consumeDoubleTap(time: number) {
    if (!Number.isFinite(this.lastTapTime) || time - this.lastTapTime > DOUBLE_TAP_WINDOW) return false;
    this.lastTapTime = -Infinity;
    return true;
  }

  private slideDashDirection(now: number): Point | null {
    if (!this.hooks.combat() || !this.slideDirection) return null;
    if (this.sticks.move?.sliding) return { ...this.slideDirection };
    if (now - this.slideEndedAt > COAST_WINDOW || !this.hooks.gliding()) return null;
    return { ...this.slideDirection };
  }

  private touchUp(event: PointerEvent, released: boolean) {
    if (event.pointerType !== 'touch') return;
    const extra = this.extraTap;
    if (extra?.pointerId === event.pointerId) {
      this.extraTap = null;
      if (
        released &&
        !extra.moved &&
        event.timeStamp - extra.time <= TAP_MAX_DURATION &&
        this.slideDashDirection(event.timeStamp)
      )
        this.lastTapTime = event.timeStamp;
      return;
    }
    const stick = this.stickFor(event.pointerId);
    if (!stick) return;
    if (
      released &&
      stick.side === 'move' &&
      event.timeStamp - stick.startedAt <= TAP_MAX_DURATION &&
      Math.hypot(event.clientX - stick.anchor.x, event.clientY - stick.anchor.y) <= TAP_SLOP &&
      this.slideDashDirection(event.timeStamp)
    )
      this.lastTapTime = event.timeStamp;
    this.releaseStick(stick, !released, event.clientX, event.clientY, event.timeStamp);
  }

  private show(stick: Stick) {
    stick.node.style.left = `${stick.anchor.x}px`;
    stick.node.style.top = `${stick.anchor.y}px`;
    stick.node.classList.add('is-held');
    stick.node.setAttribute('aria-hidden', 'false');
    if (!stick.range) {
      const width = stick.node.getBoundingClientRect().width;
      stick.range = Math.max(24, width * RANGE_FACTOR);
    }
    this.root.classList.add(`is-${stick.side}-held`, 'is-used');
  }

  private releaseStick(
    stick: Stick,
    cancelled: boolean,
    x = stick.anchor.x,
    y = stick.anchor.y,
    releasedAt?: number,
  ) {
    if (this.sticks[stick.side] !== stick) return;
    delete this.sticks[stick.side];
    if (stick.side === 'move') {
      if (stick.sliding) {
        if (!cancelled && releasedAt !== undefined) this.slideEndedAt = releasedAt;
        else {
          this.slideDirection = null;
          this.slideEndedAt = -Infinity;
        }
      }
      stick.sliding = false;
      stick.reverseLocked = false;
      stick.lastStrongTime = -Infinity;
      this.setSliding(false);
    }
    const vector = stick.side === 'move' ? this.vector : this.aimVector;
    vector.x = 0;
    vector.z = 0;
    stick.thumb.style.transform = '';
    stick.node.classList.remove('is-held');
    stick.node.setAttribute('aria-hidden', 'true');
    stick.node.style.left = '';
    stick.node.style.top = '';
    this.root.classList.remove(`is-${stick.side}-held`);
    if (this.pressed === stick) this.pressed = null;
    if (cancelled) this.hooks.cancelPress();
    else if (stick.mode === 'pending') this.hooks.place(x, y);
  }

  private bind(
    node: HTMLElement,
    press: (event: PointerEvent) => void,
    unpress: (cancelled: boolean) => void,
  ) {
    let owner: number | null = null;
    const release = (cancelled = true) => {
      if (owner === null) return;
      const id = owner;
      owner = null;
      node.classList.remove('is-held');
      if (node.hasPointerCapture(id)) node.releasePointerCapture(id);
      unpress(cancelled);
    };
    this.releases.push(release);
    node.addEventListener('pointerdown', (event) => {
      if (owner !== null || event.button !== 0 || this.root.hidden) return;
      event.preventDefault();
      owner = event.pointerId;
      node.classList.add('is-held');
      node.setPointerCapture(owner);
      press(event);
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
    this.extraTap = null;
    this.lastTapTime = -Infinity;
    this.slideDirection = null;
    this.slideEndedAt = -Infinity;
    this.releases.forEach((release) => release());
    for (const side of ['move', 'aim'] as const) {
      const stick = this.sticks[side];
      if (stick) this.releaseStick(stick, true);
    }
    this.setSliding(false);
  }
}
