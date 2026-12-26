import { Bearings } from './bearings';
import { Desk, type PausePanel, type Settings } from './desk';
import { Dashboard } from './dashboard';
import { Game, STEP } from './game';
import { BurstMeter } from './burst-meter';
import { BuildGuide } from './build-guide';
import type { BuildKind, Input, Phase, Point, UpgradeId } from './model';
import { Sound } from './sound';
import { packagedMusic } from './music-assets';
import { itemArt } from './upgrade-art';
import { Practice } from './practice';
import { mountCatalogue } from './catalogue';
import { Streets } from './view';
import { graphicsMode } from './graphics';
import { mountNozzles } from './nozzle-controls';
import { readPair, type NozzlePair } from './nozzle-pair';
import { FieldKitHUD } from './survivors-ui';
import { TankRack } from './tank-rack';
import './style.css';
import './touch.css';
import './title-screen.css';
import './placement.css';
import './hose-loadout.css';
import './dash-instruments.css';
import './dashboard.css';
import { TouchRig, touchLayout } from './touch';

const DEFAULT_SETTINGS: Settings = {
  volume: 0.6,
  sensitivity: 1,
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  subtitles: true,
  graphics: 'auto',
};
const STORAGE = 'streetbusters.v1';
const BINDINGS: Record<string, BuildKind | undefined> = {
  Digit1: 'planter',
  Digit2: 'barrier',
  Digit3: 'sprinkler',
  Digit4: 'tap',
  Digit5: 'cabinet',
};
const MOVEMENT: Readonly<Record<string, readonly [number, number] | undefined>> = {
  KeyW: [0, -1],
  KeyA: [-1, 0],
  KeyS: [0, 1],
  KeyD: [1, 0],
  ArrowUp: [0, -1],
  ArrowLeft: [-1, 0],
  ArrowDown: [0, 1],
  ArrowRight: [1, 0],
};
const DOUBLE_TAP_MS = 250;
const LIVE: Readonly<Partial<Record<Phase, true>>> = {
  prep: true,
  combat: true,
  upgrade: true,
};

function load<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(`${STORAGE}.${key}`);
    return value === null ? fallback : (JSON.parse(value) as T);
  } catch {
    return fallback;
  }
}

function save(key: string, value: Settings | NozzlePair | string | number | boolean) {
  try {
    localStorage.setItem(`${STORAGE}.${key}`, JSON.stringify(value));
  } catch {
    // The shift remains playable when browser storage is disabled.
  }
}

