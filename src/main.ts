import { Desk, type Settings } from './desk';
import { Game, STEP } from './game';
import { DEPOT_GATE, PRACTICE_TAP, PracticeDepot } from './depot';
import { BuildGuide } from './build-guide';
import { expandedDistrict } from './district-preview';
import { DistrictIndicators } from './district-indicators';
import type { BuildKind, Input, Phase, Point, UpgradeId } from './model';
import { Sound } from './sound';
import { packagedMusic } from './music-assets';
import { Streets } from './view';
import { graphicsMode } from './graphics';
import { NOZZLES, NOZZLE_ORDER, type NozzleId } from './nozzles';
import { FieldKitHUD } from './survivors-ui';
import { WaterGauge } from './water-gauge';
import './style.css';
import './bonglandia.css';
import './touch.css';
import './arcade.css';
import './district-preview.css';
import './title-screen.css';
import './depot.css';
import './placement.css';
import './hose-loadout.css';
import './hud-left.css';
import './dash-instruments.css';
import { TouchRig, touchLayout } from './touch';

const DEFAULT_SETTINGS: Settings = {
  volume: 0.6,
  sensitivity: 1,
  reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
  subtitles: true,
  graphics: 'auto',
};
const STORAGE = expandedDistrict ? 'streetbusters.expanded.v1' : 'streetbusters.v1';
const COMMENDATION_NEIGHBORS = 5;
const BINDINGS: Record<string, BuildKind | undefined> = {
  Digit1: 'planter',
  Digit2: 'barrier',
  Digit3: 'sprinkler',
  Digit4: 'tap',
};
const MOVEMENT: Readonly<Record<string, true | undefined>> = {
  KeyW: true,
  KeyA: true,
  KeyS: true,
  KeyD: true,
  ArrowUp: true,
  ArrowLeft: true,
  ArrowDown: true,
  ArrowRight: true,
};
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

function save(key: string, value: Settings | string | number | boolean) {
  try {
    localStorage.setItem(`${STORAGE}.${key}`, JSON.stringify(value));
  } catch {
    // The shift remains playable when browser storage is disabled.
  }
}

