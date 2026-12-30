import { CALL_ORDER } from './calls';

export const CAMPAIGN_WAVES = 19;
export const YOKAI_AFTER = 10;
export const EXTRA_DISTRICTS = ['lockworks', 'exchange', 'spillway'] as const;
export type ExtraDistrict = (typeof EXTRA_DISTRICTS)[number];

export function extensionWave(wave: number): number {
  if (!Number.isInteger(wave) || wave <= YOKAI_AFTER || wave > CAMPAIGN_WAVES) return 0;
  return wave - YOKAI_AFTER;
}

export function extensionDistrict(wave: number): ExtraDistrict | undefined {
  const local = extensionWave(wave);
  return local ? EXTRA_DISTRICTS[Math.floor((local - 1) / 3)] : undefined;
}

export function afterDefense(wave: number, call: boolean): 'upgrade' | 'yokai' | 'receiver' | 'finish' {
  if (call) return wave >= CALL_ORDER.length ? 'finish' : 'upgrade';
  if (wave === YOKAI_AFTER) return 'yokai';
  if (wave === CAMPAIGN_WAVES) return 'receiver';
  return 'upgrade';
}