function startStreet(canvas: HTMLCanvasElement, streets: Streets, query: URLSearchParams) {
  const pin = query.get('route') ?? '';
  const fixedRoute = /^[1-6]$/.test(pin) ? Number(pin) : undefined;
  const sound = new Sound(query.get('music') === '0' ? null : packagedMusic);
  const fieldKit = new FieldKitHUD(openFieldDraft);
  const preview = new Game();
  const settings = { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>('settings', {}) };
  settings.graphics = graphicsMode(settings.graphics);
  streets.setGraphics(settings.graphics);
  const best = { normal: load('best', 0), short: load('shortBest', 0) };
  let game: Game | null = null;
  let paused: PausePanel | null = null;
  let helper = false;
  let endingRecorded = false;
  let pointer: Point | null = null;
  let mouseOnStreet = false;
  let aimAt: Point | null = null;
  let elapsed = 0;
  let previous = performance.now();
  const keys = new Set<string>();
  let lastTap = '';
  let tapTime = 0;
  let dashDirection: readonly [number, number] | undefined;
  const input: Input = {
    x: 0,
    z: 0,
    aim: { x: 0.5, z: 4.5 },
    spray: false,
    refill: false,
    burst: false,
    pulse: false,
    glide: false,
    dash: false,
  };

  const isTouch = touchLayout();
  const buildGuide = new BuildGuide();
  let touchAim: { id: number; x: number; y: number; aimX: number; aimY: number; place: boolean } | null =
    null;
  let overview = false;
  let touchGlide = false;
  const mapView = document.querySelector<HTMLButtonElement>('#map-view')!;
  const bearings = new Bearings(streets);
  const drafting = () => Boolean(game?.survivors.choices.length);
  function openFieldDraft() {
    if (!inField() || !game?.openFieldDraft()) return;
    sound.unlock();
    clearInput('draft');
    fieldKit.draw(game);
  }

  function firePulse() {
    if (game?.phase !== 'combat' || paused || helper || drafting()) return;
    sound.unlock();
    input.pulse = true;
    focusStreet();
  }
  const dashboard = new Dashboard(firePulse);
  const pair = readPair(load('nozzlePair', null), load('nozzle', null));
  const practice = new Practice(
    preview,
    streets,
    () => sound.unlock(),
    () => {
      elapsed = 0;
      previous = performance.now();
    },
  );
  practice.select(pair.slots[pair.active]);
  const catalogue = mountCatalogue(
    document.querySelector<HTMLButtonElement>('#open-equipment')!,
    document.getElementById('pause-equipment')!,
  );
  dashboard.nozzlePair(pair);
  const nozzles = mountNozzles(
    pair,
    (pair) => {
      save('nozzlePair', pair);
      dashboard.nozzlePair(pair);
      applyHose(pair);
      if (!paused) focusStreet();
    },
    inField,
    atBench,
  );

  const impellerReady = document.getElementById('impeller-ready')!;
  impellerReady.append(itemArt('action:impeller', 'mark'));
  const impellerWork = document.querySelector<HTMLFieldSetElement>('#impeller-work')!;
  const impellerStatus = document.getElementById('impeller-status')!;
  const impellerButtons = impellerWork.querySelectorAll<HTMLButtonElement>('[data-impeller]');
  let shownImpeller = '';
  for (const button of impellerButtons) {
    button.prepend(
      itemArt(button.dataset.impeller === 'pump' ? 'action:pump' : 'action:clutch', 'mark'),
    );
    button.addEventListener('click', () => {
      const choice = button.dataset.impeller;
      if (atBench() && (choice === 'pump' || choice === 'clutch') && game?.fitImpeller(choice)) {
        drawImpeller();
        document.getElementById('close-bench')?.focus({ preventScroll: true });
      }
    });
  }

  function drawImpeller() {
    const carried = game?.survivors.impeller === 'carried';
    if (impellerReady.hidden === carried) impellerReady.hidden = !carried;
    const fitting = atBench() ? (game?.survivors.impeller ?? '') : '';
    if (fitting === shownImpeller) return;
    shownImpeller = fitting;
    const available = fitting === 'carried';
    impellerWork.hidden = !available && fitting !== 'pump' && fitting !== 'clutch';
    if (impellerWork.hidden) return;
    impellerStatus.textContent = available
      ? 'One part, one permanent fitting.'
      : fitting === 'pump'
        ? 'Booster Pump installed.'
        : 'Ram Clutch installed.';
    for (const button of impellerButtons) {
      button.disabled = !available;
      button.dataset.installed = String(button.dataset.impeller === fitting);
    }
  }

  function atBench() {
    return paused === 'bench' && game?.phase === 'prep';
  }

  function applyHose(pair: NozzlePair) {
    if (!game) return;
    game.stopHose();
    game.player.nozzle = pair.slots[pair.active];
    game.player.mutator = pair.mutators[pair.active];
  }

  function clearTouchAim() {
    if (!touchAim) return;
    const { id } = touchAim;
    touchAim = null;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    input.spray = false;
  }

  function setOverview(next: boolean) {
    overview = next;
    buildGuide.reset();
    clearTouchAim();
    aimAt = null;
    mapView.setAttribute('aria-pressed', String(next));
    focusStreet();
  }
  mapView.addEventListener('click', () => setOverview(!overview));

  function useField() {
    if (!game || paused || helper || drafting()) return;
    if (game.interact()) {
      clearInput();
      helper = true;
    }
  }

  function inField() {
    return !paused && !helper && !drafting() && (game?.phase === 'prep' || game?.phase === 'combat');
  }

  const thrusterControl = {
    label: 'Glide',
    press: () => {
      if (!inField()) return;
      sound.unlock();
      touchGlide = true;
    },
    release: () => {
      touchGlide = false;
    },
  };

  function pressBurst() {
    if (game?.phase !== 'combat' || paused || helper || drafting()) return;
    sound.unlock();
    // Instant shots use the pointer's actual position rather than its eased hose aim.
    if (aimAt) Object.assign(input.aim, aimAt);
    input.burst = true;
  }

  const dashControl = {
    label: 'Dash',
    press: () => {
      if (game?.phase !== 'combat' || !inField()) return;
      sound.unlock();
      input.dash = true;
    },
    release: (cancelled: boolean) => {
      if (cancelled) input.dash = false;
    },
  };

  const rig = new TouchRig(document.getElementById('hud')!, {
    burst: {
      label: 'Counterjet',
      press: pressBurst,
    },
    pulse: {
      label: 'Pulse',
      press: () => {
        if (game?.phase === 'combat') input.pulse = true;
      },
    },
    glide: thrusterControl,
    dash: dashControl,
    use: {
      label: 'Use',
      press: () => {
        sound.unlock();
        useField();
      },
    },
  });
  const pulseText = rig.buttons.get('pulse')!.querySelector('span')!;
  const burstMeter = new BurstMeter(document.getElementById('hud')!, rig.buttons.get('burst')!);
  const glideButton = rig.buttons.get('glide')!;
  glideButton.setAttribute('aria-label', 'Hold to glide');
  const dashButton = rig.buttons.get('dash')!;
  dashButton.setAttribute('aria-describedby', 'dash-status');

  function syncGlide(button: HTMLButtonElement, player: Game['player'], available = true) {
    if (button.disabled === available) button.disabled = !available;
    const state = player.thrusting
      ? 'thrust'
      : player.gliding
        ? 'coast'
        : player.water <= 0
          ? 'dry'
          : 'ready';
    if (button.dataset.glide !== state) button.dataset.glide = state;
  }

  function clearInput(reason: 'all' | 'phase' | 'draft' = 'all') {
    keys.clear();
    lastTap = '';
    dashDirection = undefined;
    clearTouchAim();
    if (reason !== 'phase') rig.reset();
    input.spray = false;
    input.burst = false;
    input.pulse = false;
    input.glide = false;
    input.dash = false;
    touchGlide = false;
    elapsed = 0;
    const active = game;
    if (active) {
      active.stopHose();
      active.player.thrusting = false;
      active.player.moving = false;
    }
  }

  function focusStreet() {
    canvas.focus({ preventScroll: true });
  }

  function begin(
    short: boolean,
    route = fixedRoute ?? 1 + Math.floor(Math.random() * 6),
    start: Game['start'] = 'campaign',
  ) {
    practice.stop();
    clearInput();
    setOverview(false);
    game = new Game(short, undefined, false, route, start);
    applyHose(nozzles.current());
    aimAt = null;
    pointer = null;
    Object.assign(input.aim, game.player.aim);
    paused = null;
    helper = false;
    endingRecorded = false;
    if (navigator.userActivation?.hasBeenActive) sound.unlock();
    focusStreet();
  }

  function pause(panel: PausePanel = 'settings') {
    if (!game || !LIVE[game.phase] || paused || helper || drafting()) return;
    if (panel === 'bench' && game.phase !== 'prep') return;
    clearInput();
    paused = panel;
  }

  function resume() {
    paused = null;
    sound.unlock();
    focusStreet();
  }

  function skip() {
    if (paused || helper || drafting()) return;
    game?.skip();
    focusStreet();
  }

  function chooseUpgrade(id: UpgradeId) {
    if (paused || !game?.buyUpgrade(id)) return;
    clearInput();
    buildGuide.reset();
    focusStreet();
  }

  function pickTool(kind: BuildKind) {
    if (!paused && !helper) {
      game?.select(kind);
      mouseOnStreet = false;
      buildGuide.reset();
    }
    focusStreet();
  }

  function closeHelper() {
    helper = false;
    focusStreet();
  }

  const desk = new Desk(
    {
      start: begin,
      resume,
      pause: () => pause(),
      openBench: () => pause('bench'),
      menu: () => {
        clearInput();
        game = null;
        const saved = nozzles.current();
        practice.select(saved.slots[saved.active]);
        setOverview(false);
        helper = false;
        paused = null;
      },
      restart: () => {
        if (game) begin(game.short, game.route, game.start);
      },
      skip,
      select: pickTool,
      upgrade: chooseUpgrade,
      repairProperties: (index) => {
        if (!paused && !helper && !drafting() && game?.repairProperties(index)) focusStreet();
      },
      repairMech: (site) => {
        if (paused || helper || drafting() || game?.phase !== (site === 'field' ? 'prep' : 'upgrade'))
          return;
        if (game.repairMech() && site === 'field') focusStreet();
      },
      settings: (patch) => {
        Object.assign(settings, patch);
        if (patch.graphics) streets.setGraphics(patch.graphics);
        save('settings', settings);
      },
      closeHelper,
    },
    settings,
    dashboard,
  );

  const tankRack = new TankRack((action) => {
    if (!game || paused || helper || drafting()) return;
    if (action !== 'use') game.buyEmergencyTank(action === 'buy-all');
    else game.useEmergencyTank();
    focusStreet();
  });

  function recordEnding(run: Game) {
    endingRecorded = true;
    if (run.start === 'yokai') return;
    const mode = run.short ? 'short' : 'normal';
    const total = run.score.total;
    if (total > best[mode]) {
      best[mode] = total;
      save(run.short ? 'shortBest' : 'best', total);
    }
  }

  function aimPointer(event: PointerEvent) {
    if (event.pointerType === 'touch') return;
    mouseOnStreet = event.target === canvas;
    if (pointer === null) pointer = { x: event.clientX, z: event.clientY };
    else {
      pointer.x = event.clientX;
      pointer.z = event.clientY;
    }
    aimAt = streets.aim(pointer.x, pointer.z);
  }

  window.addEventListener('pointermove', aimPointer);
  window.addEventListener('resize', () => {
    if (pointer) aimAt = streets.aim(pointer.x, pointer.z);
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (!game || paused || helper || drafting()) return;
    if (event.pointerType === 'touch') {
      if (touchAim || (game?.phase !== 'prep' && game?.phase !== 'combat')) return;
      event.preventDefault();
      sound.unlock();
      const place = game?.phase === 'prep';
      touchAim = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        aimX: event.clientX,
        aimY: event.clientY,
        place,
      };
      aimAt = streets.aim(event.clientX, event.clientY);
      canvas.setPointerCapture(event.pointerId);
      input.spray = !place;
      return;
    }
    aimPointer(event);
    focusStreet();
    sound.unlock();
    if (game?.phase === 'prep' && event.button === 0 && aimAt) buildGuide.attempt(game, aimAt);
    if (game?.phase !== 'combat') return;
    if (event.button === 0) {
      input.spray = true;
      canvas.setPointerCapture(event.pointerId);
    }
    if (event.button === 2) pressBurst();
  });
  canvas.addEventListener('pointermove', (event) => {
    // Chorded mouse buttons report pointermove, not pointerdown/up.
    if (event.pointerType === 'mouse') {
      if (event.button === 2 && event.buttons & 2) {
        aimPointer(event);
        pressBurst();
      }
      if (event.button === 0 && game?.phase === 'combat' && !paused && !helper && !drafting())
        input.spray = !!(event.buttons & 1);
    }
    if (touchAim?.id !== event.pointerId) return;
    touchAim.aimX = event.clientX;
    touchAim.aimY = event.clientY;
    aimAt = streets.aim(event.clientX, event.clientY);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (touchAim?.id !== event.pointerId) return;
    if (
      touchAim.place &&
      game?.phase === 'prep' &&
      !paused &&
      !helper &&
      Math.hypot(touchAim.x - event.clientX, touchAim.y - event.clientY) < 14
    ) {
      const tile = streets.aim(event.clientX, event.clientY);
      if (tile) buildGuide.tap(game, tile);
    }
    clearTouchAim();
  });
  for (const type of ['pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, (event) => {
      if (touchAim?.id === event.pointerId) clearTouchAim();
      else if (event.pointerType !== 'touch') {
        input.spray = false;
      }
    });
  }
  window.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch') return;
    if (event.button === 0) input.spray = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  window.addEventListener('keydown', (event) => {
    if (!game || drafting() || event.defaultPrevented) return;
    if (event.code === 'Escape' && !event.repeat) {
      event.preventDefault();
      if (paused === 'bench') resume();
      else if (overview) setOverview(false);
      else if (helper) closeHelper();
      else if (paused) resume();
      else pause();
      return;
    }
    if (paused || helper || event.altKey || event.ctrlKey || event.metaKey) return;
    if (game?.phase === 'upgrade' && /^(Digit|Numpad)[123]$/.test(event.code)) {
      event.preventDefault();
      if (!event.repeat) {
        const choice = game.choices[Number(event.code.at(-1)) - 1];
        if (choice) chooseUpgrade(choice);
      }
      return;
    }
    if (
      event.target instanceof HTMLElement &&
      event.target.closest('button, input, select, textarea, a[href]')
    )
      return;
    const { code } = event;
    sound.unlock();
    if (MOVEMENT[code] || code === 'Space') {
      event.preventDefault();
      keys.add(code);
    }
    if (event.repeat) return;
    if (code === 'ShiftLeft' || code === 'ShiftRight') {
      event.preventDefault();
      if (inField()) keys.add(code);
      return;
    }
    const direction = MOVEMENT[code];
    if (direction && game.phase === 'combat') {
      if (lastTap === code && event.timeStamp - tapTime <= DOUBLE_TAP_MS) {
        input.dash = true;
        dashDirection = direction;
        lastTap = '';
      } else {
        lastTap = code;
        tapTime = event.timeStamp;
      }
      return;
    }
    if (code === 'KeyF') {
      event.preventDefault();
      openFieldDraft();
      return;
    }
    if (code === 'KeyQ') {
      event.preventDefault();
      nozzles.swap();
      return;
    }
    if (code === 'KeyE') useField();
    if (code === 'KeyR') game.useEmergencyTank();
    if (code === 'Space' && game.phase === 'combat') input.pulse = true;
    const kind = BINDINGS[code];
    if (kind) pickTool(kind);
    if (code === 'Enter' && game.phase === 'prep') skip();
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (!game) practice.stop();
    if (!helper) pause();
    clearInput();
  });
  window.addEventListener('blur', () => {
    if (!game) practice.stop();
    clearInput();
  });

  function update(now: number) {
    const frameSeconds = (now - previous) / 1000;
    const dt = Math.max(0, Math.min(0.1, frameSeconds));
    previous = now;
    if (!game && practice.running) {
      elapsed += dt;
      while (elapsed >= STEP && practice.running) {
        practice.step();
        elapsed -= STEP;
      }
      if (!practice.running) elapsed = 0;
    }
    const playing = inField();
    const touchPlaying = isTouch() && playing;
    rig.active(touchPlaying);

    if (touchPlaying && game) {
      const combat = game.phase === 'combat';
      for (const action of ['burst', 'pulse', 'dash']) {
        const button = rig.buttons.get(action)!;
        if (button.hidden !== !combat) button.hidden = !combat;
      }
      const cooldown = Math.ceil(game.player.pulseCooldown);
      const pulseLabel = cooldown ? `Pulse ${cooldown}s` : 'Pulse';
      if (pulseText.textContent !== pulseLabel) pulseText.textContent = pulseLabel;
      syncGlide(glideButton, game.player, game.phase === 'prep' || combat);
    }
    if (game && !paused && !helper && !drafting()) {
      const dx =
        +Boolean(keys.has('KeyD') || keys.has('ArrowRight')) -
        +Boolean(keys.has('KeyA') || keys.has('ArrowLeft'));
      const dz =
        +Boolean(keys.has('KeyS') || keys.has('ArrowDown')) -
        +Boolean(keys.has('KeyW') || keys.has('ArrowUp'));
      const moveX = dx || rig.vector.x;
      const moveZ = dz || rig.vector.z;
      input.glide = inField() && (touchGlide || keys.has('ShiftLeft') || keys.has('ShiftRight'));
      if (touchAim) aimAt = streets.aim(touchAim.aimX, touchAim.aimY);
      else if (pointer) aimAt = streets.aim(pointer.x, pointer.z);
      if (aimAt) {
        const snap = game?.phase === 'prep' ? 1 : 1 - Math.exp(-dt * 38 * settings.sensitivity);
        input.aim.x += (aimAt.x - input.aim.x) * snap;
        input.aim.z += (aimAt.z - input.aim.z) * snap;
      }
      elapsed += dt;
      while (elapsed >= STEP) {
        const phase: Phase = game.phase;
        // A quick second tap can be released before the next simulation tick.
        input.x = dashDirection?.[0] ?? moveX;
        input.z = dashDirection?.[1] ?? moveZ;
        game.step(STEP, input);
        dashDirection = undefined;
        input.burst = false;
        input.pulse = false;
        input.dash = false;
        elapsed -= STEP;
        if (phase !== game.phase) {
          clearInput('phase');
          buildGuide.reset();
        }
      }
    }
    if (game && !endingRecorded && (game.evicted || game.phase === 'defeat')) recordEnding(game);
    if (
      game?.build &&
      game.phase === 'prep' &&
      !paused &&
      !helper &&
      !drafting() &&
      !isTouch() &&
      mouseOnStreet &&
      pointer
    ) {
      buildGuide.hover(streets.aim(pointer.x, pointer.z));
    }
    const placement = buildGuide.draw(paused || helper ? null : game, isTouch());
    desk.draw(game, paused, helper, game?.short ? best.short : best.normal, placement);
    catalogue(paused === 'settings' ? game : null);
    if (game) tankRack.draw(game);
    drawImpeller();
    burstMeter.draw(playing && game?.phase === 'combat' ? game.player : null, pointer, isTouch());
    fieldKit.draw(game && !paused && !helper ? game : null);
    const camera = !game ? 'attract' : overview ? 'district' : isTouch() ? 'follow' : 'field';
    if (!document.hidden && !paused && !helper) streets.sampleFrame(frameSeconds);
    streets.draw(game ?? preview, dt, settings.reduced, camera, placement);
    bearings.draw(game, overview);
    if (game) {
      sound.render(
        game.events,
        !paused && !helper && !drafting() && game.player.spraying,
        game.player.water,
        settings.volume,
        !paused && !helper && !drafting() && game.phase === 'combat' ? 'game' : 'calm',
        game.enemies.length,
        !paused && !helper && !drafting() && game.player.thrusting,
        playing && game.player.mutator === 'railgun' ? game.player.hammerCharge : 0,
      );
      game.events.length = 0;
    } else {
      sound.render(
        preview.events,
        preview.player.spraying,
        preview.player.water,
        settings.volume,
        'calm',
        0,
        false,
        preview.player.mutator === 'railgun' ? preview.player.hammerCharge : 0,
      );
      preview.events.length = 0;
    }
    requestAnimationFrame(update);
  }

  const short = query.get('short') === '1';
  if (query.get('yokai') === '1') begin(short, fixedRoute, 'yokai');
  else if (short) begin(true);
  requestAnimationFrame(update);
}

const canvas = document.querySelector<HTMLCanvasElement>('#street');
if (!canvas) throw new Error('Missing street canvas');
canvas.tabIndex = -1;
launch(canvas);

function launch(street: HTMLCanvasElement): void {
  const query = new URLSearchParams(location.search);
  try {
    startStreet(street, new Streets(street), query);
  } catch (error) {
    const alert = document.createElement('p');
    alert.setAttribute('role', 'alert');
    alert.className = 'startup-error';
    alert.textContent =
      'Streetbusters could not open the street. Try a browser with WebGL 2 enabled, then reload.';
    document.body.append(alert);
    console.error(error);
  }
}
