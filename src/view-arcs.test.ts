import { expect, test } from 'bun:test';
import type { BufferAttribute, ShaderMaterial } from 'three';
import { MAX_ENEMIES } from './content';
import { ARC_LAYOUT, ArcBatch, arcSeed } from './view-arcs';

const STEP = 1 / 60;

function geometryOf(batch: ArcBatch) {
  return batch.mesh.geometry;
}

function positionOf(batch: ArcBatch) {
  return geometryOf(batch).getAttribute('position') as BufferAttribute;
}

function centers(batch: ArcBatch, rows: number, firstRow = 0) {
  const p = positionOf(batch).array as Float32Array;
  const out: { x: number; y: number; z: number }[] = [];
  for (let row = firstRow; row < firstRow + rows; row++) {
    const v = row * 6;
    out.push({
      x: (p[v] + p[v + 3]) / 2,
      y: p[v + 1],
      z: (p[v + 2] + p[v + 5]) / 2,
    });
  }
  return out;
}

function maxShift(a: { x: number; z: number }[], b: { x: number; z: number }[]) {
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    max = Math.max(max, Math.hypot(a[i].x - b[i].x, a[i].z - b[i].z));
  }
  return max;
}

test('lightning links are jagged bolts with anchored endpoints, not straight quads', () => {
  const batch = new ArcBatch('link');
  batch.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  batch.show(STEP, false);
  expect(batch.count).toBe(1);
  const g = geometryOf(batch);
  expect(ARC_LAYOUT.link.segments).toBeGreaterThanOrEqual(6);
  expect(g.drawRange.count).toBe(ARC_LAYOUT.link.indices);
  expect(ARC_LAYOUT.link.indices).toBeGreaterThan(2);

  const rows = centers(batch, ARC_LAYOUT.link.segments + 1);
  expect(Math.hypot(rows[0].x, rows[0].z)).toBeLessThan(1e-4);
  expect(Math.hypot(rows[rows.length - 1].x - 4, rows[rows.length - 1].z)).toBeLessThan(1e-4);
  for (let i = 1; i < rows.length - 1; i++) {
    expect(rows[i].x).toBeCloseTo((4 * i) / ARC_LAYOUT.link.segments, 4);
  }
  const lateral = rows.slice(1, -1).map((row) => Math.abs(row.z));
  expect(Math.max(...lateral)).toBeGreaterThan(0.06);
  expect(new Set(lateral.map((value) => value.toFixed(2))).size).toBeGreaterThan(3);
});

test('consecutive frames animate the bolt shape and time uniforms while anchoring ends', () => {
  const batch = new ArcBatch('link');
  batch.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  batch.show(STEP, false);
  const material = batch.mesh.material as ShaderMaterial;
  const time0 = material.uniforms.uTime.value as number;
  const flicker0 = material.uniforms.uFlicker.value as number;
  const before = centers(batch, ARC_LAYOUT.link.segments + 1);

  batch.show(STEP, false);
  const time1 = material.uniforms.uTime.value as number;
  const after = centers(batch, ARC_LAYOUT.link.segments + 1);
  expect(flicker0).toBe(1);
  expect(time1).toBeGreaterThan(time0);
  const shift = maxShift(before.slice(1, -1), after.slice(1, -1));
  expect(shift).toBeGreaterThan(0.002);
  expect(Math.hypot(after[0].x, after[0].z)).toBeLessThan(1e-4);
  expect(Math.hypot(after[after.length - 1].x - 4, after[after.length - 1].z)).toBeLessThan(1e-4);
});

test('branches fork off the bolt as dimmer animated filaments', () => {
  const batch = new ArcBatch('link');
  batch.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  batch.show(STEP, false);
  const weights = geometryOf(batch).getAttribute('intensity') as BufferAttribute;
  const p = positionOf(batch).array as Float32Array;
  const mainEndWeight = weights.getX((ARC_LAYOUT.link.segments + 1) * 2 - 1);
  const branchStart = (ARC_LAYOUT.link.segments + 1) * 2;
  let maxReach = 0;
  let minWeight = Infinity;
  let branchWeight = 0;
  for (let v = branchStart; v < ARC_LAYOUT.link.verts; v++) {
    const z = (p[v * 3 + 2] + p[v * 3 + 5]) / 2;
    const weight = weights.getX(v);
    maxReach = Math.max(maxReach, Math.abs(z));
    if (weight < mainEndWeight) branchWeight = Math.max(branchWeight, weight);
    minWeight = Math.min(minWeight, weight);
  }
  expect(maxReach).toBeGreaterThan(0.1);
  expect(branchWeight).toBeGreaterThan(0);
  expect(branchWeight).toBeLessThan(mainEndWeight);
  expect(minWeight).toBeGreaterThanOrEqual(0);

  const before = positionsFrom(batch, branchStart);
  batch.show(STEP, false);
  const after = positionsFrom(batch, branchStart);
  expect(maxShift(before, after)).toBeGreaterThan(0.001);
});

