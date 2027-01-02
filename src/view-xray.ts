import * as T from 'three';

/** Light neutral grey that reads as a faint luminous silhouette over roofs and walls. */
export const XRAY_COLOR = 0xd8d8d8;
export const XRAY_OPACITY = 0.32;
export const XRAY_RENDER_ORDER = 3;
export const XRAY_SOURCE_RENDER_ORDER = 4;

/**
 * Unlit, faint grey ghost pass. It alpha-blends like a translucent overlay but stays in
 * the opaque queue so it renders after the environment and before actors/gear. That way
 * `GreaterDepth` compares against buildings and terrain only: occluded parts shine
 * through, while visible bots and gear (including their own inner parts) never double.
 */
export const xrayMaterial = new T.MeshBasicMaterial({
  color: XRAY_COLOR,
  transparent: false,
  opacity: XRAY_OPACITY,
  blending: T.CustomBlending,
  blendEquation: T.AddEquation,
  blendSrc: T.SrcAlphaFactor,
  blendDst: T.OneMinusSrcAlphaFactor,
  blendEquationAlpha: T.AddEquation,
  blendSrcAlpha: T.OneFactor,
  blendDstAlpha: T.OneMinusSrcAlphaFactor,
  depthTest: true,
  depthWrite: false,
  depthFunc: T.GreaterDepth,
  fog: false,
  toneMapped: false,
});

/**
 * Mirrors selected scene meshes into the ghost pass. A ghost lives under its source
 * with an identity local transform, so it inherits every parent/pose change for free
 * and shares the source geometry; instanced ghosts also share the source matrix buffer.
 */
export class XRay {
  private readonly ghosts = new Map<T.Object3D, T.Mesh>();
  private readonly stack: T.Object3D[] = [];

  private static opaque(mesh: T.Mesh) {
    const material = mesh.material;
    return Array.isArray(material)
      ? material.every((entry) => !entry.transparent)
      : !material.transparent;
  }

  mirror(source: T.Mesh): T.Mesh {
    const existing = this.ghosts.get(source);
    if (existing) return existing;
    const ghost =
      source instanceof T.InstancedMesh
        ? new T.InstancedMesh(source.geometry, xrayMaterial, source.instanceMatrix.count)
        : new T.Mesh(source.geometry, xrayMaterial);
    if (ghost instanceof T.InstancedMesh && source instanceof T.InstancedMesh) {
      ghost.instanceMatrix = source.instanceMatrix;
      ghost.count = source.count;
    }
    ghost.name = `xray-${source.name || source.type.toLowerCase()}`;
    ghost.userData.xray = true;
    ghost.renderOrder = XRAY_RENDER_ORDER;
    ghost.frustumCulled = source.frustumCulled;
    if (source.renderOrder < XRAY_SOURCE_RENDER_ORDER) source.renderOrder = XRAY_SOURCE_RENDER_ORDER;
    source.add(ghost);
    this.ghosts.set(source, ghost);
    return ghost;
  }

  sync(source: T.Mesh): T.Mesh {
    const ghost = this.mirror(source);
    if (ghost.geometry !== source.geometry) ghost.geometry = source.geometry;
    if (ghost.frustumCulled !== source.frustumCulled) ghost.frustumCulled = source.frustumCulled;
    if (ghost instanceof T.InstancedMesh && source instanceof T.InstancedMesh) {
      if (ghost.instanceMatrix !== source.instanceMatrix) ghost.instanceMatrix = source.instanceMatrix;
      ghost.count = source.count;
    }
    return ghost;
  }

  forget(source: T.Object3D) {
    const ghost = this.ghosts.get(source);
    if (!ghost) return;
    ghost.removeFromParent();
    this.ghosts.delete(source);
  }

  /** Mirrors every opaque mesh under a hierarchy; safe to call every frame once settled. */
  mirrorTree(root: T.Object3D) {
    const stack = this.stack;
    stack.length = 0;
    stack.push(root);
    while (stack.length) {
      const object = stack.pop()!;
      if (object.userData.xray) continue;
      if (object instanceof T.Mesh && XRay.opaque(object)) this.sync(object);
      const children = object.children;
      for (let i = children.length - 1; i >= 0; i--) {
        const child = children[i];
        if (!child.userData.xray) stack.push(child);
      }
    }
  }

  clear() {
    for (const ghost of this.ghosts.values()) ghost.removeFromParent();
    this.ghosts.clear();
  }
}