function startStreet(canvas: HTMLCanvasElement, streets: Streets, shortRequested: boolean) {
  const sound = new Sound(packagedMusic);
  const fieldKit = new FieldKitHUD();
  if (expandedDistrict) {
    document.documentElement.classList.add('expanded-district');
    document.getElementById('prototype-dispatch')!.hidden = false;
    document.getElementById('prototype-link')!.hidden = true;
    document.getElementById('prototype-indicators')!.hidden = false;
    document.querySelector('#start-run small')!.textContent = '10 waves · one connected district';
    document.querySelector('#start-short small')!.textContent = 'Same district, shorter waves';
    document.querySelector('#skip-prep')!.textContent = 'Start wave';
    document.querySelector('.touch-guide')!.textContent =
      'Use the left stick to move and hold the street to spray. To build, pick gear, tap a tile to preview it, then tap Place. Stop spraying near a blue tap to refill automatically.';
  }
  const indicators = expandedDistrict ? new DistrictIndicators(streets) : null;
  const preview = new Game();
  const depot = expandedDistrict ? new PracticeDepot() : null;
  let inDepot = depot !== null;
  let openingSince: number | null = null;
  const GATE_TIME = 320;
  const depotPanel = document.querySelector<HTMLElement>('#depot')!;
  const gate = document.querySelector<HTMLButtonElement>('#depot-gate')!;
  const depotTip = document.querySelector<HTMLElement>('#depot-tip')!;
  const depotWater = document.querySelector<HTMLProgressElement>('#depot-water')!;
  const depotGauge = depot && new WaterGauge(depotWater);
  const settings = { ...DEFAULT_SETTINGS, ...load<Partial<Settings>>('settings', {}) };
  settings.graphics = graphicsMode(settings.graphics);
  streets.setGraphics(settings.graphics);
  const best = { normal: load('best', 0), short: load('shortBest', 0) };
  let challengeUnlocked = load<boolean>('bonglandiaUnlocked', false);
  let commendation = load('neighborDistinction', 0);
  let game: Game | null = null;
  let paused = false;
  let helper = false;
  let endingRecorded = false;
  let lastShort = false;
  let pointer: Point | null = null;
  let mouseOnStreet = false;
  let aimAt: Point | null = null;
  let elapsed = 0;
  let previous = performance.now();
  const keys = new Set<string>();
  const input: Input = {
    x: 0,
    z: 0,
    aim: { x: 0.5, z: 4.5 },
    spray: false,
    refill: false,
    burst: false,
    pulse: false,
    glide: false,
  };

  const isTouch = touchLayout();
  const buildGuide = new BuildGuide(expandedDistrict);
  let touchAim: { id: number; x: number; y: number; aimX: number; aimY: number; place: boolean } | null =
    null;
  let overview = false;
  let touchGlide = false;
  const mapView = document.querySelector<HTMLButtonElement>('#map-view')!;
  const landingAlert = document.querySelector<HTMLElement>('#landing-alert')!;
  const drafting = () => Boolean(game?.survivors.choices.length);
  const nozzleControls = [
    document.querySelector<HTMLSelectElement>('#hose-nozzle')!,
    document.querySelector<HTMLSelectElement>('#depot-nozzle')!,
  ];
  const savedNozzle = load<string>('nozzle', 'narrow');
  let nozzle: NozzleId = NOZZLE_ORDER.find((id) => id === savedNozzle) ?? 'narrow';
  for (const control of nozzleControls) {
    for (const id of NOZZLE_ORDER) {
      const option = new Option(NOZZLES[id].label, id);
      option.title = NOZZLES[id].description;
      control.add(option);
    }
    control.value = nozzle;
    control.title = NOZZLES[nozzle].description;
    control.addEventListener('change', () => {
      const next = NOZZLE_ORDER.find((id) => id === control.value);
      if (next) setNozzle(next);
    });
  }

  function setNozzle(next: NozzleId) {
    nozzle = next;
    save('nozzle', nozzle);
    for (const control of nozzleControls) {
      control.value = nozzle;
      control.title = NOZZLES[nozzle].description;
    }
    if (game) game.player.nozzle = next;
    if (depot) depot.game.player.nozzle = next;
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
    if (expandedDistrict) {
      document.documentElement.classList.toggle('district-overview', next);
      if (next) clearInput();
    }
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

  function canGlide() {
    return (
      !paused &&
      !helper &&
      !drafting() &&
      openingSince === null &&
      !(expandedDistrict && overview) &&
      (inDepot || game?.phase === 'prep' || game?.phase === 'combat')
    );
  }

  const thrusterControl = {
    label: 'Glide',
    press: () => {
      if (!canGlide()) return;
      sound.unlock();
      touchGlide = true;
    },
    release: () => {
      touchGlide = false;
    },
  };

  const rig = new TouchRig(document.getElementById('hud')!, {
    burst: {
      label: 'Burst',
      press: () => {
        if (game?.phase === 'combat') input.burst = true;
      },
    },
    pulse: {
      label: 'Pulse',
      press: () => {
        if (game?.phase === 'combat') input.pulse = true;
      },
    },
    glide: thrusterControl,
    use: {
      label: 'Use',
      press: () => {
        sound.unlock();
        useField();
      },
    },
  });
  const pulseButton = rig.buttons.get('pulse')!;
  const glideButton = rig.buttons.get('glide')!;
  const depotRig = depot && new TouchRig(depotPanel, { glide: thrusterControl });
  const depotGlide = depotRig?.buttons.get('glide');
  for (const control of [glideButton, depotGlide]) control?.setAttribute('aria-label', 'Hold to glide');
  const practice = () => (inDepot ? (depot?.game ?? null) : null);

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

  function setDepot(open: boolean, reset = false) {
    if (!depot) return;
    clearInput();
    openingSince = null;
    gate.disabled = false;
    streets.drawGateOpening(0);
    if (reset) depot.reset();
    inDepot = open;
    depotPanel.hidden = !open;
    document.documentElement.classList.toggle('depot-open', open);
    if (open) {
      depot.game.player.nozzle = nozzle;
      Object.assign(input.aim, depot.game.player.aim);
      focusStreet();
    } else {
      depotRig?.active(false);
    }
  }

  function openGate() {
    if (!inDepot || openingSince !== null) return;
    if (settings.reduced) {
      begin(false);
      return;
    }
    clearInput();
    sound.unlock();
    openingSince = performance.now();
    gate.disabled = true;
  }
  gate.addEventListener('click', openGate);
  document.getElementById('depot-menu')!.addEventListener('click', () => {
    setDepot(false);
    document.querySelector<HTMLButtonElement>('#start-run')?.focus({ preventScroll: true });
  });
  document.getElementById('return-depot')!.addEventListener('click', () => setDepot(true));

  function clearInput(switchingPhase = false) {
    keys.clear();
    clearTouchAim();
    if (!switchingPhase) {
      rig.reset();
      depotRig?.reset();
    }
    input.spray = false;
    input.burst = false;
    input.pulse = false;
    input.glide = false;
    touchGlide = false;
    elapsed = 0;
    const active = game ?? practice();
    if (active) {
      active.player.spraying = false;
      active.player.thrusting = false;
      active.player.moving = false;
    }
  }

  function focusStreet() {
    canvas.focus({ preventScroll: true });
  }

  function begin(short: boolean) {
    setDepot(false);
    clearInput();
    setOverview(false);
    game = new Game(short);
    game.player.nozzle = nozzle;
    aimAt = null;
    pointer = null;
    Object.assign(input.aim, game.player.aim);
    paused = false;
    helper = false;
    lastShort = short;
    endingRecorded = false;
    if (navigator.userActivation?.hasBeenActive) sound.unlock();
    focusStreet();
  }

  function pause() {
    if (!game || !LIVE[game.phase] || drafting()) return;
    clearInput();
    paused = true;
  }

  function resume() {
    paused = false;
    sound.unlock();
    focusStreet();
  }

  function skip() {
    if (paused || helper) return;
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

  function confirmPlacement() {
    if (game && !paused && !helper && !overview) buildGuide.confirm(game);
    focusStreet();
  }

  function cancelPlacement() {
    if (game?.build && game.phase === 'prep') pickTool(game.build);
  }

  function closeHelper() {
    helper = false;
    focusStreet();
  }

  const desk = new Desk(
    {
      start: begin,
      resume,
      pause,
      menu: () => {
        clearInput();
        game = null;
        setOverview(false);
        helper = false;
        paused = false;
        if (depot) setDepot(true, true);
      },
      restart: () => begin(lastShort),
      skip,
      select: pickTool,
      confirmPlacement,
      cancelPlacement,
      upgrade: chooseUpgrade,
      settings: (patch) => {
        Object.assign(settings, patch);
        if (patch.graphics) streets.setGraphics(patch.graphics);
        save('settings', settings);
      },
      closeHelper,
    },
    settings,
    COMMENDATION_NEIGHBORS,
  );

  desk.drawProgress(challengeUnlocked, commendation);

  function recordEnding(run: Game) {
    endingRecorded = true;
    const mode = run.short ? 'short' : 'normal';
    const total = run.score.total;
    if (total > best[mode]) {
      best[mode] = total;
      save(run.short ? 'shortBest' : 'best', total);
    }

    if (run.evicted && !challengeUnlocked) {
      challengeUnlocked = true;
      save('bonglandiaUnlocked', challengeUnlocked);
    }
    if (run.evicted && run.helped >= COMMENDATION_NEIGHBORS && run.helped > commendation) {
      commendation = run.helped;
      save('neighborDistinction', commendation);
    }
    desk.drawProgress(challengeUnlocked, commendation);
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
    if (
      (!game && !inDepot) ||
      openingSince !== null ||
      paused ||
      helper ||
      drafting() ||
      (expandedDistrict && overview)
    )
      return;
    if (event.pointerType === 'touch') {
      if (touchAim || (!inDepot && game?.phase !== 'prep' && game?.phase !== 'combat')) return;
      event.preventDefault();
      sound.unlock();
      const place = !inDepot && game?.phase === 'prep';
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
    if (!inDepot && game?.phase !== 'combat') return;
    if (event.button === 0) {
      input.spray = true;
      canvas.setPointerCapture(event.pointerId);
    }
    if (event.button === 2 && !inDepot) input.burst = true;
  });
  canvas.addEventListener('pointermove', (event) => {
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
      else if (event.pointerType !== 'touch') input.spray = false;
    });
  }
  window.addEventListener('pointerup', (event) => {
    if (event.pointerType !== 'touch' && event.button === 0) input.spray = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  window.addEventListener('keydown', (event) => {
    if ((!game && !inDepot) || drafting()) return;
    if (event.code === 'Escape' && !event.repeat) {
      event.preventDefault();
      if (inDepot) {
        document.getElementById('depot-menu')!.click();
        return;
      }
      if (overview) setOverview(false);
      else if (helper) closeHelper();
      else if (paused) resume();
      else pause();
      return;
    }
    if (
      paused ||
      helper ||
      (expandedDistrict && overview) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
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
      if (canGlide()) keys.add(code);
      return;
    }
    if (code === 'KeyQ') {
      event.preventDefault();
      setNozzle(NOZZLE_ORDER[(NOZZLE_ORDER.indexOf(nozzle) + 1) % NOZZLE_ORDER.length]);
      return;
    }
    if (inDepot) {
      if (code === 'Enter') {
        event.preventDefault();
        openGate();
      }
      return;
    }
    if (!game) return;
    if (code === 'KeyE') useField();
    if (code === 'Space' && game.phase === 'combat') input.pulse = true;
    const kind = BINDINGS[code];
    if (kind) pickTool(kind);
    if (code === 'Enter' && game.phase === 'prep') skip();
  });
  window.addEventListener('keyup', (event) => keys.delete(event.code));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (inDepot) clearInput();
      else if (!helper) pause();
    }
  });
  window.addEventListener('blur', () => clearInput());

  function update(now: number) {
    const frameSeconds = (now - previous) / 1000;
    const dt = Math.min(0.1, frameSeconds);
    previous = now;
    if (openingSince !== null) {
      const t = Math.max(0, Math.min(1, (now - openingSince) / GATE_TIME));
      streets.drawGateOpening(t * t * (3 - 2 * t));
      if (t >= 1) begin(false);
    }
    const playing =
      isTouch() &&
      !!game &&
      !paused &&
      !helper &&
      !drafting() &&
      !(expandedDistrict && overview) &&
      (game.phase === 'prep' || game.phase === 'combat');
    rig.active(playing);
    depotRig?.active(inDepot && openingSince === null && isTouch());

    if (playing && game) {
      const combat = game.phase === 'combat';
      for (const action of ['burst', 'pulse']) {
        const button = rig.buttons.get(action)!;
        if (button.hidden !== !combat) button.hidden = !combat;
      }
      const cooldown = Math.ceil(game.player.pulseCooldown);
      const pulseLabel = cooldown ? `Pulse ${cooldown}s` : 'Pulse';
      if (pulseButton.textContent !== pulseLabel) pulseButton.textContent = pulseLabel;
      syncGlide(glideButton, game.player, game.phase === 'prep' || combat);
    }
    const training = practice();
    if (
      (game || training) &&
      openingSince === null &&
      !paused &&
      !helper &&
      !drafting() &&
      !(expandedDistrict && overview)
    ) {
      const dx =
        +Boolean(keys.has('KeyD') || keys.has('ArrowRight')) -
        +Boolean(keys.has('KeyA') || keys.has('ArrowLeft'));
      const dz =
        +Boolean(keys.has('KeyS') || keys.has('ArrowDown')) -
        +Boolean(keys.has('KeyW') || keys.has('ArrowUp'));
      const stick = training ? depotRig!.vector : rig.vector;
      const x = dx || stick.x;
      const z = dz || stick.z;
      input.x = training ? x * 0.94 + z * 0.34 : x;
      input.z = training ? z * 0.94 - x * 0.34 : z;
      input.glide = canGlide() && (touchGlide || keys.has('ShiftLeft') || keys.has('ShiftRight'));
      if (touchAim) aimAt = streets.aim(touchAim.aimX, touchAim.aimY);
      else if (pointer) aimAt = streets.aim(pointer.x, pointer.z);
      if (aimAt) {
        const snap = game?.phase === 'prep' ? 1 : 1 - Math.exp(-dt * 38 * settings.sensitivity);
        input.aim.x += (aimAt.x - input.aim.x) * snap;
        input.aim.z += (aimAt.z - input.aim.z) * snap;
      }
      elapsed += dt;
      while (elapsed >= STEP) {
        const phase = game?.phase;
        if (training) depot!.step(STEP, input);
        else game?.step(STEP, input);
        input.burst = false;
        input.pulse = false;
        elapsed -= STEP;
        if (drafting()) {
          clearInput();
          break;
        }
        if (phase !== game?.phase) {
          clearInput(true);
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
      !(expandedDistrict && overview) &&
      !isTouch() &&
      mouseOnStreet &&
      pointer
    ) {
      buildGuide.hover(streets.aim(pointer.x, pointer.z));
    }
    const placement = buildGuide.draw(
      paused || helper || (expandedDistrict && overview) ? null : game,
      isTouch(),
    );
    desk.draw(game, paused, helper, game?.short ? best.short : best.normal, placement);
    const reports: string[] = [];
    if (game?.phase === 'combat') {
      for (const craft of game.landings) {
        if (craft.phase === 'depart') continue;
        const quay = craft.quay === 'south' ? 'South quay' : 'East quay';
        reports.push(`${quay} · ${craft.phase === 'unload' ? 'Ramp down' : 'Ship inbound'}`);
      }
    }
    landingAlert.hidden = reports.length === 0;
    const harborReport = reports.join('\n');
    if (landingAlert.textContent !== harborReport) landingAlert.textContent = harborReport;
    fieldKit.draw(game && !paused && !helper && !(expandedDistrict && overview) ? game : null);
    const follows = expandedDistrict || isTouch();
    const camera = training
      ? 'depot'
      : !game
        ? 'attract'
        : overview
          ? 'district'
          : follows
            ? 'follow'
            : 'field';
    if (!document.hidden && !paused && !helper) streets.sampleFrame(frameSeconds);
    streets.draw(game ?? training ?? preview, dt, settings.reduced, camera, placement);
    if (training) {
      const anchor = streets.screenPoint(DEPOT_GATE, 1.66);
      gate.style.left = `${Math.round(Math.max(72, Math.min(canvas.clientWidth - 72, anchor.x)))}px`;
      gate.style.top = `${Math.round(Math.max(106, Math.min(canvas.clientHeight - 98, anchor.y)))}px`;
      const nearTap =
        Math.hypot(training.player.x - PRACTICE_TAP.x, training.player.z - PRACTICE_TAP.z) < 1.85;
      if (depotGlide) syncGlide(depotGlide, training.player);
      const tip = nearTap
        ? training.player.water >= training.player.tank
          ? 'Tank full'
          : training.player.spraying
            ? 'Release spray to refill'
            : training.player.gliding
              ? 'Coasting · refill at rest'
              : input.glide
                ? 'Release glide to refill'
                : 'Auto-refilling'
        : isTouch()
          ? 'Hold the street to spray · Hold Glide for thrusters'
          : 'WASD to move · Hold click to spray · Hold Shift to glide';
      if (depotTip.textContent !== tip) depotTip.textContent = tip;
      depotWater.value = training.player.water;
      depotGauge?.draw(training.player);
      sound.render(
        training.events,
        training.player.spraying,
        training.player.water,
        settings.volume,
        'calm',
        0,
        openingSince === null && training.player.thrusting,
      );
      training.events.length = 0;
    }
    indicators?.draw(game && !paused && !helper && LIVE[game.phase] ? game : null, overview, now);
    if (game) {
      sound.render(
        game.events,
        !paused && !helper && !drafting() && game.player.spraying,
        game.player.water,
        settings.volume,
        !paused && !helper && !drafting() && !(expandedDistrict && overview) && game.phase === 'combat'
          ? 'game'
          : 'calm',
        game.enemies.length,
        !paused && !helper && !drafting() && !(expandedDistrict && overview) && game.player.thrusting,
      );
      game.events.length = 0;
    } else if (!training) {
      sound.render(preview.events, false, preview.player.water, settings.volume, 'calm');
    }
    requestAnimationFrame(update);
  }

  if (shortRequested) begin(true);
  else if (depot) setDepot(true);
  requestAnimationFrame(update);
}

const canvas = document.querySelector<HTMLCanvasElement>('#street');
if (!canvas) throw new Error('Missing street canvas');
canvas.tabIndex = -1;
void launch(canvas);

async function launch(street: HTMLCanvasElement): Promise<void> {
  const query = new URLSearchParams(location.search);
  try {
    // Load the separate challenge only when its mode is selected.
    if (query.get('bonglandia') === '1') {
      const { startBonglandia } = await import('./bonglandia');
      startBonglandia(street, packagedMusic);
    } else {
      startStreet(street, new Streets(street), query.get('short') === '1');
    }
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