function positionsFrom(batch: ArcBatch, firstVertex: number) {
  const p = positionOf(batch).array as Float32Array;
  const out: { x: number; z: number }[] = [];
  for (let v = firstVertex; v < ARC_LAYOUT.link.verts; v += 2) {
    out.push({
      x: (p[v * 3] + p[v * 3 + 3]) / 2,
      z: (p[v * 3 + 2] + p[v * 3 + 5]) / 2,
    });
  }
  return out;
}

test('arc seeds and shapes are deterministic per endpoint pair and independent across arcs', () => {
  expect(arcSeed(0, 0, 4, 0)).toBe(arcSeed(0, 0, 4, 0));
  expect(arcSeed(0, 0, 4, 0)).not.toBe(arcSeed(0, 0, 0, 4));

  const first = new ArcBatch('link');
  const second = new ArcBatch('link');
  first.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  second.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  first.show(STEP, false);
  second.show(STEP, false);
  const a = centers(first, ARC_LAYOUT.link.segments + 1);
  const b = centers(second, ARC_LAYOUT.link.segments + 1);
  expect(maxShift(a, b)).toBe(0);
  const seedA = (geometryOf(first).getAttribute('seed') as BufferAttribute).getX(2);
  const seedB = (geometryOf(second).getAttribute('seed') as BufferAttribute).getX(2);
  expect(seedA).toBe(seedB);

  const multi = new ArcBatch('link');
  multi.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  multi.add({ x: 0, z: 4 }, { x: 0, z: 0 });
  multi.show(STEP, false);
  expect(multi.count).toBe(2);
  const seeds = geometryOf(multi).getAttribute('seed') as BufferAttribute;
  const firstSeed = seeds.getX(0);
  const secondSeed = seeds.getX(ARC_LAYOUT.link.verts);
  expect(firstSeed).not.toBe(secondSeed);
  const p = positionOf(multi).array as Float32Array;
  let arcSeedBefore = 0;
  let secondArcZ = 0;
  let secondArcX = 0;
  for (let row = 1; row < ARC_LAYOUT.link.segments; row++) {
    const v = row * 6;
    arcSeedBefore = Math.max(arcSeedBefore, Math.abs(p[v + 2]));
    const w = (ARC_LAYOUT.link.verts + row * 2) * 3;
    secondArcZ = Math.max(secondArcZ, Math.abs((p[w + 2] + p[w + 5]) / 2));
    secondArcX = Math.max(secondArcX, Math.abs((p[w] + p[w + 3]) / 2));
  }
  expect(arcSeedBefore).toBeGreaterThan(0.05);
  expect(secondArcX).toBeGreaterThan(0.05);
  expect(secondArcZ).toBeGreaterThan(0.05);
});

test('reduced motion slows and calms the bolt without freezing it', () => {
  const normal = new ArcBatch('link');
  const calm = new ArcBatch('link');
  for (const batch of [normal, calm]) batch.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  normal.show(STEP, false);
  calm.show(STEP, true);
  const normalMat = normal.mesh.material as ShaderMaterial;
  const calmMat = calm.mesh.material as ShaderMaterial;
  expect(calmMat.uniforms.uFlicker.value as number).toBeLessThan(
    normalMat.uniforms.uFlicker.value as number,
  );

  let normalTotal = 0;
  let calmTotal = 0;
  let calmMax = 0;
  let prevNormal = centers(normal, ARC_LAYOUT.link.segments + 1).slice(1, -1);
  let prevCalm = centers(calm, ARC_LAYOUT.link.segments + 1).slice(1, -1);
  for (let frame = 0; frame < 24; frame++) {
    normal.show(STEP, false);
    calm.show(STEP, true);
    const nextNormal = centers(normal, ARC_LAYOUT.link.segments + 1).slice(1, -1);
    const nextCalm = centers(calm, ARC_LAYOUT.link.segments + 1).slice(1, -1);
    normalTotal += maxShift(prevNormal, nextNormal);
    const calmShift = maxShift(prevCalm, nextCalm);
    calmTotal += calmShift;
    calmMax = Math.max(calmMax, calmShift);
    prevNormal = nextNormal;
    prevCalm = nextCalm;
  }
  const normalTime = normalMat.uniforms.uTime.value as number;
  const calmTime = calmMat.uniforms.uTime.value as number;
  expect(calmTime).toBeLessThan(normalTime);
  expect(calmMax).toBeGreaterThan(0);
  expect(calmTotal).toBeLessThan(normalTotal * 0.6);

  const rows = centers(calm, ARC_LAYOUT.link.segments + 1);
  expect(Math.max(...rows.slice(1, -1).map((row) => Math.abs(row.z)))).toBeGreaterThan(0.03);
});

