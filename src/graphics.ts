export type GraphicsMode = 'auto' | 'ultra' | 'balanced' | 'performance';
type GraphicsTier = Exclude<GraphicsMode, 'auto'>;

const TIERS: readonly GraphicsTier[] = ['performance', 'balanced', 'ultra'];

export const graphicsProfiles = {
  ultra: { maxDpr: 2, pixels: 4_300_000, effects: 1 },
  balanced: { maxDpr: 1, pixels: 2_000_000, effects: 0.57 },
  performance: { maxDpr: 0.76, pixels: 900_000, effects: 0.3 },
} as const;

export function graphicsMode(value: unknown): GraphicsMode {
  return value === 'ultra' || value === 'balanced' || value === 'performance' ? value : 'auto';
}

export function pixelDensity(tier: GraphicsTier, width: number, height: number, dpr: number) {
  const { maxDpr, pixels } = graphicsProfiles[tier];
  return Math.min(dpr || 1, maxDpr, Math.sqrt(pixels / Math.max(1, width * height)));
}

/** Track present-to-present time, not simulation dt. Bias toward stable frames under load. */
export class GraphicsQuality {
  private mode: GraphicsMode = 'auto';
  private index = 2;
  private time = 0;
  private frames = 0;
  private slow = 0;
  private stableWindows = 0;

  get tier(): GraphicsTier {
    return this.mode === 'auto' ? TIERS[this.index] : this.mode;
  }

  select(mode: GraphicsMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.index = 2;
    this.time = this.frames = this.slow = this.stableWindows = 0;
  }

  sample(seconds: number) {
    // Background tabs and suspend/resume are not useful samples.
    if (this.mode !== 'auto' || seconds <= 0 || seconds >= 0.5) return;
    this.time += seconds;
    this.frames++;
    if (seconds > 0.025) this.slow++;
    if (this.time < 1.6) return;
    const average = this.time / this.frames;
    const slowRatio = this.slow / this.frames;
    if (average > 0.023 || slowRatio > 0.28) {
      this.index = Math.max(0, this.index - 1);
      this.stableWindows = 0;
    } else if (average < 0.018 && slowRatio < 0.06) {
      this.stableWindows++;
      if (this.stableWindows >= 4) {
        this.index = Math.min(TIERS.length - 1, this.index + 1);
        this.stableWindows = 0;
      }
    } else {
      this.stableWindows = 0;
    }
    this.time = this.frames = this.slow = 0;
  }
}
