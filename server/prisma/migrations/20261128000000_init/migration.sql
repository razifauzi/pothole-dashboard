-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "postgis";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'CREW');

-- CreateEnum
CREATE TYPE "PotholeStatus" AS ENUM ('NEW', 'VERIFIED', 'ASSIGNED', 'IN_REPAIR', 'FIXED', 'REJECTED');

-- CreateEnum
CREATE TYPE "RejectionReason" AS ENUM ('SPEED_BUMP', 'MANHOLE', 'DUPLICATE', 'NOT_POTHOLE', 'OTHER');

-- CreateEnum
CREATE TYPE "SeverityLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AiVerdict" AS ENUM ('PENDING', 'CONFIRMED', 'SUSPECTED_FALSE', 'NEEDS_REVIEW', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "TriggerType" AS ENUM ('ACCEL_SPIKE', 'MANUAL', 'VISION');

-- CreateEnum
CREATE TYPE "MeasurementMethod" AS ENUM ('ULTRASONIC', 'TOF', 'VISION', 'ACCEL_ESTIMATE', 'MANUAL');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'DEVICE', 'SYSTEM', 'AI');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATED', 'REPORT_ADDED', 'STATUS_CHANGED', 'ASSIGNED', 'UNASSIGNED', 'NOTE_ADDED', 'AI_ANALYZED', 'REOPENED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "zoneId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Zone" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "boundary" geometry(Polygon,4326) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Zone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IgnoreZone" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "area" geometry(Polygon,4326) NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IgnoreZone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Device" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "apiKeyHash" TEXT NOT NULL,
    "firmwareVersion" TEXT,
    "lastSeenAt" TIMESTAMP(3),
    "batteryPct" DOUBLE PRECISION,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Device_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Pothole" (
    "id" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "zoneId" TEXT,
    "address" TEXT,
    "status" "PotholeStatus" NOT NULL DEFAULT 'NEW',
    "rejectionReason" "RejectionReason",
    "severityLevel" "SeverityLevel" NOT NULL DEFAULT 'LOW',
    "headingDeg" DOUBLE PRECISION,
    "lengthCm" DOUBLE PRECISION,
    "widthCm" DOUBLE PRECISION,
    "depthCm" DOUBLE PRECISION,
    "areaCm2" DOUBLE PRECISION,
    "measurementConfidence" DOUBLE PRECISION,
    "reportCount" INTEGER NOT NULL DEFAULT 0,
    "priorityScore" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "aiVerdict" "AiVerdict" NOT NULL DEFAULT 'PENDING',
    "assignedToId" TEXT,
    "previousPotholeId" TEXT,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "firstReportedAt" TIMESTAMP(3) NOT NULL,
    "lastReportedAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "assignedAt" TIMESTAMP(3),
    "fixedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pothole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL,
    "clientReportId" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "potholeId" TEXT,
    "capturedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "gpsAccuracyM" DOUBLE PRECISION,
    "headingDeg" DOUBLE PRECISION,
    "speedKmh" DOUBLE PRECISION,
    "lowConfidenceLocation" BOOLEAN NOT NULL DEFAULT false,
    "trigger" "TriggerType" NOT NULL,
    "peakG" DOUBLE PRECISION,
    "severityScore" DOUBLE PRECISION NOT NULL,
    "severityLevel" "SeverityLevel" NOT NULL,
    "lengthCm" DOUBLE PRECISION,
    "widthCm" DOUBLE PRECISION,
    "depthCm" DOUBLE PRECISION,
    "areaCm2" DOUBLE PRECISION,
    "measurementMethod" "MeasurementMethod",
    "measurementConfidence" DOUBLE PRECISION,
    "photoPath" TEXT NOT NULL,
    "thumbPath" TEXT NOT NULL,
    "suppressed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "potholeId" TEXT NOT NULL,
    "actorType" "ActorType" NOT NULL,
    "actorId" TEXT,
    "action" "AuditAction" NOT NULL,
    "oldValue" JSONB,
    "newValue" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Device_apiKeyHash_key" ON "Device"("apiKeyHash");

-- CreateIndex
CREATE INDEX "Pothole_status_idx" ON "Pothole"("status");

-- CreateIndex
CREATE INDEX "Pothole_priorityScore_idx" ON "Pothole"("priorityScore");

-- CreateIndex
CREATE INDEX "Report_potholeId_idx" ON "Report"("potholeId");

-- CreateIndex
CREATE UNIQUE INDEX "Report_deviceId_clientReportId_key" ON "Report"("deviceId", "clientReportId");

-- CreateIndex
CREATE INDEX "AuditEvent_potholeId_createdAt_idx" ON "AuditEvent"("potholeId", "createdAt");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IgnoreZone" ADD CONSTRAINT "IgnoreZone_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pothole" ADD CONSTRAINT "Pothole_zoneId_fkey" FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pothole" ADD CONSTRAINT "Pothole_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Pothole" ADD CONSTRAINT "Pothole_previousPotholeId_fkey" FOREIGN KEY ("previousPotholeId") REFERENCES "Pothole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "Device"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_potholeId_fkey" FOREIGN KEY ("potholeId") REFERENCES "Pothole"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_potholeId_fkey" FOREIGN KEY ("potholeId") REFERENCES "Pothole"("id") ON DELETE CASCADE ON UPDATE CASCADE;