test('pool caps hold, repeated beams coalesce, and buffers never grow', () => {
  const batch = new ArcBatch('link');
  expect(batch.capacity).toBe(3 * MAX_ENEMIES + 3);
  const geometry = geometryOf(batch);
  const positionCount = (geometry.getAttribute('position') as BufferAttribute).count;
  const indexCount = (geometry.index as BufferAttribute).count;
  expect(positionCount).toBe(batch.capacity * ARC_LAYOUT.link.verts);
  expect(indexCount).toBe(batch.capacity * ARC_LAYOUT.link.indices);

  for (let frame = 0; frame < 120; frame++) {
    batch.add({ x: 4, z: 0 }, { x: 0, z: 0 });
    batch.show(STEP, false);
    expect(batch.count).toBe(1);
  }
  expect(geometry.drawRange.count).toBe(ARC_LAYOUT.link.indices);
  expect((geometry.getAttribute('position') as BufferAttribute).updateRanges.length).toBeLessThanOrEqual(
    1,
  );

  for (let i = 0; i < batch.capacity + 30; i++) {
    const x = i * 4;
    batch.add({ x: x + 2, z: 0 }, { x, z: 0 });
  }
  expect(batch.count).toBeLessThanOrEqual(batch.capacity);
  batch.show(STEP, false);
  expect(batch.count).toBeLessThanOrEqual(batch.capacity);
  expect(geometry.drawRange.count).toBe(batch.count * ARC_LAYOUT.link.indices);
  expect((geometry.getAttribute('position') as BufferAttribute).count).toBe(positionCount);
  expect((geometry.index as BufferAttribute).count).toBe(indexCount);
});

test('forks are animated, seeded lightning filaments within their own budget', () => {
  const batch = new ArcBatch('fork');
  expect(batch.capacity).toBe(MAX_ENEMIES);
  batch.add({ x: 3, z: 1 });
  batch.show(STEP, false);
  expect(batch.count).toBe(1);
  const geometry = geometryOf(batch);
  expect(geometry.drawRange.count).toBe(ARC_LAYOUT.fork.indices);
  const rows = centers(batch, ARC_LAYOUT.fork.rows);
  expect(Math.min(...rows.map((row) => row.y))).toBeGreaterThan(0.8);
  expect(Math.max(...rows.map((row) => row.y))).toBeGreaterThan(1.15);
  const radial = rows.map((row) => Math.hypot(row.x - 3, row.z - 1));
  expect(Math.max(...radial)).toBeGreaterThan(0.3);

  const seed = (geometry.getAttribute('seed') as BufferAttribute).getX(0);
  const before = rows.map((row) => ({ x: row.x, z: row.z }));
  batch.show(STEP, false);
  const after = centers(batch, ARC_LAYOUT.fork.rows).map((row) => ({ x: row.x, z: row.z }));
  expect(maxShift(before, after)).toBeGreaterThan(0.001);

  const again = new ArcBatch('fork');
  again.add({ x: 3, z: 1 });
  again.show(STEP, false);
  expect((geometryOf(again).getAttribute('seed') as BufferAttribute).getX(0)).toBe(seed);
});

function strandCenters(batch: ArcBatch) {
  const firstRow = ARC_LAYOUT.link.strandStart / 2;
  return centers(batch, ARC_LAYOUT.link.rows - firstRow, firstRow).map((row) => ({
    x: row.x,
    z: row.z,
  }));
}

