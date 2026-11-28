import type { SimConfig, VehiclePass, ReportOutcome, SimSummary } from './types';
import { mulberry32, uuidv4FromPrng } from './prng';
import { seedPotholes, buildPasses } from './scenario';
import { buildReportPayload } from './payload';
import { generatePhoto } from './photos';
import { sendReport } from './http-client';

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

function printOutcome(out: ReportOutcome): void {
  const tag = out.httpStatus === 201 ? 'NEW  ' : out.httpStatus === 200 ? 'DUP  ' : 'ERROR';
  console.log(`[${out.deviceKey}] ${tag} ${out.clientReportId} → HTTP ${out.httpStatus}${out.error ? ` (${out.error})` : ''}`);
}

function printSummary(s: SimSummary): void {
  console.log(`\n=== Simulation complete ===`);
  console.log(`  Total requests : ${s.total}`);
  console.log(`  201 Created    : ${s.created}`);
  console.log(`  200 Duplicate  : ${s.duplicate}`);
  console.log(`  Errors         : ${s.errors}`);
}

export async function runSimulation(config: SimConfig): Promise<SimSummary> {
  const rng = config.seed != null ? mulberry32(config.seed) : Math.random;

  // 1. Seed pothole locations
  const potholeCount = Math.max(1, Math.ceil(config.totalReports * (1 - config.falseRate) / 3));
  const potholes = seedPotholes(config.center, config.radiusM, potholeCount, rng);

  // 2. Build base passes
  let passes = buildPasses(potholes, config.keys, config.totalReports, config.falseRate, rng);

  // 3. --offline-burst: generate fresh backdated passes (1–24 h ago) and prepend as burst.
  // Fresh clientReportIds are used so the server treats them as new queued reports, not duplicates.
  const burstIds = new Set<string>();
  if (config.offlineBurst) {
    const burstCount = Math.max(1, Math.ceil(config.totalReports * 0.2));
    const burstPasses: VehiclePass[] = passes.slice(0, burstCount).map(p => {
      const id = uuidv4FromPrng(rng);
      burstIds.add(id);
      return {
        ...p,
        clientReportId: id,
        capturedAt: new Date(p.capturedAt.getTime() - (3600 + Math.floor(rng() * 82800)) * 1000),
      };
    });
    passes = [...burstPasses, ...passes];
  }

  // 4. --retry-dup: insert a copy of ~10% of passes (same clientReportId) right after the original
  if (config.retryDup) {
    const dupIndices = new Set<number>();
    const dupCount = Math.max(1, Math.ceil(passes.length * 0.1));
    while (dupIndices.size < dupCount) {
      dupIndices.add(Math.floor(rng() * passes.length));
    }
    const extended: VehiclePass[] = [];
    for (let i = 0; i < passes.length; i++) {
      extended.push(passes[i]);
      if (dupIndices.has(i)) extended.push({ ...passes[i] }); // same clientReportId
    }
    passes = extended;
  }

  // 5. Pre-generate one photo per type
  const photoMap = {
    pothole: await generatePhoto('pothole'),
    speed_bump: await generatePhoto('speed_bump'),
    manhole: await generatePhoto('manhole'),
  };

  // 6. Send all passes
  const outcomes: ReportOutcome[] = [];
  for (const pass of passes) {
    const data = buildReportPayload(pass);
    const photo = photoMap[pass.photoType];
    const outcome = await sendReport(config.url, pass.deviceKey, data as Record<string, unknown>, photo);
    outcomes.push(outcome);
    printOutcome(outcome);
    // Burst passes are sent quickly (no interval delay); live passes respect intervalMs.
    if (!burstIds.has(pass.clientReportId)) {
      await sleep(config.intervalMs);
    }
  }

  const summary: SimSummary = {
    total: outcomes.length,
    created: outcomes.filter(o => o.httpStatus === 201).length,
    duplicate: outcomes.filter(o => o.httpStatus === 200).length,
    errors: outcomes.filter(o => o.httpStatus !== 200 && o.httpStatus !== 201).length,
  };
  printSummary(summary);
  return summary;
}
