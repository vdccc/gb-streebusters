import { expect, test } from 'bun:test';
import { PavementFilm } from './view-water-film';

// A repeated hit adds coverage to one bounded footprint, not another mesh or material.
test('pavement saturates, survives the jet, dries, and resets between districts', () => {
  const film = new PavementFilm();
  const data = film.mesh.material.uniforms.film.value.image.data as Uint8Array;
  expect(film.mesh.visible).toBe(false);
  film.wet(1, -2, 1, 0.5);
  film.draw(1 / 60, false);
  const wet = data.reduce((a, b) => a + b, 0);
  expect(film.mesh.visible).toBe(true);
  expect(wet).toBeGreaterThan(0);
  expect(film.mesh.position.x).toBeCloseTo(1, 0);
  expect(film.mesh.position.z).toBeCloseTo(-2, 0);
  expect(film.mesh.scale.x).toBeLessThan(3);
  film.wet(1, -2, 1, 0.5);
  expect(data.reduce((a, b) => a + b, 0)).toBeGreaterThan(wet);
  for (let i = 0; i < 60; i++) film.draw(1 / 60, true);
  expect(film.mesh.visible).toBe(true);
  for (let i = 0; i < 1200; i++) film.draw(1 / 60, true);
  expect(film.mesh.visible).toBe(false);
  film.wet(-2, 0, 1, 0.75);
  film.draw(1 / 60, false);
  film.clear();
  expect(film.mesh.visible).toBe(false);
  expect(data.some((n) => n > 0)).toBe(false);
});
