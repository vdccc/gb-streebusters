import * as T from 'three';
import type { FlightPose } from './flight';
import { MAX_SPLASHES } from './splash';
import { waterDropGeometry, waterDropMaterial } from './view-water-drop';

const up = new T.Vector3(0, 1, 0);

export class SplashBeads {
  readonly mesh = new T.InstancedMesh(
    waterDropGeometry,
    waterDropMaterial({ vertexColors: true }),
    MAX_SPLASHES,
  );
  private readonly brush = new T.Object3D();
  private readonly direction = new T.Vector3();

  constructor() {
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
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
