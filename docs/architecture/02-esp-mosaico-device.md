# 02 · ESP Mosaico Device and Firmware Architecture

[← 01 System overview](01-system-overview.md) · [Index](README.md) · Next: [03 Backend →](03-backend.md)

> **Status: [REFERENCE].** Firmware is out of scope in the spec (§1), and we **do not know** the ESP Mosaico board's
> bill of materials. The hardware blocks, task layout and detection pipeline below are a **reference architecture**.
> The hardware/firmware team must confirm or replace them. The **only binding part** is the device ↔ server contract,
> which is implemented and tested on `main`:
> [`docs/firmware-integration-guide.md`](../firmware-integration-guide.md) and spec §5. That guide holds the full request
> format, field table and a reference Arduino-ESP32 sketch, so they are not repeated here.

## 1. Reference hardware

| Block | Reference part (example) | Interface | Purpose | Contract field(s) it feeds |
|---|---|---|---|---|
| MCU | ESP32 with ≥ 4 MB PSRAM (e.g. ESP32-CAM AI-Thinker, ESP32-S3-CAM / XIAO ESP32S3 Sense) | — | WiFi, TLS, camera DMA, FreeRTOS | — |
| Camera | OV2640 / OV3660 / OV5640 | DVP (parallel) | JPEG at VGA 640×480 or SVGA 800×600, 30–150 KB | `photo` part |
| GNSS | u-blox M8/M10, ATGM336H or similar, 5–10 Hz | UART, NMEA (`RMC`, `GGA`, `GSA`) | Fix, speed over ground, course, HDOP | `gps.lat/lng/accuracyM/headingDeg/speedKmh`, NTP fallback time |
| IMU / accelerometer | ADXL345, LIS3DH, MPU-6050 / ICM-42688 (±8–16 g range) | I2C (or SPI for > 1 kHz) | Impact detection | `accel.peakG`, `accel.axis`, `trigger=ACCEL_SPIKE` |
| Depth sensor (optional) | Ultrasonic (JSN-SR04T, waterproof) or ToF (VL53L1X) facing the road | GPIO trigger/echo or I2C | Depth estimate | `measurement.depthCm`, `method=ULTRASONIC/TOF`, `confidence` |
| Storage | microSD (SPI or SDMMC 1-bit) | SPI / SDMMC | Offline report queue | — |
| Power | Vehicle 12 V (ACC/ignition) → automotive buck to 5 V (≥ 2 A peak for WiFi + camera), TVS/reverse-polarity protection; optional small Li-ion/supercap for graceful shutdown | — | Supply, brown-out ride-through | `batteryPct` (only if a battery exists) |
| Inputs | Manual report button; optional ignition-sense GPIO | GPIO | `trigger=MANUAL`, power-down hint | `trigger` |

```mermaid
flowchart LR
    V12["Vehicle 12 V<br/>(ACC / ignition)"] --> PROT["TVS + reverse<br/>polarity"] --> BUCK["Buck 12V→5V<br/>≥2 A"] --> LDO["3.3 V rail"]
    BUCK -. optional .-> BAT["Li-ion / supercap<br/>hold-up"]
    subgraph ESP["ESP32 + PSRAM"]
        CPU["Dual-core Xtensa / S3<br/>FreeRTOS"]
        WIFI["WiFi STA<br/>+ mbedTLS"]
    end
    LDO --> ESP
    CAM["Camera OV2640/5640"] -- DVP --> ESP
    GNSS["GNSS module"] -- "UART NMEA" --> ESP
    IMU["Accelerometer / IMU"] -- "I2C / SPI + INT" --> ESP
    DEPTH["Ultrasonic / ToF<br/>(optional)"] -- "GPIO / I2C" --> ESP
    SD["microSD queue"] -- "SPI / SDMMC" --> ESP
    BTN["Manual button"] --> ESP
    WIFI -- "HTTPS" --> NET["Vehicle hotspot / depot WiFi"]
```

