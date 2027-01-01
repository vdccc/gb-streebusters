import * as T from 'three';
import type { FlightPose } from './flight';
import { MAX_SPLASHES } from './splash';

const up = new T.Vector3(0, 1, 0);

// The tapered end points back along the swept segment, without a trail of smaller drops.
function bead() {
  const geometry = new T.SphereGeometry(0.5, 8, 6);
  const points = geometry.getAttribute('position');
  const colors = new T.BufferAttribute(new Float32Array(points.count * 3), 3);
  const color = new T.Color();
  for (let i = 0; i < points.count; i++) {
    const y = points.getY(i);
    const taper = 1 + Math.min(0, y) * 1.5;
    points.setXYZ(i, points.getX(i) * taper, y < 0 ? y * 1.7 : y, points.getZ(i) * taper);
    color.setHex(y > 0.35 ? 0x8be4f3 : y < 0 ? 0x117fca : 0x36c8ec);
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  geometry.setAttribute('color', colors);
  return geometry;
}

export class SplashBeads {
  readonly mesh = new T.InstancedMesh(
    bead(),
    new T.MeshBasicMaterial({ vertexColors: true }),
    MAX_SPLASHES,
  );
  private readonly brush = new T.Object3D();
  private readonly direction = new T.Vector3();

  constructor() {
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.clear();
  }

  draw(shots: readonly FlightPose[] | undefined, reduced: boolean) {
    if (!shots?.length) return this.clear();
    this.mesh.count = 0;
    this.brush.scale.set(0.22, reduced ? 0.22 : 0.28, 0.22);
    for (const p of shots) {
      const direction = this.direction.set(p.x - p.from.x, p.height - p.fromY, p.z - p.from.z);
      if (direction.lengthSq() === 0) continue;
      this.brush.quaternion.setFromUnitVectors(up, direction.normalize());
      this.brush.position.set(p.x, p.height, p.z);
      this.brush.updateMatrix();
      this.mesh.setMatrixAt(this.mesh.count++, this.brush.matrix);
    }
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.visible) this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.mesh.count = 0;
    this.mesh.visible = false;
  }
}
