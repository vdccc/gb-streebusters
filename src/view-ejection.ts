import * as T from 'three';
import type { GameView } from './model';
import { blue, ink, paper, sculpt, water } from './view-craft';

const orange = 0xff6524;
const panels = [blue, paper, ink, orange, 0x5282a1];

export function showEjection(game: GameView) {
  return game.player.hp <= 0 && (game.phase === 'defeat' || (game.phase === 'summary' && !game.evicted));
}

function capsule() {
  return sculpt((p) => {
    p.part('tube', 0, -0.54, 0, 0.68, 0.28, 0.68, ink);
    p.part('bevel', 0, 0, 0, 1.15, 1.18, 1.15, paper);
    p.part('tube', 0, -0.33, 0, 1.2, 0.24, 1.2, orange);
    p.part('ball', 0, 0.48, 0, 1.04, 0.76, 1.04, orange);
    p.part('armor', 0, 0.29, 0.39, 0.85, 0.61, 0.45, ink);
    p.part('armor', 0, 0.31, 0.44, 0.69, 0.46, 0.43, water);
    for (const side of [-1, 1]) p.part('armor', side * 0.55, -0.27, 0, 0.28, 0.79, 0.54, blue);
  });
}

function cloudDeck() {
  const material = new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { height: { value: 0 } },
    vertexShader: `varying vec2 ground;
      void main(){
        ground=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `varying vec2 ground;
      uniform float height;
      float hash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
      }
      void main(){
        vec2 p=ground*.095+height*vec2(.003,.014);
        float cloud=.58*noise(p)+.29*noise(p*2.7)+.13*noise(p*6.5);
        float alpha=smoothstep(3.,29.,height+10.*(cloud-.5));
        gl_FragColor=vec4(mix(vec3(.21,.41,.61),vec3(.95,.99,1.),smoothstep(.15,.83,cloud)),alpha);
        #include <colorspace_fragment>
      }`,
  });
  const deck = new T.Mesh(new T.PlaneGeometry(512, 512), material);
  deck.rotation.x = -Math.PI / 2;
  deck.renderOrder = 20;
  return deck;
}

/** The evacuation countdown drives the whole shot, including the debris landing. */
export class Ejection {
  readonly group = new T.Group();
  private readonly pod = capsule();
  private readonly mist = cloudDeck();
  cameraLift = 0;
  private readonly fireball = new T.Mesh(
    new T.IcosahedronGeometry(1, 1),
    new T.MeshBasicMaterial({ transparent: true, depthWrite: false }),
  );
  private readonly exhaust = new T.Mesh(
    new T.ConeGeometry(0.35, 1, 10),
    new T.MeshBasicMaterial({ color: 0xffe395 }),
  );
  private readonly shards = new T.InstancedMesh(new T.BoxGeometry(), new T.MeshLambertMaterial(), 24);
  private readonly smoke = new T.InstancedMesh(
    new T.IcosahedronGeometry(1),
    new T.MeshLambertMaterial({ color: 0xbac7cd, transparent: true, depthWrite: false }),
    28,
  );
  private readonly brush = new T.Object3D();

  constructor() {
    this.exhaust.rotation.x = Math.PI;
    this.smoke.frustumCulled = this.shards.frustumCulled = false;
    const color = new T.Color();
    for (let i = 0; i < this.shards.count; i++) {
      color.setHex(panels[i % panels.length]);
      this.shards.setColorAt(i, color);
    }
    this.fireball.position.y = 0.85;
    this.group.add(this.mist, this.fireball, this.shards, this.pod, this.exhaust, this.smoke);
  }

  draw(t: number, reduced: boolean) {
    this.scatter(reduced ? 2 : t);
    const blast = Math.min(1, t / 0.42);
    this.fireball.visible = !reduced && blast < 1;
    this.fireball.scale.setScalar(0.85 + 2.35 * Math.sin(blast * Math.PI * 0.85));
    this.fireball.material.color.setRGB(
      1,
      0.08 + 0.9 * (1 - blast) ** 3,
      0.015 + 0.45 * (1 - blast) ** 6,
    );
    this.fireball.material.opacity = 1 - blast * blast;
    const burn = Math.max(0, t - 0.12);
    const height = reduced ? 2.5 : 1.1 + 6 * burn + 15 * burn * burn;
    this.pod.position.y = height;
    this.pod.rotation.y = reduced ? 0 : 0.38 * Math.sin(t * 5);
    this.cameraLift = reduced ? 0 : height - 3 * (1 - Math.exp(-height / 3));
    this.mist.visible = !reduced && height > 4;
    this.mist.position.y = Math.max(0, height - 8);
    this.mist.material.uniforms.height.value = height;
    this.exhaust.visible = !reduced && burn > 0;
    const length = Math.min(height - 0.7, 3.8 + 0.38 * Math.sin(80 * t));
    this.exhaust.scale.y = length;
    this.exhaust.position.y = height - 0.65 - length / 2;
    this.trail(burn, reduced);
  }

  private scatter(t: number) {
    const b = this.brush;
    for (let i = 0; i < this.shards.count; i++) {
      const a = i * 2.4;
      const flight = 0.46 + (i % 7) * 0.13;
      const u = Math.min(1, t / flight);
      const r = (0.45 + ((i * 17) % 23) * 0.23) * u * (2 - u);
      const y = 0.14 + (1 - u) * (1 + u * 10 * flight);
      b.position.set(Math.sin(a) * r, y, Math.cos(a) * r);
      b.rotation.set(u * Math.PI * (2 + (i % 4)), a, u * Math.PI * 4);
      b.scale.set(0.24 + (i % 4) * 0.12, 0.19, 0.34 + (i % 3) * 0.15);
      b.updateMatrix();
      this.shards.setMatrixAt(i, b.matrix);
    }
    this.shards.instanceMatrix.needsUpdate = true;
  }

  private trail(t: number, reduced: boolean) {
    const mesh = this.smoke;
    mesh.visible = !reduced && t > 0 && t < 2.6;
    if (!mesh.visible) return;
    mesh.material.opacity = Math.min(0.84, (2.6 - t) * 0.6);
    const b = this.brush;
    mesh.count = 0;
    for (let i = 0; i < mesh.instanceMatrix.count; i++) {
      const age = t - i * 0.032;
      if (age <= 0) break;
      const drift = 0.13 + age * 0.32;
      b.position.set(
        Math.sin(i * 4) * drift,
        0.3 + i * 0.22 + i * i * 0.015 + age,
        Math.cos(i * 4) * drift,
      );
      b.scale.setScalar(Math.min(1.25, 0.14 + age * 0.76));
      b.updateMatrix();
      mesh.setMatrixAt(mesh.count++, b.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}