**Mounting notes (recommendations):** mount the IMU rigidly to the chassis, not on a dashboard mat, and record its
axis orientation in config. Point the camera so the defect is in frame. At impact the pothole is **under** the
wheel, so a forward camera must use a pre-impact frame from the ring buffer (§3), or the camera should face down or
backwards. Note: the ESP32-CAM AI-Thinker shares pins between the camera, SD card and flash LED, which leaves few
free GPIOs for I2C and UART. An ESP32-S3 board is easier.

## 2. Firmware architecture (FreeRTOS tasks)

| Task | Core / prio (suggested) | Rate | Responsibility | Talks to |
|---|---|---|---|---|
| `imu_sampler` | core 1, high | 200–400 Hz (IMU FIFO + INT) | Read IMU FIFO and push samples to the detector | `detector` (stream buffer) |
| `detector` | core 1, high | per sample | Remove gravity, filter, threshold, debounce. On an event, snapshot GPS and request capture | `capture`, `gnss` state |
| `gnss_reader` | core 0, medium | 5–10 Hz | Parse NMEA and keep the latest fix plus a ring of the last ~2 s of fixes (time, lat, lng, speed, course, HDOP) | shared state (mutex) |
| `camera` | core 0, medium | continuous low-rate or on demand | Keep a small PSRAM ring of recent JPEG frames, and return the frame nearest the requested time | `capture` |
| `capture` | core 0, medium | per event | Build the report: new UUID v4 `clientReportId`, `capturedAt`, JSON and JPEG, then hand it to the queue | `queue` |
| `queue_store` | core 0, medium | per event | Write the report to microSD **atomically**, before any network attempt | `uplink` (notify) |
| `uplink` | core 0, low | on notify / backoff timer | Flush the queue oldest first and apply the response rules (§5) | WiFi, server |
| `heartbeat` | core 0, low | every 5 min and at boot | `POST /api/v1/device/heartbeat` with `firmwareVersion`, `batteryPct`, `queuedReports` | server |
| `net_manager` | core 0, low | events | WiFi connect/reconnect, then NTP sync after connecting, and publish the online/offline state | all network tasks |

```mermaid
flowchart LR
    IMU(["IMU INT/FIFO"]) --> S["imu_sampler"]
    S -- "stream buffer" --> DET["detector"]
    G(["GNSS UART"]) --> GR["gnss_reader"] --> GS[("fix ring<br/>(mutex)")]
    DET -- "event(t_impact, peakG, axis)" --> CAP["capture"]
    GS --> CAP
    CAMT["camera<br/>(frame ring in PSRAM)"] --> CAP
    CAP -- "report (JSON+JPEG)" --> QS["queue_store"]
    QS --> SDQ[("microSD queue")]
    QS -- notify --> UP["uplink"]
    SDQ --> UP
    NM["net_manager<br/>WiFi + NTP"] -- "online/offline" --> UP
    NM --> HB["heartbeat"]
    UP -- "HTTPS POST /reports" --> SRV(["Portal server"])
    HB -- "HTTPS POST /heartbeat" --> SRV
```

## 3. Detection pipeline (reference)

```mermaid
flowchart LR
    A["Raw accel<br/>200-400 Hz, ±16 g"] --> B["Remove gravity<br/>(high-pass ~0.5 Hz, or<br/>subtract low-pass estimate)"]
    B --> C["Band-limit<br/>(low-pass ~30-50 Hz)"]
    C --> D{"|a_vertical| ≥ threshold_g<br/>and speed ≥ min_speed?"}
    D -- no --> A
    D -- yes --> E["Peak search window<br/>(e.g. 150 ms) → peakG, axis"]
    E --> F{"In refractory window?<br/>(e.g. 1.5 s or 10 m travelled)"}
    F -- yes --> A
    F -- no --> G["Interpolate GPS fix at t_impact<br/>(lat, lng, speed, heading, HDOP)"]
    G --> H["Pick camera frame for<br/>t_impact - lookahead/speed"]
    H --> I["Optional depth reading"]
    I --> J["Build report → queue"]
```