test('lightning bolts split into short tapered terminal strands around the destination tip', () => {
  const batch = new ArcBatch('link');
  batch.add({ x: 0, z: 0 }, { x: 4, z: 0 });
  batch.show(STEP, false);
  const layout = ARC_LAYOUT.link;
  expect(layout.strands).toBeGreaterThanOrEqual(2);
  expect(layout.strands).toBeLessThanOrEqual(5);
  expect(layout.strandRows).toBe(layout.strandSegments + 1);
  expect(layout.strandStart + layout.strands * layout.strandRows * 2).toBe(layout.verts);

  const p = positionOf(batch).array as Float32Array;
  const weights = geometryOf(batch).getAttribute('intensity') as BufferAttribute;
  const widthAtRow = (row: number) => {
    const o = row * 6;
    return Math.hypot(p[o] - p[o + 3], p[o + 2] - p[o + 5]);
  };
  const firstStrandRow = layout.strandStart / 2;
  const mainWidth = widthAtRow(5);
  const tips: { x: number; z: number }[] = [];
  for (let f = 0; f < layout.strands; f++) {
    const firstRow = firstStrandRow + f * layout.strandRows;
    const rows = centers(batch, layout.strandRows, firstRow);
    expect(Math.hypot(rows[0].x, rows[0].z)).toBeLessThan(1e-4);
    const tip = rows[rows.length - 1];
    const dist = Math.hypot(tip.x, tip.z);
    expect(dist).toBeGreaterThan(0.14);
    expect(dist).toBeLessThan(0.8);
    tips.push(tip);

    const lastRow = firstRow + layout.strandRows - 1;
    const rootWidth = widthAtRow(firstRow + 1);
    const tipWidth = widthAtRow(lastRow);
    expect(rootWidth).toBeLessThan(mainWidth * 0.75);
    expect(tipWidth).toBeLessThan(rootWidth * 0.4);
    expect(tipWidth).toBeGreaterThan(0);
    expect(weights.getX(lastRow * 2)).toBeLessThan(weights.getX((firstRow + 1) * 2));
    expect(weights.getX(lastRow * 2)).toBeGreaterThan(0);
  }
  expect(tips.filter((tip) => tip.x < -0.06).length).toBeGreaterThanOrEqual(2);
  expect(Math.max(...tips.map((tip) => tip.z))).toBeGreaterThan(0.08);
  expect(Math.min(...tips.map((tip) => tip.z))).toBeLessThan(-0.08);
  const directions = new Set(tips.map((tip) => Math.round((Math.atan2(tip.z, tip.x) * 180) / Math.PI)));
  expect(directions.size).toBe(layout.strands);
});

test('terminal strands flicker deterministically while the main endpoint stays pinned', () => {
  const batch = new ArcBatch('link');
  const twin = new ArcBatch('link');
  for (const b of [batch, twin]) b.add({ x: 0, z: 0 }, { x: 4, z: 0 });
  batch.show(STEP, false);
  twin.show(STEP, false);
  const before = strandCenters(batch);
  expect(maxShift(before, strandCenters(twin))).toBe(0);

  let maxMove = 0;
  for (let frame = 0; frame < 6; frame++) {
    batch.show(STEP, false);
    twin.show(STEP, false);
    const next = strandCenters(batch);
    maxMove = Math.max(maxMove, maxShift(before, next));
    expect(maxShift(next, strandCenters(twin))).toBe(0);
  }
  expect(maxMove).toBeGreaterThan(0.003);

  const firstStrandRow = ARC_LAYOUT.link.strandStart / 2;
  const final = strandCenters(batch);
  for (let f = 0; f < ARC_LAYOUT.link.strands; f++) {
    const root = final[f * ARC_LAYOUT.link.strandRows];
    expect(Math.hypot(root.x, root.z)).toBeLessThan(1e-4);
  }
  const mainEnd = centers(batch, 1, ARC_LAYOUT.link.segments)[0];
  expect(Math.hypot(mainEnd.x, mainEnd.z)).toBeLessThan(1e-4);
  const seedBatch = new ArcBatch('link');
  seedBatch.add({ x: 0, z: 0 }, { x: 4, z: 0 });
  seedBatch.show(STEP, false);
  expect(strandCenters(seedBatch)[1].x).toBeCloseTo(before[1].x, 6);
  expect(firstStrandRow).toBeGreaterThan(ARC_LAYOUT.link.segments);
});

