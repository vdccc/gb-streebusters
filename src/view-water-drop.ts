import * as T from 'three';

export const WATER_DEEP = 0x0b5c92;
export const WATER_BODY = 0x3cc8ee;
export const WATER_FOAM = 0xf0fdff;

const TAPER = 1.6;
const STRETCH = 1.75;

/** A teardrop along +Y: rounded head at +0.5, tapered tail near -0.875. */
function teardrop() {
  const geometry = new T.SphereGeometry(0.5, 10, 8);
  const points = geometry.getAttribute('position') as T.BufferAttribute;
  const colors = new Float32Array(points.count * 3);
  const color = new T.Color();
  for (let i = 0; i < points.count; i++) {
    const x = points.getX(i);
    const y = points.getY(i);
    const z = points.getZ(i);
    if (y < 0) {
      const taper = 1 + y * TAPER;
      points.setXYZ(i, x * taper, y * STRETCH, z * taper);
    } else {
      points.setXYZ(i, x, y, z);
    }
    color.setHex(y > 0.35 ? 0x8be4f3 : y < 0 ? 0x117fca : 0x36c8ec);
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Same teardrop geometry for splash beads, loose droplets and hammer slugs. */
export const waterDropGeometry = teardrop();

/**
 * Glossy translucent water: blue body, bright foam/rim and a sharp wet highlight.
 * Per-vertex or per-instance colours tint non-water droplets while blue ones stay watery.
 */
export function waterDropMaterial(options: { vertexColors?: boolean; opacity?: number } = {}) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexColors: options.vertexColors ?? false,
    uniforms: {
      uDeep: { value: new T.Color(WATER_DEEP) },
      uBody: { value: new T.Color(WATER_BODY) },
      uFoam: { value: new T.Color(WATER_FOAM) },
      uGloss: { value: 0.94 },
      uOpacity: { value: options.opacity ?? 1 },
    },
    vertexShader: `
      varying vec3 vNormal;
      varying vec3 vEye;
      varying vec3 vTint;
      void main() {
        vec3 n = normal;
        mat4 world;
        #ifdef USE_INSTANCING
          world = modelMatrix * instanceMatrix;
          n = mat3(instanceMatrix) * n;
        #else
          world = modelMatrix;
        #endif
        vec4 mv = viewMatrix * world * vec4(position, 1.0);
        vNormal = normalize(normalMatrix * n);
        vEye = normalize(-mv.xyz);
        vec3 tint = vec3(0.32, 0.82, 0.96);
        #ifdef USE_COLOR
          tint = color;
        #endif
        #ifdef USE_INSTANCING_COLOR
          tint = instanceColor;
        #endif
        vTint = tint;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uDeep, uBody, uFoam;
      uniform float uGloss, uOpacity;
      varying vec3 vNormal, vEye, vTint;
      void main() {
        vec3 n = normalize(vNormal);
        vec3 eye = normalize(vEye);
        float ndv = clamp(dot(n, eye), 0., 1.);
        float rim = pow(1. - ndv, 2.4);
        vec3 light = normalize(vec3(-0.35, 0.78, 0.52));
        float diffuse = max(dot(n, light), 0.);
        vec3 halfDir = normalize(light + eye);
        float spec = pow(max(dot(n, halfDir), 0.), 38.) * uGloss;
        float sheen = pow(max(dot(n, halfDir), 0.), 7.);
        float watery = smoothstep(0.04, 0.32, vTint.b - vTint.r);
        vec3 water = mix(uDeep, uBody, clamp(0.2 + ndv * 0.72 + diffuse * 0.24, 0., 1.));
        water = mix(water, uFoam, clamp(spec + sheen * 0.22 + rim * 0.28, 0., 1.));
        vec3 base = mix(vTint * (0.76 + 0.24 * ndv), water, 0.25 + 0.72 * watery);
        base = mix(base, uFoam, clamp(spec * (0.55 + 0.42 * watery) + rim * 0.14, 0., 1.));
        float alpha = uOpacity * clamp(0.7 + rim * 0.22 + spec * 0.34 + 0.1 * watery, 0., 0.98);
        gl_FragColor = vec4(base, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
