import { parseArgs } from 'node:util';
import { parseRadius } from './geometry';
import { runSimulation } from './runner';
import type { SimConfig } from './types';

function parseIntervalMs(input: string): number {
  const msMatch = input.match(/^(\d+(?:\.\d+)?)\s*ms$/i);
  if (msMatch) return parseFloat(msMatch[1]);
  const sMatch = input.match(/^(\d+(?:\.\d+)?)\s*s?$/i);
  if (sMatch) return parseFloat(sMatch[1]) * 1000;
  throw new Error(`Cannot parse interval: "${input}". Use "2s" or "500ms".`);
}

function main() {
  const { values } = parseArgs({
    allowPositionals: false,
    options: {
      url:            { type: 'string' },
      keys:           { type: 'string' },
      reports:        { type: 'string', default: '50' },
      center:         { type: 'string', default: '3.139,101.687' },
      radius:         { type: 'string', default: '2km' },
      interval:       { type: 'string', default: '2s' },
      'false-rate':   { type: 'string', default: '0.15' },
      'retry-dup':    { type: 'boolean', default: false },
      'offline-burst':{ type: 'boolean', default: false },
      seed:           { type: 'string' },
    },
  });

  const url = values.url ?? process.env['SIM_URL'] ?? 'http://localhost:3000';

  // Spec §12 deviation: the spec names --devices N (count), but this CLI takes --keys <k1,k2,...>
  // so callers supply real device keys directly. The seed script must pass --keys accordingly.
  const rawKeys = values.keys ?? process.env['SIM_KEYS'];
  if (!rawKeys) {
    console.error('Error: --keys <k1,k2,...> or SIM_KEYS env var is required.');
    process.exit(1);
  }
  const keys = rawKeys.split(',').map(k => k.trim()).filter(Boolean);
  if (keys.length === 0) {
    console.error('Error: at least one device key is required.');
    process.exit(1);
  }

  const totalReports = parseInt(values.reports ?? '50', 10);
  if (!Number.isInteger(totalReports) || totalReports < 1) {
    console.error('Error: --reports must be a positive integer.');
    process.exit(1);
  }

  const [centerLat, centerLng] = (values.center ?? '3.139,101.687')
    .split(',')
    .map(Number);
  if (!Number.isFinite(centerLat) || !Number.isFinite(centerLng)) {
    console.error('Error: --center must be "lat,lng" with finite numbers (e.g. 3.139,101.687).');
    process.exit(1);
  }

  const falseRate = parseFloat(values['false-rate'] ?? '0.15');
  if (!Number.isFinite(falseRate) || falseRate < 0 || falseRate > 1) {
    console.error('Error: --false-rate must be a number in [0, 1].');
    process.exit(1);
  }

  const seed = values.seed != null ? parseInt(values.seed, 10) : undefined;
  if (values.seed != null && (seed == null || !Number.isFinite(seed))) {
    console.error('Error: --seed must be an integer.');
    process.exit(1);
  }

  // Spec §12 deviation: spec requests openly licensed photos in simulator/photos/ with
  // ATTRIBUTION.md, but the no-downloads rule requires synthetic JPEGs instead.
  // Both deviations are intentional; document them here so the seed script is aware.

  const config: SimConfig = {
    url,
    keys,
    totalReports,
    center: { lat: centerLat, lng: centerLng },
    radiusM: parseRadius(values.radius ?? '2km'),
    intervalMs: parseIntervalMs(values.interval ?? '2s'),
    falseRate,
    retryDup: values['retry-dup'] ?? false,
    offlineBurst: values['offline-burst'] ?? false,
    seed,
  };

  console.log(`Starting simulator: ${config.totalReports} reports across ${keys.length} device(s) → ${url}`);
  if (config.seed != null) console.log(`Seed: ${config.seed}`);

  runSimulation(config).catch(err => {
    console.error('Simulator failed:', err);
    process.exit(1);
  });
}

main();
