import { mountPolygon, type PolygonController } from './polygon/controls';
import { Bearings } from './bearings';
import { musicCue } from './opus-music';
import { Desk, type PausePanel, type Settings } from './desk';
import { Dashboard } from './dashboard';
import { Game, STEP } from './game';
import { mountLanguage, t } from './i18n';
import { load, save } from './storage';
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
import { casualPair, readPair } from './nozzle-pair';
import { FieldKitHUD } from './survivors-ui';
import { TankRack } from './tank-rack';
import './style.css';
import './touch.css';
import './title-screen.css';
import './placement.css';
import './hose-loadout.css';
import './dash-instruments.css';
import './dashboard.css';
import './mobile.css';
import { TouchRig, touchLayout } from './touch';
import { applyStickScale, STICK_SCALE } from './stick-size';
import { MobileHud } from './mobile-ui';
import { FullscreenControl } from './fullscreen';
import { PULSE_LITERS } from './fight';

const DEFAULT_SETTINGS: Settings = {
  volume: 0.6,
  sensitivity: 1,
  stickScale: STICK_SCALE.default,
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  subtitles: true,
  graphics: 'auto',
};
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

function startStreet(canvas: HTMLCanvasElement, streets: Streets, query: URLSearchParams) {
  const pin = query.get('route') ?? '';
  const fixedRoute = /^[1-6]$/.test(pin) ? Number(pin) : undefined;
  const sound = new Sound(query.get('music') === '0' ? null : packagedMusic);
  const fieldKit = new FieldKitHUD(openFieldDraft);
  const preview = new Game();
  const settings = { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>('settings', {}) };
  settings.graphics = graphicsMode(settings.graphics);
  streets.setGraphics(settings.graphics);
  settings.stickScale = applyStickScale(document.documentElement, settings.stickScale);
  function score(key: string) {
    const n = load<unknown>(key, 0);
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : 0;
  }
  const best = { normal: score('best19'), short: score('shortBest19') };
  const legacy = document.getElementById('legacy-best')!;
  if (score('best') || score('shortBest')) {
    legacy.textContent = `${t('10-wave records · Normal / Short', 'Рекорды за 10 волн · Обычная / Короткая')}: ${score('best')} / ${score('shortBest')}`;
    legacy.hidden = false;
  }
  let polygon: PolygonController | undefined;
  let mobileHud: MobileHud | null = null;
  let mouseCapture: number | undefined;
  let game: Game | null = null;
  let paused: PausePanel | null = null;
  let helper = false;
  let endingRecorded = false;
  let pointer: Point | null = null;
  let mouseOnStreet = false;
  let aimAt: Point | null = null;
  let pendingPress: Point | null = null;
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
  let touchPress: Point | null = null;
  let overview = false;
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
  const savedPair = readPair(load('nozzlePair', null), load('nozzle', null));
  let pair = casualPair(savedPair);
  if (pair !== savedPair) save('nozzlePair', pair);
  const practice = new Practice(
    preview,
    streets,
    (id) => {
      sound.unlock();
      const slot = pair.slots.indexOf(id);
      return slot < 0 ? 'standard' : pair.mutators[slot];
    },
    () => {
      elapsed = 0;
      previous = performance.now();
    },
  );
  practice.select(pair.slots[pair.active], pair.mutators[pair.active]);
  const catalogue = mountCatalogue(
    document.querySelector<HTMLButtonElement>('#open-equipment')!,
    document.getElementById('pause-equipment')!,
    () => (game ? nozzles.current() : pair),
  );
  dashboard.nozzlePair(pair);
  const nozzles = mountNozzles(
    pair,
    (next) => {
      if (polygon) return;
      pair = structuredClone(next);
      save('nozzlePair', pair);
      dashboard.nozzlePair(next);
      if (game) game.equip(next);
      else practice.select(pair.slots[pair.active], pair.mutators[pair.active]);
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
      ? t('One part, one permanent fitting.', 'Одна деталь, один выбор. Заменить её не получится.')
      : fitting === 'pump'
        ? t('Booster Pump installed.', 'Установлен усиленный насос.')
        : t('Ram Clutch installed.', 'Установлена таранная муфта.');
    for (const button of impellerButtons) {
      button.disabled = !available;
      button.dataset.installed = String(button.dataset.impeller === fitting);
    }
  }

  function atBench() {
    return paused === 'bench' && (!game || game.phase === 'prep');
  }

  function setOverview(next: boolean) {
    overview = next;
    buildGuide.reset();
    pendingPress = null;
    touchPress = null;
    aimAt = null;
    mapView.setAttribute('aria-pressed', String(next));
    focusStreet();
  }
  mapView.addEventListener('click', () => setOverview(!overview));

  function useField() {
    if (!game || paused || helper || drafting()) return;
    if (polygon) {
      if (game.interaction)
        polygon.session.action({ kind: 'interact', interaction: game.interaction.kind });
      return;
    }
    if (game.interact()) {
      clearInput();
      helper = true;
    }
  }

  function inField() {
    return !paused && !helper && !drafting() && (game?.phase === 'prep' || game?.phase === 'combat');
  }

  function pressBurst() {
    if (game?.phase !== 'combat' || paused || helper || drafting()) return;
    sound.unlock();
    // Instant shots use the pointer's actual position rather than its eased hose aim.
    if (aimAt) Object.assign(input.aim, aimAt);
    input.burst = true;
  }

  const rig = new TouchRig(
    document.getElementById('hud')!,
    {
      burst: {
        label: t('Counterjet', 'Контрструя'),
        press: pressBurst,
      },
      pulse: {
        label: t('Pulse', 'Импульс'),
        press: () => {
          if (game?.phase === 'combat') input.pulse = true;
        },
      },
      use: {
        label: t('Use', 'Действие'),
        press: () => {
          sound.unlock();
          useField();
        },
      },
      tank: {
        label: t('Tank', 'Бак'),
        press: () => {
          if (!game || !inField()) return;
          sound.unlock();
          game.useEmergencyTank();
          focusStreet();
        },
      },
    },
    {
      prep: () => game?.phase === 'prep',
      combat: () => game?.phase === 'combat',
      press: (x, y) => {
        if (!game || paused || helper || drafting() || polygon?.session.paused) return;
        if (game.phase !== 'combat') return;
        const aimed = streets.aim(x, y);
        if (!aimed) return;
        sound.unlock();
        touchPress = aimed;
        aimAt = aimed;
      },
      cancelPress: () => {
        touchPress = null;
      },
      place: (x, y) => {
        if (!game || paused || helper || drafting() || polygon?.session.paused) return;
        if (game.phase !== 'prep') return;
        const tile = streets.aim(x, y);
        if (!tile) return;
        sound.unlock();
        buildGuide.tap(game, tile);
      },
      // Both gestures mirror the quick-action buttons: Counterjet fires an instant
      // burst, Dash asks the game to dash along the current slide vector.
      counterjet: pressBurst,
      dash: (direction) => {
        if (game?.phase !== 'combat' || !inField()) return;
        if (Math.hypot(direction.x, direction.z) < 0.01) return;
        sound.unlock();
        dashDirection = [direction.x, direction.z];
        input.dash = true;
      },
      gliding: () => Boolean(game?.player.gliding),
    },
  );
  const pulseText = rig.buttons.get('pulse')!.querySelector('span')!;
  const burstMeter = new BurstMeter(document.getElementById('hud')!, rig.buttons.get('burst')!);

  function pulseButtonState(view: Game) {
    const pulse = view.rules?.ability.pulse;
    if (pulse?.enabled === false) return 'disabled';
    if (view.player.pulseCooldown > 0) return 'cooldown';
    return view.player.water < (pulse?.cost ?? PULSE_LITERS) ? 'dry' : 'ready';
  }

  function clearInput(reason: 'all' | 'phase' | 'draft' = 'all') {
    keys.clear();
    lastTap = '';
    dashDirection = undefined;
    touchPress = null;
    if (mouseCapture !== undefined && canvas.hasPointerCapture(mouseCapture))
      canvas.releasePointerCapture(mouseCapture);
    mouseCapture = undefined;
    if (reason !== 'phase') rig.reset();
    pendingPress = null;
    input.spray = false;
    input.burst = false;
    input.pulse = false;
    input.glide = false;
    input.dash = false;
    mobileHud?.closeDrawer();
    elapsed = 0;
    const active = game;
    if (active && !polygon) {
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
    variationSeed = Math.floor(Math.random() * 4294967296),
  ) {
    practice.stop();
    clearInput();
    setOverview(false);
    game = new Game(short, undefined, false, route, start, { variationSeed });
    nozzles.set(structuredClone(pair), game);
    dashboard.nozzlePair(pair);
    game.equip(pair);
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
    if (polygon) return polygon.pause();
    if (!game && panel === 'bench') {
      practice.stop();
      nozzles.set(pair);
      paused = panel;
      return;
    }
    if (!game || !LIVE[game.phase] || paused || helper || drafting()) return;
    if (panel === 'bench' && game.phase !== 'prep') return;
    clearInput();
    if (panel === 'bench') nozzles.set(nozzles.current(), game);
    paused = panel;
  }

  function resume() {
    paused = null;
    sound.unlock();
    if (game) focusStreet();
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
        nozzles.set(structuredClone(pair));
        dashboard.nozzlePair(pair);
        practice.select(pair.slots[pair.active], pair.mutators[pair.active]);
        setOverview(false);
        helper = false;
        paused = null;
      },
      restart: () => {
        if (game) begin(game.short, game.route, game.start, game.variationSeed);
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
        if (patch.stickScale !== undefined)
          settings.stickScale = applyStickScale(document.documentElement, patch.stickScale);
        save('settings', settings);
      },
      nextTrack: () => {
        sound.unlock();
        return sound.nextTrack();
      },
      hasNextTrack: () => sound.hasNextTrack(),
      hasMusic: () => sound.hasMusic(),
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
  mobileHud = new MobileHud();
  new FullscreenControl();

  const labButton = document.querySelector<HTMLButtonElement>('#polygon')!;
  labButton.addEventListener('click', () => {
    if (game || polygon) return;
    sound.unlock();
    practice.stop();
    clearInput();
    pointer = aimAt = null;
    document.body.classList.add('in-polygon');
    polygon = mountPolygon({
      streets,
      clearInput,
      exit() {
        document.getElementById('dispatch')!.hidden = false;
        document.getElementById('hud')!.hidden = true;
        clearInput();
        polygon?.dispose();
        polygon = undefined;
        game = null;
        pointer = aimAt = null;
        document.body.classList.remove('in-polygon');
        nozzles.set(structuredClone(pair));
        dashboard.nozzlePair(pair);
        practice.select(pair.slots[pair.active], pair.mutators[pair.active]);
        streets.selectActor(undefined);
        labButton.focus();
      },
    });
    game = polygon.session.game;
    nozzles.set(polygon.session.pair, game);
    Object.assign(input.aim, game.player.aim);
    previous = performance.now();
    focusStreet();
  });

  function recordEnding(run: Game) {
    endingRecorded = true;
    if (run.start === 'yokai' || run.start === 'crane') return;
    const mode = run.short ? 'short' : 'normal';
    const total = run.score.total;
    if (total > best[mode]) {
      best[mode] = total;
      save(run.short ? 'shortBest19' : 'best19', total);
    }
  }

  function aimPointer(event: PointerEvent) {
    if (polygon && event.target !== canvas) return;
    if (event.pointerType === 'touch') return;
    mouseOnStreet = event.target === canvas;
    if (pointer === null) pointer = { x: event.clientX, z: event.clientY };
    else {
      pointer.x = event.clientX;
      pointer.z = event.clientY;
    }
    aimAt = streets.aim(pointer.x, pointer.z);
  }

  // Consume a press only on a simulation tick. A release between frames still
  // produces one sample aimed where the press landed, not at the last eased aim.
  function sampleHose() {
    const combat = inField() && game?.phase === 'combat';
    const stickSpray = combat && (rig.directAim !== null || rig.aiming);
    input.spray = !!pendingPress || mouseCapture !== undefined || touchPress !== null || stickSpray;
    if (pendingPress) {
      Object.assign(input.aim, pendingPress);
      pendingPress = null;
    }
    if (touchPress) {
      Object.assign(input.aim, touchPress);
      touchPress = null;
    }
  }

  function pressMouse(event: PointerEvent) {
    if (!aimAt) return;
    mouseCapture = event.pointerId;
    pendingPress = aimAt;
    canvas.setPointerCapture(event.pointerId);
  }

  window.addEventListener('pointermove', aimPointer);
  window.addEventListener('resize', () => {
    if (pointer) aimAt = streets.aim(pointer.x, pointer.z);
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (!game || paused || helper || drafting()) return;
    if (polygon?.session.paused) return;
    if (event.pointerType === 'touch') return;
    aimPointer(event);
    focusStreet();
    sound.unlock();
    if (game?.phase === 'prep' && event.button === 0 && aimAt) buildGuide.attempt(game, aimAt);
    if (game?.phase !== 'combat') return;
    if (event.button === 0) pressMouse(event);
    if (event.button === 2) pressBurst();
  });
  canvas.addEventListener('pointermove', (event) => {
    // Chorded mouse buttons report pointermove, not pointerdown/up.
    if (event.pointerType === 'mouse' && inField() && !polygon?.session.paused) {
      if (event.button === 2 && event.buttons & 2) {
        aimPointer(event);
        pressBurst();
      }
      if (event.button === 0 && game?.phase === 'combat') {
        if (event.buttons & 1) {
          aimPointer(event);
          pressMouse(event);
        } else if (mouseCapture === event.pointerId) mouseCapture = undefined;
      }
    }
  });
  for (const type of ['pointercancel', 'lostpointercapture'] as const) {
    canvas.addEventListener(type, (event) => {
      if (mouseCapture !== event.pointerId) return;
      mouseCapture = undefined;
      pendingPress = null;
    });
  }
  window.addEventListener('pointerup', (event) => {
    if (mouseCapture === event.pointerId) mouseCapture = undefined;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  window.addEventListener('keydown', (event) => {
    if (!game && paused === 'bench' && event.key === 'Escape') {
      event.preventDefault();
      resume();
      return;
    }
    if (!game || drafting() || event.defaultPrevented) return;
    if (polygon && event.target instanceof Element && event.target.closest('#polygon-ui')) return;
    if (polygon && !event.repeat) {
      if (event.code === 'KeyQ') {
        polygon.session.action({ kind: 'swap', slot: polygon.session.pair.active === 0 ? 1 : 0 });
        return;
      }
      if (event.code === 'KeyR') {
        polygon.session.action({ kind: 'bottle' });
        return;
      }
      if (event.code === 'KeyF' || event.code === 'Enter' || /^Digit/.test(event.code)) return;
    }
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
    polygon?.pause();
    if (!game) practice.stop();
    clearInput();
  });

  function update(now: number) {
    const frameSeconds = (now - previous) / 1000;
    const dt = Math.max(0, Math.min(0.1, frameSeconds));
    previous = now;
    if (polygon && game !== polygon.session.game) {
      clearInput();
      game = polygon.session.game;
      aimAt = pointer = null;
      Object.assign(input.aim, game.player.aim);
    }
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
      const burstButton = rig.buttons.get('burst')!;
      if (burstButton.hidden !== !combat) burstButton.hidden = !combat;
      const pulseButton = rig.buttons.get('pulse')!;
      if (pulseButton.hidden !== !combat) pulseButton.hidden = !combat;
      const cooldown = Math.ceil(game.player.pulseCooldown);
      const pulse = t('Pulse', 'Импульс');
      const pulseLabel = cooldown ? `${pulse} ${cooldown}${t('s', ' с')}` : pulse;
      if (pulseText.textContent !== pulseLabel) pulseText.textContent = pulseLabel;
      const pulseState = pulseButtonState(game);
      if (pulseButton.dataset.pulse !== pulseState) pulseButton.dataset.pulse = pulseState;
      const tankButton = rig.buttons.get('tank')!;
      const showTank = game.emergencyTanks > 0;
      if (tankButton.hidden !== !showTank) tankButton.hidden = !showTank;
      const useButton = rig.buttons.get('use')!;
      const useReady = String(!!game.interaction);
      if (useButton.dataset.ready !== useReady) useButton.dataset.ready = useReady;
      rig.setActionCount(
        (burstButton.hidden ? 0 : 1) + (pulseButton.hidden ? 0 : 1) + 1 + (tankButton.hidden ? 0 : 1),
      );
    }
    if (game && (polygon || (!paused && !helper && !drafting()))) {
      const dx =
        +Boolean(keys.has('KeyD') || keys.has('ArrowRight')) -
        +Boolean(keys.has('KeyA') || keys.has('ArrowLeft'));
      const dz =
        +Boolean(keys.has('KeyS') || keys.has('ArrowDown')) -
        +Boolean(keys.has('KeyW') || keys.has('ArrowUp'));
      const moveX = dx || rig.vector.x;
      const moveZ = dz || rig.vector.z;
      input.glide =
        inField() &&
        ((rig.sliding && game?.phase === 'combat') || keys.has('ShiftLeft') || keys.has('ShiftRight'));
      const aimPower = Math.hypot(rig.aimVector.x, rig.aimVector.z);
      const directAim = rig.directAim;
      if (directAim) {
        aimAt = streets.aim(directAim.x, directAim.y);
      } else if (aimPower > 0) {
        const reach = 7.5 / aimPower;
        aimAt = {
          x: game.player.x + rig.aimVector.x * reach,
          z: game.player.z + rig.aimVector.z * reach,
        };
      } else if (pointer) aimAt = streets.aim(pointer.x, pointer.z);
      if (aimAt) {
        const snap = game?.phase === 'prep' ? 1 : 1 - Math.exp(-dt * 38 * settings.sensitivity);
        input.aim.x += (aimAt.x - input.aim.x) * snap;
        input.aim.z += (aimAt.z - input.aim.z) * snap;
      }
      if (polygon) {
        polygon.frame(dt, () => {
          sampleHose();
          const sample = {
            ...input,
            aim: { ...input.aim },
            x: dashDirection?.[0] ?? moveX,
            z: dashDirection?.[1] ?? moveZ,
          };
          dashDirection = undefined;
          input.burst = input.pulse = input.dash = false;
          return sample;
        });
        game = polygon.session.game;
      } else elapsed += dt;
      while (!polygon && elapsed >= STEP) {
        const phase: Phase = game.phase;
        // A quick second tap can be released before the next simulation tick.
        input.x = dashDirection?.[0] ?? moveX;
        input.z = dashDirection?.[1] ?? moveZ;
        sampleHose();
        game.step(STEP, input);
        dashDirection = undefined;
        input.burst = false;
        input.pulse = false;
        input.dash = false;
        elapsed -= STEP;
        if (phase !== game.phase) {
          if (game.phase === 'prep') nozzles.set(nozzles.current(), game);
          clearInput('phase');
          buildGuide.reset();
        }
      }
    }
    if (!polygon && game && !endingRecorded && (game.evicted || game.phase === 'defeat'))
      recordEnding(game);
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
    const placement = buildGuide.draw(paused || helper || polygon ? null : game, isTouch());
    if (!polygon) desk.draw(game, paused, helper, game?.short ? best.short : best.normal, placement);
    else {
      document.getElementById('dispatch')!.hidden = true;
      document.getElementById('hud')!.hidden = false;
    }
    catalogue(paused === 'settings' ? game : null);
    if (game && !polygon) tankRack.draw(game);
    if (!polygon) drawImpeller();
    burstMeter.draw(playing && game?.phase === 'combat' ? game.player : null, pointer, isTouch());
    fieldKit.draw(game && !polygon && !paused && !helper ? game : null);
    const camera = !game ? 'attract' : overview ? 'district' : isTouch() ? 'follow' : 'field';
    if (!document.hidden && !paused && !helper) streets.sampleFrame(frameSeconds);
    streets.draw(game ?? preview, dt, settings.reduced, camera, placement);
    bearings.draw(polygon ? null : game, overview);
    if (game) {
      const audible = !paused && !helper && !drafting() && !polygon?.session.paused && !document.hidden;
      const menuMix = paused === 'settings' || game.phase === 'upgrade' || drafting();
      sound.render(
        game.events,
        audible && game.player.spraying,
        game.player.water,
        settings.volume,
        musicCue(game.phase),
        game.enemies.length,
        audible && game.player.thrusting,
        audible && playing && game.player.mutator === 'railgun' ? game.player.hammerCharge : 0,
        game,
        menuMix,
        audible,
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
  else if (query.get('crane') === '1' || query.get('spider-crane') === '1')
    begin(short, fixedRoute, 'crane');
  else if (short) begin(true);
  requestAnimationFrame(update);
}

mountLanguage();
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
    alert.textContent = t(
      'Streetbusters could not open the street. Try a browser with WebGL 2 enabled, then reload.',
      'Не удалось загрузить улицу. Включи WebGL 2 в браузере и обнови страницу.',
    );
    document.body.append(alert);
    console.error(error);
  }
}