test('reduced motion keeps terminal strands visible but calmer than normal', () => {
  const normal = new ArcBatch('link');
  const calm = new ArcBatch('link');
  for (const b of [normal, calm]) b.add({ x: 0, z: 0 }, { x: 4, z: 0 });
  normal.show(STEP, false);
  calm.show(STEP, true);
  const tipReach = (batch: ArcBatch) =>
    Math.max(...strandCenters(batch).map((row) => Math.hypot(row.x, row.z)));
  expect(tipReach(calm)).toBeGreaterThan(0.12);

  let prevNormal = strandCenters(normal);
  let prevCalm = strandCenters(calm);
  let normalTotal = 0;
  let calmTotal = 0;
  for (let frame = 0; frame < 24; frame++) {
    normal.show(STEP, false);
    calm.show(STEP, true);
    const nextNormal = strandCenters(normal);
    const nextCalm = strandCenters(calm);
    normalTotal += maxShift(prevNormal, nextNormal);
    calmTotal += maxShift(prevCalm, nextCalm);
    prevNormal = nextNormal;
    prevCalm = nextCalm;
  }
  expect(calmTotal).toBeGreaterThan(0);
  expect(calmTotal).toBeLessThan(normalTotal * 0.6);
});

test('fork filaments end in paired short tapered tip strands', () => {
  const batch = new ArcBatch('fork');
  batch.add({ x: 3, z: 1 });
  batch.show(STEP, false);
  const layout = ARC_LAYOUT.fork;
  expect(layout.tips).toBeGreaterThanOrEqual(2);
  const p = positionOf(batch).array as Float32Array;
  const weights = geometryOf(batch).getAttribute('intensity') as BufferAttribute;
  const widthAtRow = (row: number) => {
    const o = row * 6;
    return Math.hypot(p[o] - p[o + 3], p[o + 2] - p[o + 5]);
  };
  const rowsPerFilament = layout.segments + 1 + layout.tips * layout.tipRows;
  expect(rowsPerFilament * layout.filaments).toBe(layout.rows);
  for (let f = 0; f < layout.filaments; f++) {
    const baseRow = f * rowsPerFilament;
    const filamentTip = centers(batch, 1, baseRow + layout.segments)[0];
    const filamentRadius = Math.hypot(filamentTip.x - 3, filamentTip.z - 1);
    for (let t = 0; t < layout.tips; t++) {
      const tipRow = baseRow + layout.segments + 1 + t * layout.tipRows;
      const tip = centers(batch, layout.tipRows, tipRow);
      expect(Math.hypot(tip[0].x - filamentTip.x, tip[0].z - filamentTip.z)).toBeLessThan(1e-4);
      expect(tip[0].y).toBeCloseTo(filamentTip.y, 4);
      const endRadius = Math.hypot(tip[tip.length - 1].x - 3, tip[tip.length - 1].z - 1);
      expect(endRadius).toBeGreaterThan(filamentRadius);
      const lastRow = tipRow + layout.tipRows - 1;
      expect(widthAtRow(lastRow)).toBeLessThan(widthAtRow(tipRow + 1) * 0.45);
      expect(weights.getX(lastRow * 2)).toBeLessThan(weights.getX((tipRow + 1) * 2));
      expect(weights.getX(lastRow * 2)).toBeGreaterThan(0);
    }
  }

  const before = centers(batch, layout.rows).map((row) => ({ x: row.x, z: row.z }));
  batch.show(STEP, false);
  const after = centers(batch, layout.rows).map((row) => ({ x: row.x, z: row.z }));
  expect(maxShift(before, after)).toBeGreaterThan(0.001);
});

test('clear removes arcs, resets time, and allows a fresh beam', () => {
  const batch = new ArcBatch('link');
  batch.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  batch.show(STEP, false);
  batch.clear();
  expect(batch.count).toBe(0);
  expect(geometryOf(batch).drawRange.count).toBe(0);
  expect((batch.mesh.material as ShaderMaterial).uniforms.uTime.value as number).toBe(0);
  batch.show(STEP, false);
  expect(batch.count).toBe(0);
  expect(geometryOf(batch).drawRange.count).toBe(0);

  batch.add({ x: 4, z: 0 }, { x: 0, z: 0 });
  batch.show(STEP, false);
  expect(batch.count).toBe(1);
  expect(geometryOf(batch).drawRange.count).toBe(ARC_LAYOUT.link.indices);
});
