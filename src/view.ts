import type { BuildFeedback } from './build-guide';
import * as T from 'three';
import type { GameView, Point } from './model';
import { groundRing } from './view-craft';
import { YokaiView } from './view-yokai';
import { YokaiTells } from './view-yokai-tells';
import { AirDropView } from './view-airdrop';
import { LandingView } from './view-landing';
import { ThreatView } from './view-threats';
import { Actors } from './view-actors';
import { showEjection } from './view-ejection';
import { palettes } from './view-architecture';
import { DistrictScene } from './view-streets';
import { GarageView } from './view-garage';
import { districtRadius } from './island';
import { CAMERA_Y, CAMERA_Z, GROUND_SCALE, overviewHalfWidth } from './island-camera';
import { Waterworks } from './view-water';
import { RustStains } from './view-rust';
import { StreetImpact } from './view-impact';
import { DestructionView } from './view-destruction';
import { FieldKitView } from './view-survivors';
import { XRay } from './view-xray';
import { GraphicsQuality, graphicsProfiles, pixelDensity, type GraphicsMode } from './graphics';

const HALF_HEIGHT = 11.9;
const HALF_WIDTH = 17.5;
export type CameraMode = 'district' | 'field' | 'follow' | 'attract';

// The outer clamp also applies during a dash, a frame hitch or a resize.
function trackAxis(
  current: number,
  player: number,
  anchor: number,
  aim: number,
  span: number,
  ease: number,
) {
  const offset = T.MathUtils.clamp((anchor - player) * 0.35, -span * 0.3, span * 0.3);
  const look = T.MathUtils.clamp((aim - player) * 0.11, -span * 0.08, span * 0.08);
  const focus = T.MathUtils.lerp(current, player + offset + look, ease);
  return T.MathUtils.clamp(focus, player - span * 0.36, player + span * 0.36);
}

export class Streets {
  garageHits = 0;
  private readonly renderer: T.WebGLRenderer;
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera();
  private readonly offset = new T.Vector3(0, CAMERA_Y, CAMERA_Z);
  private readonly backdrop = new T.Color();
  private readonly aerialHaze = new T.Fog(0xffffff);
  private readonly bounce = new T.DirectionalLight(0xffffff, 0.74);
  private readonly ray = new T.Raycaster();
  private readonly screen = new T.Vector2();
  private readonly plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
  private readonly hit = new T.Vector3();
  private readonly projected = new T.Vector3();
  private readonly up = new T.Vector3();
  private readonly actors: Actors;
  private readonly water = new Waterworks();
  private readonly rust = new RustStains();
  private readonly airdrop = new AirDropView();
  private readonly landing = new LandingView();
  private readonly threats = new ThreatView();
  private readonly impact = new StreetImpact();
  private readonly motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly debris = new DestructionView();
  private readonly fieldKit = new FieldKitView();
  private readonly yokaiXray = new XRay();
  private readonly districtXray = new XRay();
  private craneRoot?: T.Object3D | null;
  private readonly selection = new T.Mesh(
    groundRing(0.86, 1),
    new T.MeshBasicMaterial({ color: 0xfff18c, transparent: true, depthTest: false }),
  );
  private selectionId?: number;
  private selectionPending = false;
  private readonly quality = new GraphicsQuality();
  private readonly observer = new ResizeObserver(() => (this.needsResize = true));
  private garage?: GarageView;
  private yokai?: YokaiView;
  private tells?: YokaiTells;
  private finale = false;
  private needsResize = true;
  private dpr = 0;
  private district: DistrictScene | null = null;
  private bounds!: DOMRect;
  private width = 0;
  private height = 0;
  private density = 0;
  private time = 0;
  private mode: CameraMode = 'district';
  private focus: Point = { x: 0, z: 0 };
  private tracked: GameView['player'] | null = null;
  private radius = districtRadius('croatia');

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = T.SRGBColorSpace;
    this.camera.position.copy(this.offset);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.actors = new Actors(this.camera.quaternion);

