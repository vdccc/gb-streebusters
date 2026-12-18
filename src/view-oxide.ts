// Fixed, world- or hull-space noise: the oxide must never swim as the camera moves.
export const oxideNoise = `
float oxideHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float oxideNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.-2.*f);
  return mix(mix(oxideHash(i),oxideHash(i+vec2(1.,0.)),f.x),
             mix(oxideHash(i+vec2(0.,1.)),oxideHash(i+1.),f.x),f.y);
}
float oxideClusters(vec2 p) {
  return oxideNoise(p*3.9)*.58 + oxideNoise(p*11.7)*.30 + oxideNoise(p*29.)*.12;
}
vec3 oxideColor(float crust, float pits) {
  return mix(vec3(.105,.019,.009),vec3(.69,.159,.024), crust) * mix(.67,1.08,pits);
}
`;
