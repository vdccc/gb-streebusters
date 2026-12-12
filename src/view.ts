import type { BuildFeedback } from './build-guide';
import * as T from 'three';
import type { GameView, Point } from './model';
import { AirDropView } from './view-airdrop';
import { LandingView } from './view-landing';
import { ThreatView } from './view-threats';
import { Actors } from './view-actors';
import { palettes } from './view-architecture';
import { DistrictScene } from './view-streets';
import { expandedDistrict } from './district-preview';
import { districtRadius } from './island';
import { DEPOT_FRAME } from './depot';
import { makeDepotScenery } from './view-depot';
import { Waterworks } from './view-water';
import { RustStains } from './view-rust';
import { StreetImpact } from './view-impact';
import { DestructionView } from './view-destruction';
import { FieldKitView } from './view-survivors';
import { GraphicsQuality, graphicsProfiles, pixelDensity, type GraphicsMode } from './graphics';

const CAMERA_Y = 25;
const CAMERA_Z = 24;
const HALF_HEIGHT = 11.9;
const HALF_WIDTH = 17.5;
export type CameraMode = 'district' | 'field' | 'follow' | 'attract' | 'depot';

export class Streets {
  private readonly renderer: T.WebGLRenderer;
  private readonly scene = new T.Scene();
  private readonly camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 110);
  private readonly backdrop = new T.Color();
  private readonly aerialHaze = new T.Fog(0xabb9b8, 39, 93);
  private readonly streetAngle = new T.Quaternion();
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
  private readonly quality = new GraphicsQuality();
  private needsResize = true;
  private dpr = 0;
  private readonly depotScenery = expandedDistrict ? makeDepotScenery() : null;
  private district: DistrictScene | null = null;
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
    this.camera.position.set(0, CAMERA_Y, CAMERA_Z);
    this.camera.lookAt(0, 0, 0);
    this.streetAngle.copy(this.camera.quaternion);
    this.camera.updateMatrixWorld();
    this.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion);
    this.actors = new Actors(this.camera.quaternion);

    const sky = expandedDistrict
      ? new T.HemisphereLight(0xb9c8e3, 0x68636a, 1.72)
      : new T.HemisphereLight(0xfff0d7, 0x879597, 2.25);
    const sun = new T.DirectionalLight(
      expandedDistrict ? 0xf6bf81 : 0xffe6c6,
      expandedDistrict ? 1.23 : 2.05,
    );
    const bounce = new T.DirectionalLight(0xbde7ef, 0.72);
    sun.position.set(-11, 24, 13);
    bounce.position.set(16, 8, -14);
    this.scene.background = this.backdrop;
    this.scene.fog = this.aerialHaze;
    this.scene.add(
      sky,
      sun,
      bounce,
      this.actors.group,
      this.water.group,
      this.rust.mesh,
      this.airdrop.group,
      this.landing.group,
      this.threats.group,
      this.debris.group,
      this.fieldKit.group,
    );
    if (this.depotScenery) this.scene.add(this.depotScenery.group);
    new ResizeObserver(() => (this.needsResize = true)).observe(canvas);
    this.resize();
  }

  private projection() {
    const aspect = this.width / this.height;
    const horizontal =
      this.mode === 'district'
        ? Math.max(this.radius + 7.8, (this.radius * Math.abs(this.up.z) + 5.6) * aspect)
        : this.mode === 'field'
          ? Math.max(HALF_WIDTH, HALF_HEIGHT * aspect)
          : this.mode === 'depot'
            ? Math.max(6.7, 4.7 * aspect)
            : Math.max(this.mode === 'attract' ? 8.5 : 6.4, 7.4 * aspect);
    const vertical = horizontal / aspect;
    this.camera.left = -horizontal;
    this.camera.right = horizontal;
    this.camera.top = vertical;
    this.camera.bottom = -vertical;
    this.camera.updateProjectionMatrix();
  }

  private resize() {
    const dpr = window.devicePixelRatio || 1;
    if (!this.needsResize && dpr === this.dpr) return;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width <= 0 || height <= 0) return;
    this.needsResize = false;
    this.dpr = dpr;
    const density = pixelDensity(this.quality.tier, width, height, dpr);
    if (width === this.width && height === this.height && density === this.density) return;
    const aspectChanged = width !== this.width || height !== this.height;
    this.width = width;
    this.height = height;
    this.density = density;
    this.renderer.setDrawingBufferSize(width, height, density);
    if (aspectChanged) this.projection();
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

  drawGateOpening(amount: number) {
    this.depotScenery?.onceOpen(amount);
  }

  screenPoint(at: Point, height = 0) {
    this.projected.set(at.x, height, at.z).project(this.camera);
    return {
      x: (this.projected.x + 1) * this.width * 0.5,
      y: (1 - this.projected.y) * this.height * 0.5,
    };
  }

  aim(clientX: number, clientY: number): Point | null {
    const bounds = this.canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return null;
    const x = (clientX - bounds.left) / bounds.width;
    const y = (clientY - bounds.top) / bounds.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return null;
    this.resize();
    this.screen.set(x * 2 - 1, 1 - y * 2);
    this.ray.setFromCamera(this.screen, this.camera);
    if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return null;
    return { x: this.hit.x, z: this.hit.z };
  }

  draw(
    game: GameView,
    dt: number,
    reduced: boolean,
    mode: CameraMode = 'district',
    placement?: BuildFeedback,
  ) {
    reduced ||= this.motionPreference.matches;
    if (this.tracked !== game.player) {
      this.impact.reset();
      this.airdrop.clear();
    }
    const radius = districtRadius(game.map.district);
    const switched = this.mode !== mode || this.radius !== radius;
    this.radius = radius;
    this.mode = mode;
    this.resize();
    if (switched) {
      this.projection();
      this.canvas.dataset.camera = mode;
    }
    const follow = mode === 'follow';
    const xLimit = Math.max(0, this.radius - this.camera.right + 4);
    const zLimit = Math.max(0, this.radius - this.camera.top / Math.abs(this.up.z) + 4);
    const isDepot = mode === 'depot';
    const field = mode === 'field';
    // Match the original street camera in town; drift only when walking out to the shore.
    const edgePan = (p: number, deadZone: number, max: number) =>
      Math.sign(p) * Math.min(max, Math.max(0, Math.abs(p) - deadZone));
    if (this.depotScenery) this.depotScenery.group.visible = isDepot;
    const title = mode === 'attract';
    const wideTitle = title && this.width / this.height >= 1.22;
    const targetX = isDepot
      ? DEPOT_FRAME.x
      : wideTitle
        ? game.player.x - this.camera.right * 0.37
        : follow
          ? expandedDistrict
            ? T.MathUtils.clamp(game.player.x, -xLimit, xLimit)
            : game.player.x
          : field
            ? edgePan(game.player.x, this.camera.right * 0.66, xLimit)
            : 0;
    const targetZ = isDepot
      ? DEPOT_FRAME.z
      : title
        ? game.player.z + (wideTitle ? -2.3 : 4)
        : follow
          ? expandedDistrict
            ? T.MathUtils.clamp(game.player.z, -zLimit, zLimit)
            : game.player.z
          : field
            ? edgePan(game.player.z, (this.camera.top / Math.abs(this.up.z)) * 0.64, zLimit)
            : 0;
    const ease = switched || this.tracked !== game.player || reduced ? 1 : 1 - Math.exp(-18 * dt);
    this.focus.x += (targetX - this.focus.x) * ease;
    this.focus.z += (targetZ - this.focus.z) * ease;
    this.tracked = game.player;
    if (this.district?.map !== game.map) {
      if (this.district) {
        this.scene.remove(this.district.group);
        this.district.dispose();
      }
      this.district = new DistrictScene(game.map, this.camera.quaternion);
      this.scene.add(this.district.group);
      this.backdrop.setHex(palettes[game.map.district].backdrop);
      this.aerialHaze.color.copy(this.backdrop);
      this.water.clear();
      this.rust.clear();
    }

    this.time += dt;
    this.district.update(game, this.time, reduced, title || isDepot);
    this.actors.draw(game, this.time, reduced, placement, title || isDepot);
    const detail = graphicsProfiles[this.quality.tier].effects;
    this.landing.draw(
      game.phase === 'combat' && !title && !isDepot ? (game.landings ?? []) : [],
      this.time,
      reduced,
      detail,
    );
    if (game.phase === 'combat' && !title && !isDepot)
      this.airdrop.draw(game.airdrops, game.events, dt, reduced, detail);
    else if (this.airdrop.group.visible) this.airdrop.clear();
    if (game.phase === 'combat' && !title && !isDepot)
      this.threats.draw(game.enemies, game.threats, reduced);
    else this.threats.hide();
    if (!title && !isDepot) this.rust.draw(game, dt);
    this.water.draw(game, dt, reduced, detail);
    this.debris.draw(game.scenery, dt, reduced, detail);
    this.fieldKit.draw(title || isDepot ? undefined : game.survivors, game.player, reduced);

    if (isDepot) {
      this.camera.position.set(this.focus.x + 8.6, 22.5, this.focus.z + 24);
      this.camera.lookAt(this.focus.x, 0, this.focus.z);
    } else if (title) {
      // A low three-quarter angle for the title only. Play retains its original projection.
      const drift = reduced ? 0 : Math.sin(this.time * 0.28) * 0.55;
      this.camera.position.set(this.focus.x + 12 + drift, 18, this.focus.z + 24);
      this.camera.lookAt(this.focus.x, 0, this.focus.z);
    } else {
      this.camera.quaternion.copy(this.streetAngle);
      this.camera.position.set(this.focus.x, CAMERA_Y, CAMERA_Z + this.focus.z);
    }
    this.impact.step(dt, game.events, game.player, reduced || title || isDepot);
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