| Step | Guidance | Why it matters on the server |
|---|---|---|
| Gravity removal | Use the dynamic (gravity-removed) vertical component. **Agree the `peakG` definition with the backend team** (see the open question below). | Server thresholds: `< 1.5 LOW`, `< 2.5 MEDIUM`, `< 3.5 HIGH`, `≥ 3.5 CRITICAL`, after speed normalisation |
| Threshold + debounce | Configurable `threshold_g`. Add a refractory window so a single pothole (front and rear wheel) yields **one** report. | Duplicates are merged server-side, but each one costs bandwidth, a rate-limit slot (60/min) and possibly an AI call |
| Speed gate | Ignore events below about 5 km/h (door slams, kerbs while parking) | — |
| GPS at impact | Interpolate between the fixes around `t_impact`. Do not use the fix from upload time. | Grouping radius is **10 m**. At 50 km/h a 1 s lag is about 14 m and would split one pothole into two |
| Speed + heading | Always send `gps.speedKmh` and `gps.headingDeg` when there is a fix | The server computes `speedFactor = clamp(30 / max(speed,1), 0.5, 2.0)`, so a 2.7 g hit at 60 km/h scores 1.35 (LOW) and at 15 km/h scores 5.4 (CRITICAL). Heading (≤ 45° difference) separates opposite lanes |
| Accuracy | Send `gps.accuracyM` (from HDOP × UERE, or the receiver's hAcc) | `> 25 m` is never merged and is flagged as a low-confidence location |
| Measurements | Send `measurement.*` only when measured, with an honest `confidence` 0–1 | The pothole keeps the measurement from its highest-confidence report. Area = length × width feeds priority |

**Open question (to settle with the firmware team):** the contract does not define whether `peakG` is the absolute
acceleration magnitude (≈ 1 g at rest) or the dynamic component with gravity removed. Severity thresholds assume a
single definition, so it must be agreed and written into the spec.

## 4. Device state machine

```mermaid
stateDiagram-v2
    [*] --> Boot
    Boot --> LoadConfig: NVS (key, URL, thresholds)
    LoadConfig --> Fault: key missing
    LoadConfig --> WiFiConnect
    WiFiConnect --> TimeSync: connected
    WiFiConnect --> OfflineQueueing: timeout (keep detecting)
    TimeSync --> Ready: NTP ok
    TimeSync --> Ready: NTP failed (capturedAt = null until synced)
    Ready --> Ready: detect → queue → upload (201/200)
    Ready --> OfflineQueueing: WiFi lost / 5xx / timeout
    OfflineQueueing --> Ready: WiFi back + flush ok (backoff 5s, 15s, 60s, then every 5 min)
    Ready --> RateLimited: 429
    RateLimited --> Ready: after Retry-After
    Ready --> KeyRejected: 401
    OfflineQueueing --> KeyRejected: 401
    KeyRejected --> LoadConfig: new key provisioned
    Fault --> LoadConfig: provisioned
```

Detection keeps running in **every** state except `Fault`. The network state only gates uploads.

## 5. Offline queue, retries and response handling

These rules come straight from the [firmware guide §4–5](../firmware-integration-guide.md) and match server behaviour
on `main`:

| Server response | Device action | Queue |
|---|---|---|
| `201` `{reportId, potholeId, isNewPothole}` | Done. `potholeId: null` means the report was suppressed by an ignore zone, which still counts as success | **Delete** |
| `200`, same shape, `isNewPothole: false` | Duplicate `clientReportId` that the server already stored | **Delete** |
| `400 VALIDATION_ERROR` with `fields` | Drop (retrying cannot help) and log `fields` | **Delete** |
| `413 PAYLOAD_TOO_LARGE` | Drop, or re-capture at a lower resolution | **Delete** |
| `401 UNAUTHORIZED` | Stop sending and flag the device for attention (key wrong, rotated or disabled) | Keep, pause uplink |
| `429 RATE_LIMITED` + `Retry-After` | Wait `Retry-After` seconds, then retry. Fall back to 60 s if the header is missing | Keep |
| `5xx`, timeout, no WiFi | Retry with backoff of 5 s, 15 s, 60 s, then every 5 min | Keep |

Queue invariants:
1. **Persist before sending.** Write `<seq>.json` and `<seq>.jpg` to a temporary name, fsync, then rename (atomic
   commit). A power loss must not lose a report or leave half of one.
2. Generate a **new** `clientReportId` once, at detection time. **Reuse it on every retry**, because it is the server's
   idempotency key (unique `(deviceId, clientReportId)`).
3. Record `capturedAt` at detection time (ISO-8601 UTC). Send `null` when the clock is not yet valid. The server then
   uses the receive time, so queued reports lose their real timestamp.
4. Flush **oldest first** (by `seq`). Stop flushing on the first retryable failure to keep the order.
5. Report the queue depth in heartbeats (`queuedReports`). Choose a cap that fits SD capacity. At about 150 KB per report,
   1 GB holds roughly 6,000 reports. The overflow policy (drop newest or oldest) is a decision for the hardware team.
6. Keep the device under the server limit of **60 requests/min per device**. That limit covers reports and heartbeats
   together.

## 6. Security

| Concern | Measure |
|---|---|
| Identity | One secret key per physical device: 32 random bytes, base64url, **43 characters**, shown once by `npm run device:create` (later, the portal's register/rotate actions, **[IN PROGRESS]**). The server stores only its SHA-256 hash. |
| Storage of the key | NVS, ideally with ESP32 flash encryption + secure boot enabled for production. Never in source control, never in serial logs or crash dumps. |
| Transport | HTTPS only. Demo: `WiFiClientSecure::setInsecure()` is tolerated. **Production: verify the server using the ESP-IDF/Arduino root CA bundle (`setCACertBundle`)**. Cloudflare edge certificates can come from different public CAs, so do not pin a single root or leaf. |
| Revocation | An admin deactivates the device or rotates its key, and the old key gets `401` immediately (checked on every request). |
| Privacy | Photos may show people or plates. The server strips EXIF/GPS metadata. Automatic blurring is out of scope (spec §1). |

## 7. Configuration and OTA (recommendations)

| Setting | Example | Where |
|---|---|---|
| `base_url` | `https://agora-hack.razifauzi.com` (prod) or `http://<dev-ip>:3000` (dev) | NVS |
| `device_key` | 43-char key | NVS (encrypted) |
| `threshold_g`, `refractory_ms`, `min_speed_kmh` | 1.0 g, 1500 ms, 5 km/h (tune on test drives) | NVS |
| `camera_lookahead_m`, `frame_size` | 3 m, VGA/SVGA | NVS |
| `heartbeat_s` | 300 | NVS |
| `firmwareVersion` | `1.0.3` (≤ 32 chars) | Build constant, sent in every report and heartbeat |

Provisioning can use serial, a captive-portal AP or BLE. **OTA is not offered by the server.** We recommend
`esp_https_ota` with dual app partitions, signed images and automatic rollback, with images hosted on a separate
static location. Any server-side OTA endpoint would need a new plan.

## 8. Testing without (or before) hardware

| Level | How |
|---|---|
| Contract | `curl` the report endpoint twice (guide §10). Expect `201`, then `200` with the same ids |
| Fleet behaviour | `npm run sim -w @pothole/simulator -- --url <base> --keys <k1,k2> --reports 20 --interval 2s [--false-rate 0.15] [--retry-dup] [--offline-burst] [--seed 42]`. The simulator applies GPS noise (σ ≈ 3 m), varied speed and heading, about 15 % false triggers, duplicate resends, back-dated offline bursts, and handles 429 `Retry-After` and 5xx backoff |
| Detection tuning | Log raw IMU + GNSS to SD on test drives, then replay the logs offline through the detector to pick `threshold_g` and the refractory window |
| Field checklist | [Firmware guide §11](../firmware-integration-guide.md) |

Simulator differences from spec §12 (intentional, documented in code): it takes `--keys` instead of `--devices N`,
and it generates **synthetic** JPEGs with sharp instead of using openly licensed photos.