    const sky = new T.HemisphereLight(0xe4f0ff, 0x8597ae, 1.75);
    const sun = new T.DirectionalLight(0xffffff, 1.94);
    sun.position.set(-11, 24, 13);
    this.bounce.position.set(16, 8, -14);
    this.scene.background = this.backdrop;
    this.scene.fog = this.aerialHaze;
    this.selection.renderOrder = 20;
    this.selection.visible = false;
    this.scene.add(
      sky,
      sun,
      this.bounce,
      this.selection,
      this.actors.group,
      this.water.group,
      this.rust.mesh,
      this.airdrop.group,
      this.landing.group,
      this.threats.group,
      this.debris.group,
      this.fieldKit.group,
    );
    this.observer.observe(canvas);
    this.resize();
  }

  private projection() {
    const aspect = this.width / this.height;
    const width = this.finale ? 12 : HALF_WIDTH;
    const height = this.finale ? 10.4 : HALF_HEIGHT;
    const horizontal =
      this.mode === 'district'
        ? overviewHalfWidth(this.radius, aspect)
        : this.mode === 'field'
          ? Math.max(width, height * aspect)
          : Math.max(6.4, (this.finale ? 9.2 : 7.4) * aspect);
    const vertical = horizontal / aspect;
    // Pull back along the viewing axis so even the near street fits on tall displays.
    // Move the fog with the camera, keeping its onset fixed relative to the street.
    const depth = vertical * (CAMERA_Z / CAMERA_Y);
    const distance = Math.max(Math.hypot(CAMERA_Y, CAMERA_Z), depth + 20);
    this.offset.setLength(distance);
    this.aerialHaze.near = distance + 25;
    this.aerialHaze.far = distance + 80;
    this.camera.far = distance + Math.max(90, depth + 24);
    this.camera.left = -horizontal;
    this.camera.right = horizontal;
    this.camera.top = vertical;
    this.camera.bottom = -vertical;
    this.camera.updateProjectionMatrix();
  }

  private resize() {
    const dpr = window.devicePixelRatio || 1;
    if (!this.needsResize && dpr === this.dpr) return;
    this.bounds = this.canvas.getBoundingClientRect();
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width <= 0 || height <= 0) return;
    this.needsResize = false;
    this.dpr = dpr;
    const density = pixelDensity(this.quality.tier, width, height, dpr);
    const aspectChanged = width !== this.width || height !== this.height;
    if (aspectChanged || density !== this.density) {
      this.width = width;
      this.height = height;
      this.density = density;
      this.renderer.setDrawingBufferSize(width, height, density);
    }
    if (this.mode === 'attract') this.garage!.resize(this.renderer);
    else if (aspectChanged) this.projection();
  }

  setGraphics(mode: GraphicsMode) {
    this.quality.select(mode);
    this.canvas.dataset.graphicsMode = mode;
    this.canvas.dataset.graphicsTier = this.quality.tier;
    this.needsResize = true;
  }

  sampleFrame(seconds: number) {
    const prior = this.quality.tier;
    this.quality.sample(seconds);
    if (prior === this.quality.tier) return;
    this.canvas.dataset.graphicsTier = this.quality.tier;
    this.needsResize = true;
  }

  project(point: Point, out: Point): void {
    this.resize();
    this.projected.set(point.x, 0, point.z).project(this.camera);
    const { left, top, width, height } = this.bounds;
    out.x = left + (this.projected.x + 1) * width * 0.5;
    out.z = top + (1 - this.projected.y) * height * 0.5;
  }

  aim(clientX: number, clientY: number): Point | null {
    this.resize();
    const bounds = this.bounds;
    if (!bounds.width || !bounds.height) return null;
    const x = (clientX - bounds.left) / bounds.width;
    const y = (clientY - bounds.top) / bounds.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    this.screen.set(x * 2 - 1, 1 - y * 2);
    this.ray.setFromCamera(this.screen, this.camera);
    if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return null;
    return { x: this.hit.x, z: this.hit.z };
  }

  clearPractice() {
    this.garageHits = 0;
    if (this.mode === 'attract') this.water.clear();
  }

  private releaseDistrict() {
    if (!this.district) return;
    this.districtXray.clear();
    this.craneRoot = undefined;
    this.scene.remove(this.district.group);
    this.district.dispose();
    this.actors.clearRide();
    this.district = null;
  }

  private drawGarage(game: GameView, dt: number, reduced: boolean) {
    if (!this.garage) {
      this.garage = new GarageView(game.player);
      this.observer.observe(this.garage.stage);
    }
    if (this.mode !== 'attract') {
      this.mode = this.canvas.dataset.camera = 'attract';
      this.releaseDistrict();
      this.tracked = null;
      this.water.clear();
      this.garage.scene.add(this.water.group);
      this.renderer.setClearColor(0x060e19);
      this.renderer.autoClear = false;
      this.needsResize = true;
    }
    this.resize();
    this.water.draw(game, dt, reduced, graphicsProfiles[this.quality.tier].effects);
    this.garage.draw(this.renderer, game.player, reduced, this.garageHits);
  }

  selectActor(id: number | undefined) {
    this.selectionId = id;
    this.selectionPending = true;
  }

  private highlight(game: GameView) {
    if (this.tracked !== game.player && !this.selectionPending) this.selectionId = undefined;
    this.selectionPending = false;
    this.selection.visible = false;
    if (this.selectionId === undefined) return;
    const unit = game.enemies.find((actor) => actor.id === this.selectionId && actor.hp > 0);
    if (!unit) return;
    this.selection.position.set(unit.x, 0.08, unit.z);
    this.selection.scale.setScalar((game.rules?.enemy[unit.kind].radius ?? 0.55) + 0.43);
    this.selection.visible = true;
  }

  draw(
    game: GameView,
    dt: number,
    reduced: boolean,
    mode: CameraMode = 'district',
    placement?: BuildFeedback,
  ) {
    reduced ||= this.motionPreference.matches;
    if (mode === 'attract') return this.drawGarage(game, dt, reduced);
    const leavingGarage = this.mode === 'attract';
    this.highlight(game);
    if (this.tracked !== game.player) {
      this.impact.reset();
      this.airdrop.clear();
    }
    const radius = districtRadius(game.map.district);
    const finale = !!game.yokai || !!game.receiver;
    const switched = this.mode !== mode || this.radius !== radius || this.finale !== finale;
    this.finale = finale;
    this.radius = radius;
    this.mode = mode;
    this.resize();
    if (leavingGarage) {
      this.renderer.autoClear = true;
      this.renderer.setViewport(0, 0, this.width, this.height);
      this.renderer.setScissor(0, 0, this.width, this.height);
      this.scene.add(this.water.group);
    }
    if (switched) {
      this.projection();
      this.canvas.dataset.camera = mode;
    }
    const { player, yokai, receiver } = game;
    if (mode === 'district') {
      this.focus.x = this.focus.z = 0;
    } else {
      // Do not move the build grid underneath a stationary pointer in prep.
      const aim = game.phase === 'combat' ? player.aim : player;
      const destroyed = showEjection(game);
      const anchor = yokai ?? receiver ?? (mode === 'follow' || destroyed ? player : null);
      const ease = switched || this.tracked !== player || reduced ? 1 : -Math.expm1(-12 * dt);
      this.focus.x = trackAxis(this.focus.x, player.x, anchor?.x ?? 0, aim.x, this.camera.right, ease);
      this.focus.z = trackAxis(
        this.focus.z,
        player.z,
        // Leave headroom for the raised arms and the crane boom in their opening poses.
        yokai ? yokai.z - 1.25 : receiver ? receiver.z - 1 : (anchor?.z ?? 0),
        aim.z,
        this.camera.top / GROUND_SCALE,
        ease,
      );
    }
    this.tracked = player;
    if (this.district?.map !== game.map) {
      this.releaseDistrict();
      this.district = new DistrictScene(game.map, this.camera.quaternion);
      this.scene.add(this.district.group);
      const palette = palettes[game.map.district];
      this.bounce.color.setHex(palette.bounce);
      this.backdrop.setHex(game.map.surrounding === 'island' ? palette.backdrop : palette.abyss);
      this.aerialHaze.color.copy(this.backdrop);
      this.water.clear();
      this.rust.clear();
    }

    this.time += dt;
    const detail = graphicsProfiles[this.quality.tier].effects;
    this.district.update(game, this.time, reduced, detail);
    if (game.receiver && this.district) {
      if (this.craneRoot === undefined)
        this.craneRoot = this.district.group.getObjectByName('Spider Crane') ?? null;
      if (this.craneRoot) this.districtXray.mirrorTree(this.craneRoot);
    }
    this.actors.draw(game, this.time, reduced, placement);
    const combat = game.phase === 'combat';
    if (yokai) {
      if (!this.yokai) {
        this.yokai = new YokaiView();
        this.tells = new YokaiTells();
        this.scene.add(this.yokai.group, this.tells.group);
      }
      this.yokai.group.visible = true;
      this.yokai.draw(yokai, reduced);
      this.yokaiXray.mirrorTree(this.yokai.group);
      this.tells!.group.visible = combat;
      if (combat) this.tells!.draw(yokai);
    } else if (this.yokai) {
      this.yokai.group.visible = this.tells!.group.visible = false;
    }
    this.landing.draw(combat ? (game.landings ?? []) : [], this.time, reduced, detail);
    if (combat) {
      this.airdrop.draw(game.airdrops, game.events, dt, reduced, detail);
      this.threats.draw(game.enemies, game.threats, reduced, game.flameJet);
    } else {
      if (this.airdrop.group.visible) this.airdrop.clear();
      this.threats.hide();
    }
    this.rust.draw(game, dt);
    this.water.draw(game, dt, reduced, detail);
    this.debris.draw(game.scenery, dt, reduced, detail);
    this.fieldKit.draw(game.survivors, game.player, reduced, game.effects);

    this.camera.position.set(
      this.focus.x,
      this.offset.y + this.actors.cameraLift,
      this.focus.z + this.offset.z,
    );
    this.impact.step(dt, game.events, game.player, reduced);
    const { x, y } = this.impact;
    // Keep input picking, aim and touch placement on the unshaken projection between renders.
    const pos = this.camera.position;
    const baseX = pos.x,
      baseY = pos.y,
      baseZ = pos.z;
    const worldPerPixel = (2 * this.camera.top) / Math.max(1, this.height);
    if (x || y) {
      pos.x += x * worldPerPixel;
      pos.y += y * this.up.y * worldPerPixel;
      pos.z += y * this.up.z * worldPerPixel;
    }
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
    if (x || y) {
      pos.set(baseX, baseY, baseZ);
      this.camera.updateMatrixWorld();
    }
  }
}
