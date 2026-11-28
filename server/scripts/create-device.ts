import { parseArgs } from "node:util";
import { PrismaClient } from "@prisma/client";
import { generateDeviceKey, hashDeviceKey } from "../src/lib/device-key";

const { values } = parseArgs({ options: { name: { type: "string" } } });
if (!values.name) {
  console.error('Usage: npm run device:create -w @pothole/server -- --name "Car 1"');
  process.exit(1);
}

const prisma = new PrismaClient();
const key = generateDeviceKey();
const device = await prisma.device.create({ data: { name: values.name, apiKeyHash: hashDeviceKey(key) } });
console.log(`Device created: ${device.id} (${device.name})`);
console.log(`API key (shown once, store it on the device): ${key}`);
await prisma.$disconnect();
