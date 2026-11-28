import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { describeError } from "../src/ai/analyzer";
import { prepareImage } from "../src/ai/image";
import { createAnalyzer, resolveAiConfig } from "../src/ai/registry";
import { loadEnv } from "../src/config/env";

const file = process.argv[2];
if (!file) {
  console.error("Usage: npm run ai:try -w @pothole/server -- <photo.jpg>   (absolute path, or relative to server/)");
  process.exit(1);
}

const analyzer = createAnalyzer(resolveAiConfig(loadEnv()));
const image = await prepareImage(await readFile(resolve(file)));
console.log(`provider=${analyzer.provider} model=${analyzer.model} image=${image.length} bytes (<=512 px JPEG)`);

const started = Date.now();
try {
  const out = await analyzer.analyze({
    image,
    mimeType: "image/jpeg",
    context: { trigger: "MANUAL", peakG: null, speedKmh: null, lengthCm: null, widthCm: null, depthCm: null, measurementMethod: null },
  });
  console.log(JSON.stringify({ result: out.result, usage: out.usage, latencyMs: Date.now() - started }, null, 2));
} catch (err) {
  console.error(`Analysis failed: ${describeError(err)}`);
  process.exit(1);
}
