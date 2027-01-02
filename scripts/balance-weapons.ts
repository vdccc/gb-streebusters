import { writeFileSync } from 'node:fs';
import {
  measureBalance,
  type BalanceReport,
  type BandSummary,
  type MutatorBandGroup,
} from '../src/balance/weapons';

function fixed(value: number, digits = 2) {
  return value.toFixed(digits);
}

function signedPct(value: number | null) {
  if (value === null) return 'n/a';
  return `${value >= 0 ? '+' : ''}${value.toFixed(1)}%`;
}

function plainPct(value: number | null) {
  return value === null ? 'n/a' : `${value.toFixed(1)}%`;
}

function table(headers: readonly string[], rows: readonly (readonly string[])[]) {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => row[index]?.length ?? 0)),
  );
  const line = (cells: readonly string[]) =>
    cells
      .map((cell, index) => cell.padEnd(widths[index]))
      .join('  ')
      .trimEnd();
  console.log(line(headers));
  console.log(line(widths.map((width) => '-'.repeat(width))));
  for (const row of rows) console.log(line(row));
}

function printBand(name: string, band: BandSummary) {
  const ratio = band.ratio === null ? 'n/a' : fixed(band.ratio, 3);
  const gap = band.gapPct === null ? 'n/a' : `${fixed(band.gapPct, 1)}%`;
  console.log(
    `${name}: n=${band.count} min=${fixed(band.min)} (${band.minId}) max=${fixed(band.max)} (${band.maxId}) ` +
      `mean=${fixed(band.mean)} ratio=${ratio} target<=${fixed(band.targetRatio, 2)} ` +
      `pass=${band.pass ? 'YES' : 'NO'} gap=${gap} spread=${fixed(band.relativeSpreadPct ?? 0, 1)}%`,
  );
  for (const item of band.outliers) {
    const excess = item.excessPct === null ? 'n/a' : `${fixed(item.excessPct, 2)}%`;
    const change = item.requiredChangePct === null ? 'n/a' : signedPct(item.requiredChangePct);
    const deviation = signedPct(item.deviationFromMeanPct);
    const pair =
      item.worstPairId === null
        ? ''
        : ` worstPair=${item.worstPairId}(${fixed(item.worstPairRatio ?? 0, 3)})`;
    console.log(
      `  outside ${item.id}: value=${fixed(item.value)} direction=${item.direction} ` +
        `excess=${excess} required=${change}${pair} vsMean=${deviation}`,
    );
  }
}

function printGroup(name: string, group: MutatorBandGroup) {
  console.log(`\nMutator band ${name} (${group.metric}%, ${group.ids.join(', ')}):`);
  printBand(`  ${group.metric} %`, group.band);
}

function printReport(report: BalanceReport, out: string | null) {
  console.log(
    `Balance baseline: ${report.harness.ticks} ticks (${report.harness.intervalSeconds}s) ` +
      `soft ${report.harness.targetKind} @ ${report.harness.targetHp} HP, tank ${report.harness.tankBypassLiters} L` +
      (out ? ` -> ${out}` : ''),
  );

  console.log('\nWeapons (continuous fire, stationary soft target):');
  table(
    [
      'weapon',
      'label',
      'flags',
      'range',
      'L/20s',
      'L/s',
      'damage',
      'DPS',
      'hits',
      'kills',
      'ok',
      'capacitor/20s',
    ],
    report.weapons.map((row) => [
      row.id,
      row.label,
      `${row.special ? 'special' : '-'}${row.waterExempt ? ',water-exempt' : ''}`,
      fixed(row.range, 1),
      row.waterExempt ? 'exempt' : fixed(row.liters),
      row.waterExempt ? 'exempt' : fixed(row.litersPerSecond),
      fixed(row.damage, 1),
      fixed(row.dps, 2),
      String(row.hits),
      String(row.kills),
      row.connected && row.kills === 0 ? 'YES' : 'NO',
      row.waterExempt
        ? `${fixed(row.capacitorDrain, 1)} (${fixed(row.chargeEquivalentTiles, 1)} tiles)`
        : '-',
    ]),
  );

  console.log('\nWeapon equality bands (target within 15%, max/min <= 1.15):');
  console.log(
    `water included: ${report.weaponBand.waterIncluded.join(', ')} | excluded: ` +
      report.weaponBand.waterExcluded.map((item) => `${item.id} (${item.reason})`).join(', '),
  );
  console.log(
    `DPS included: ${report.weaponBand.dpsIncluded.join(', ')} | excluded: ` +
      report.weaponBand.dpsExcluded.map((item) => `${item.id} (${item.reason})`).join(', '),
  );
  printBand('water L/20s', report.weaponBand.water);
  printBand('DPS', report.weaponBand.dps);

  console.log('\nMutators (stationary amp + moving-target slowdown, 20 s):');
  table(
    [
      'id',
      'label',
      'category',
      'weapon',
      'range',
      'slow%',
      'slowFree%',
      'ccUp%',
      'amp%',
      'damage',
      'baseDmg',
      'L/20s',
      'ok',
    ],
    report.mutators.map((row) => [
      row.id,
      row.label,
      row.category,
      row.weapon,
      fixed(row.range, 1),
      signedPct(row.slowdownPct),
      signedPct(row.slowdownVsFreePct),
      plainPct(row.ccUptimePct),
      signedPct(row.ampPct),
      fixed(row.damage, 2),
      fixed(row.baselineDamage, 2),
      row.waterExempt ? 'exempt' : fixed(row.liters, 2),
      row.connected && row.kills === 0 ? 'YES' : 'NO',
    ]),
  );

  console.log(
    `Unplayable registry entries (no compatible nozzle): ` +
      report.unplayableMutators.map((item) => `${item.id} ${item.label} (${item.reason})`).join('; '),
  );

  console.log('\nMutator equality bands (target within 30%, max/min <= 1.30):');
  printGroup('cc-debuff', report.mutatorBands.ccDebuff);
  printGroup('damage-amp', report.mutatorBands.damageAmp);

  console.log(
    `\nSupplementary wet-target Conductor: dps=${fixed(report.supplementary.conductorWet.dps, 2)} ` +
      `damage=${fixed(report.supplementary.conductorWet.damage, 1)} ` +
      `hits=${report.supplementary.conductorWet.hits} ` +
      `capacitor=${fixed(report.supplementary.conductorWet.capacitorDrain, 1)} ` +
      `(${fixed(report.supplementary.conductorWet.chargeEquivalentTiles, 1)} tiles)`,
  );
  console.log(`\nSanity: ${report.sanity.ok ? 'PASS' : 'FAIL'}`);
  for (const issue of report.sanity.issues) console.log(`  - ${issue}`);
}

const args = process.argv.slice(2);
let out = '/tmp/balance-baseline.json';
let write = true;
for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--json') {
    const next = args[++i];
    if (!next) throw new Error('--json requires a path');
    out = next;
  } else if (arg === '--no-write') {
    write = false;
    out = '';
  } else if (arg === '--help') {
    console.log('Usage: bun scripts/balance-weapons.ts [--json <path>] [--no-write]');
    process.exit(0);
  } else {
    throw new Error(`Unknown argument: ${arg}`);
  }
}

const report = measureBalance();
if (write) writeFileSync(out, `${JSON.stringify(report, null, 2)}\n`);
printReport(report, write ? out : null);
if (!report.sanity.ok) process.exitCode = 1;
