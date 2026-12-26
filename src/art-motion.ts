import { valveOpen } from './nozzles';
import type { Cue } from './art-plate';

function hammerPulses() {
  const frames: Keyframe[] = [];
  for (let tick = 0; tick <= 110; tick++) {
    const opacity = Number(valveOpen('hammer', tick / 100));
    if (opacity !== frames.at(-1)?.opacity) {
      frames.push({ opacity, offset: tick / 110, easing: 'steps(1, end)' });
    }
  }
  return frames;
}

const frames: Record<Exclude<Cue, 'move'>, Keyframe[]> = {
  retarget: [{ opacity: 0 }, { opacity: 1, offset: 0.42 }, { opacity: 1, offset: 0.65 }, { opacity: 0 }],
  trace: [
    { strokeDasharray: '1 1', strokeDashoffset: 1 },
    { strokeDasharray: '1 1', strokeDashoffset: 0 },
  ],
  impact: [
    { transform: 'scale(.5)', opacity: 0 },
    { transform: 'scale(1.16)', opacity: 1, offset: 0.42 },
    { transform: 'scale(1)', opacity: 1 },
  ],
  expand: [
    { transform: 'scale(.18)', opacity: 0 },
    { transform: 'scale(1)', opacity: 1 },
  ],
  rise: [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }],
  load: [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
  turn: [{ transform: 'rotate(-110deg)' }, { transform: 'rotate(0)' }],
  slug: hammerPulses(),
  pivot: [{ transform: 'rotate(-82deg)' }, { transform: 'rotate(0)' }],
  orbit: [{ transform: 'rotate(-138deg)' }, { transform: 'rotate(0)' }],
  accelerate: [
    { transform: 'translateX(-58px)', easing: 'cubic-bezier(.45,0,.8,.55)' },
    { transform: 'translateX(0)' },
  ],
  kick: [
    { transform: 'translate(-18px, 42px)' },
    { transform: 'translate(70px, 42px)', offset: 0.42 },
    { transform: 'translate(90px, 21px)', offset: 0.51 },
    { transform: 'translate(70px, 0)', offset: 0.6 },
    { transform: 'translate(0, 0)' },
  ],
  // Follow the launch plate's quadratic guide, from (44,35) to the pad at (90,49).
  lob: Array.from({ length: 17 }, (_, i) => {
    const t = i / 16;
    const x = -46 * (1 - t);
    const y = -14 * (1 - t) - 104 * t * (1 - t);
    return { transform: `translate(${x}px, ${y}px)` };
  }),
};

const linearCues: readonly Cue[] = ['slug', 'kick', 'accelerate', 'lob'];

function play(layer: SVGGElement) {
  const { cue, start, duration, from } = layer.dataset;
  const effect = cue as Cue;
  const poses =
    effect === 'move'
      ? [{ transform: `translate(${from})` }, { transform: 'translate(0)' }]
      : frames[effect];
  return layer.animate(poses, {
    delay: Number(start),
    duration: Number(duration),
    easing: linearCues.includes(effect) ? 'linear' : 'cubic-bezier(.25,.65,.3,1)',
    fill: 'backwards',
  });
}

// Only active plates are observed. Leaving a scroller, changing panels or replacing
// a card cancels the effect and returns it to its explanatory pose.
let visible: IntersectionObserver | undefined;
let reduced: MediaQueryList;

function stop(svg: SVGSVGElement) {
  visible?.unobserve(svg);
  for (const animation of svg.getAnimations({ subtree: true })) animation.cancel();
}

export function replayArt(svg: SVGSVGElement) {
  if (!svg.classList.contains('item-demo')) return;
  stop(svg);
  if (reduced.matches || document.documentElement.dataset.reduced === 'true') return;
  let last: Animation | undefined;
  let finish = 0;
  for (const layer of svg.querySelectorAll<SVGGElement>('[data-cue]')) {
    const effect = play(layer);
    const end = Number(layer.dataset.start) + Number(layer.dataset.duration);
    if (end > finish) {
      finish = end;
      last = effect;
    }
  }
  if (!last) return;
  visible?.observe(svg);
  last.onfinish = () => visible?.unobserve(svg);
}

function preview(event: PointerEvent | FocusEvent) {
  if (!(event.target instanceof Element)) return;
  const control = event.target.closest('button, label, [role="option"], summary');
  if (!control || (event.relatedTarget instanceof Node && control.contains(event.relatedTarget))) return;
  if (event.type === 'focusin' && !event.target.matches(':focus-visible')) return;
  for (const svg of control.querySelectorAll<SVGSVGElement>('.item-demo')) replayArt(svg);
}

export function enablePreviews() {
  if (visible) return;
  reduced = matchMedia('(prefers-reduced-motion: reduce)');
  visible = new IntersectionObserver((entries) => {
    for (const entry of entries) if (!entry.isIntersecting) stop(entry.target as SVGSVGElement);
  });
  document.addEventListener('pointerover', preview);
  document.addEventListener('focusin', preview);
}
