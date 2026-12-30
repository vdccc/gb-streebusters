import type { InstancedMesh } from 'three';
import { MAX_ENEMIES } from '../src/content';
import { scriptedInput } from '../src/polygon/controllers';
import { fixture } from '../src/polygon/fixtures';
import { TrialSession } from '../src/polygon/session';
import { Streets } from '../src/view';

function distribution(values: number[]) {
  values.sort((a, b) => a - b);
  return {
    median: values[Math.floor(values.length / 2)],
    p95: values[Math.ceil(values.length * 0.95) - 1],
  };
}

function instances(streets: Streets) {
  let total = 0;
  streets['actors'].group.traverseVisible((object) => {
    const mesh = object as InstancedMesh;
    if (!mesh.isInstancedMesh) return;
    if (mesh.count > mesh.instanceMatrix.count) throw Error(`Instance overflow: ${mesh.name}`);
    total += mesh.count;
  });
  return total;
}

export async function benchmark() {
  const canvas = document.querySelector<HTMLCanvasElement>('#street')!;
  const streets = new Streets(canvas);
  streets.setGraphics('performance');
  const renderer = streets['renderer'];
  const gl = renderer.getContext();
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  const device = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  const spec = fixture('F1');
  const spawns = Array.from({ length: MAX_ENEMIES }, (_, i) => ({
    ...spec.spawns[0],
    id: `clerk-${i}`,
    position: { x: (i % 16) - 7, z: Math.floor(i / 16) - 6 },
  }));
  const session = new TrialSession({
    ...spec,
    spawns,
    player: { ...spec.player, position: { x: 0.5, z: 7.5 } },
  });
  const input = () => scriptedInput(session);
  const runs = [];
  for (let pass = 0; pass <= 4; pass++) {
    if (pass) session.reset();
    session.action({ kind: 'resume' });
    const frameMs: number[] = [];
    const tickMs: number[] = [];
    let previous = await new Promise<number>(requestAnimationFrame);
    let elapsed = 0;
    for (let frame = 0; frame < 32; frame++) {
      const now = await new Promise<number>(requestAnimationFrame);
      if (document.hidden) throw Error('Background measurement');
      const delta = now - previous;
      previous = now;
      elapsed += delta;
      const start = performance.now();
      const steps = session.play(delta / 1000, input);
      const duration = performance.now() - start;
      if (frame >= 7) {
        frameMs.push(delta);
        if (steps) tickMs.push(duration / steps);
      }
      streets.draw(session.game, delta / 1000, false, 'field');
      session.game.events.length = 0;
    }
    const debt = Math.round(elapsed * 0.06 - session.combatTick - 0.5);
    const bodies = session.game.enemies.length;
    const liveInstances = instances(streets);
    if (debt > 0 || bodies !== MAX_ENEMIES || liveInstances < bodies || gl.getError()) {
      throw Error(JSON.stringify({ debt, bodies, liveInstances, conflict: session.conflict }));
    }
    runs.push({
      pass,
      bodies,
      liveInstances,
      debt,
      calls: renderer.info.render.calls,
      ...renderer.info.memory,
      frameMs: distribution(frameMs),
      meanTickMsPerBatch: distribution(tickMs),
    });
  }
  return { device, viewport: [innerWidth, innerHeight], runs };
}
