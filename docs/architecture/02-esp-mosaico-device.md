# 02 · ESP Mosaico Device and Firmware Architecture

[← 01 System overview](01-system-overview.md) · [Index](README.md) · Next: [03 Backend →](03-backend.md)

> **Status.** The firmware is out of scope in the spec (§1) and does not exist in this repo. This document is based on the **latest
> real board, Espressif ESP-Mosaico CoreBoard V1.2 (ESP32-S31)**, together with its camera module. Facts taken from the sources
> below are stated plainly. Anything else is labelled **design choice / to verify** and needs the hardware team's sign-off.
> The **only binding interface** is the device ↔ server contract, which is implemented and tested on `main`. It is described in
> [`docs/firmware-integration-guide.md`](../firmware-integration-guide.md) (request format, field table, reference sketch)
> and in spec §5. That material is not repeated here.

**Sources** (checked 2026-11-28):
[S1] ESP-Mosaico user guide (CoreBoard V1.2): https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s31/esp-mosaico/user_guide.html ·
[S2] Camera module guide: https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s31/esp-mosaico/user_guide_camera.html ·
[S3] Interaction module guide: https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s31/esp-mosaico/user_guide_interact.html ·
[S4] Kit announcement: https://esp32.co.uk/espressif-esp-mosaico-esp32-s31-development-kit/ ·
BSP: https://github.com/esp-mosaico/esp-mosaico-bsp

## 1. Hardware

### 1.1 ESP-Mosaico CoreBoard V1.2 (what the board provides) [S1]

| Block | Part / detail | Use in this system |
|---|---|---|
| SoC | **ESP32-S31NRV16**: RISC-V 32-bit dual-core up to 320 MHz, **16 MB in-package PSRAM** | FreeRTOS tasks, TLS, frame buffers |
| Radio | 2.4 GHz **Wi-Fi 6** (802.11b/g/n/ax), Bluetooth 5.4 (LE + BR/EDR), IEEE 802.15.4 | Wi-Fi uplink through the vehicle or phone hotspot. BLE could be used for provisioning (design choice) |
| Flash | 16 MB SPI NOR (GD25Q128E) | Firmware (OTA partitions), NVS config |
| Mass storage | **1 Gbit (128 MB) SPI NAND** (GD5F1GM7UE) | **Offline report queue.** There is **no microSD slot** |
| Display | 2.16" 480×480 QSPI AMOLED (CO5300) + CST9220 touch | Driver/status UI |
| IMU | **BMI270** 6-axis accel + gyro, internal I2C0 address 0x69, interrupt `SENSOR_INT` = GPIO2 | **Pothole detection** |
| Magnetometers | 2 × BMM150 (I2C0 0x11, 0x12) | Optional heading fallback |
| Fuel gauge | BQ27220 (I2C0 0x55) | `batteryPct` |
| Internal I2C0 | SDA GPIO56, SCL GPIO3 (onboard sensors, ES8311 codec at 0x19) | — |
| Feedback / input | Vibration motor GPIO8. AI/function button GPIO7 | Haptic confirmation. `trigger=MANUAL` button |
| Audio | ES8311 codec + NS4150B amplifier + microphone | Not used (optional voice prompts) |
| USB | USB-C, USB 2.0 HS OTG (HUSB320) | 5 V power in, console |
| Power | 5 V via USB-C, header `5V_IN`/`VIN` or back pad. 3.7 V **65 mAh** Li-ion with TP4057 charger. Expansion `VCC_3V3`/`5V_OUT` enabled while GPIO60 is **low** (active-low). V1.2 has a dedicated DC-DC for the external 3.3 V rail | See §1.4 |
| Expansion | Two 2×10P 2.54 mm headers: **H2 left**, **H1 right** (H1 rotated 180°). Modules are identified by an EEPROM on **external I2C1** (SDA GPIO0, SCL GPIO1): left 0x50 (selected by GPIO14 low), right 0x51 (selected by GPIO39 high) | Camera + GNSS + depth sensor |
| Not on board | **No camera, no GNSS/GPS, no microSD** | Added as modules or external parts |

**V1.0 → V1.2 changes (brief) [S1]:** I2C was split into an **internal I2C0** (onboard sensors) and an **external I2C1**
(module EEPROMs and expansion devices). External modules get a dedicated 3.3 V DC-DC rail. The LCD pin assignment and
LEDs also changed (the programmable LED was removed).

### 1.2 Camera module [S2]

| Item | Detail |
|---|---|
| Slot | **Left slot H2 only** (EEPROM 0x50). Never fit it in the right slot |
| Interface | 8-bit DVP, SCCB on external I2C1 (GPIO0/GPIO1, shared with the EEPROM) |
| Sensor (module V1.4) | **SC101IOT**, 1 MP, **1280×720 @ 30 fps, UYVY output** |
| Lenses | Manual focus: 4.3 mm F2.4 (52° FOV) or 3.1 mm F1.8 (79° FOV) |
| Older module V1.2 | OV3640, 3.2 MP, default 1024×768 UYVY |
| Flash LEDs | GPIO34 (low = on) |
| Caveat | GPIO33/GPIO34 are muxed with the USB Serial/JTAG PHY. While the camera is claimed, USB-JTAG on the left header is unavailable. The USB-C console still works |
| Mounting | **Flip design**: folding the lens section switches between front-facing and rear-facing |
| Software | BSP component `mosaico_module_camera`. Examples `camera_lcd_preview` and `camera_photo_app` in `esp-mosaico-bsp` |

The **interaction module** [S3] (PIR, light sensor, IR, WS2812 LEDs) is in the Vision Combo Kit (US$59: core +
camera + interaction modules, announced 2026-10-20 [S4]). This system **does not need it**.

### 1.3 Added parts (design choice / to verify)

| Part | Suggested class | Connection | Contract fields fed |
|---|---|---|---|
| **GNSS receiver** (required) | u-blox M8/M9/M10 class, 5–10 Hz, NMEA or UBX, external active antenna on the roof or windscreen | **Right slot H1, UART0**: pin 13 `RX0` = GPIO59 (to GNSS TX), pin 15 `TX0` = GPIO58 (to GNSS RX). Power from H1 pin 19 `VCC_3V3`, ground pin 20 | `gps.lat/lng/accuracyM/headingDeg/speedKmh`. Time fallback when NTP is unavailable |
| **Depth sensor** (optional) | VL53L1X ToF (I2C), or a waterproof ultrasonic sensor | External I2C1 (H1 pin 16 SDA GPIO0, pin 14 SCL GPIO1). Check that its address does not clash with 0x50/0x51 or the camera SCCB | `measurement.depthCm`, `method=TOF/ULTRASONIC`, `confidence` |
| Vehicle power adapter | Automotive 12/24 V → 5 V USB-C, ≥ 2 A, with surge/reverse protection | USB-C | — |

**Avoid** right-header pins 1, 3, 5, 7 and 9: they are shared with the audio I2S bus [S1].

### 1.4 Pin map for the full build

| Function | Signal | Location | GPIO | Source |
|---|---|---|---|---|
| IMU (BMI270) | I2C0 SDA / SCL, INT | onboard | 56 / 3, INT 2 | S1 |
| Magnetometers, fuel gauge | I2C0 | onboard | 56 / 3 | S1 |
| Camera | 8-bit DVP + SCCB | **H2 (left)** | SCCB on 0 / 1. DVP pins fixed by the module | S2 |
| Camera flash | FLASH | H2 pin 15 | 34 | S2 |
| GNSS | UART0 RX0 / TX0 | **H1 (right)** pins 13 / 15 | 59 / 58 | S1 (pins), design choice (use) |
| Depth sensor (opt.) | I2C1 SDA / SCL | H1 pins 16 / 14 | 0 / 1 | S1 (pins), design choice (use) |
| Expansion power | `VCC_3V3` / `5V_OUT` / GND | H1 pins 19 / 18 / 20 | enable: 60 low | S1 |
| Module EEPROM select | left / right | — | 14 (low) / 39 (high) | S1 |
| Haptics | vibration motor | onboard | 8 | S1 |
| Manual report | AI/function button | onboard | 7 | S1 |
| Power in | 5 V USB-C | onboard | — | S1 |

### 1.5 Block diagram

```mermaid
flowchart LR
    V12["Vehicle 12/24 V"] --> ADP["Automotive 5V USB-C<br/>adapter (≥2 A)"] --> USB["USB-C 5 V in"]
    subgraph CORE["ESP-Mosaico CoreBoard V1.2"]
        SOC["ESP32-S31<br/>2x RISC-V 320 MHz<br/>16 MB PSRAM, Wi-Fi 6"]
        NOR["16 MB NOR<br/>firmware + NVS"]
        NAND["128 MB SPI NAND<br/>report queue"]
        IMU["BMI270 IMU<br/>I2C0 0x69, INT GPIO2"]
        MAG["2x BMM150<br/>I2C0"]
        FG["BQ27220 + 65 mAh cell"]
        LCD["2.16in AMOLED + touch"]
        HAP["Vibration GPIO8<br/>Button GPIO7"]
    end
    USB --> CORE
    subgraph H2["Left slot H2"]
        CAM["Camera module V1.4<br/>SC101IOT 720p UYVY<br/>DVP + SCCB on I2C1"]
    end
    subgraph H1["Right slot H1"]
        GNSS["External GNSS<br/>UART0 GPIO59/58<br/>(design choice)"]
        TOF["ToF / ultrasonic<br/>I2C1 (optional)"]
    end
    CAM --> SOC
    GNSS --> SOC
    TOF --> SOC
    IMU --> SOC
    MAG --> SOC
    SOC --> NOR
    SOC --> NAND
    SOC --> LCD
    SOC -- "HTTPS over Wi-Fi" --> HOT["Vehicle / phone hotspot"]
```

**Power note.** The 65 mAh cell is far too small to run the board in a vehicle (Wi-Fi + camera + display). Power
comes from the vehicle through a 5 V USB-C adapter. At most the cell can bridge a brief brown-out, which is enough for
the queue to finish a NAND write (to verify by measurement). `batteryPct` (from BQ27220) is optional in the contract,
so send it only if it means something.

## 2. Software stack

| Layer | Choice |
|---|---|
| SDK | ESP-IDF, target `esp32s31` [S1, S4]. The sources do not state a version, so pin one when development starts (**to verify**) |
| BSP | `esp-mosaico-bsp`: display, touch, audio, sensors, battery, NAND, module detection, `mosaico_module_camera` |
| App framework | Espressif recommends ESP-Claw [S1/S4]. Plain ESP-IDF + FreeRTOS tasks (below) also works (**design choice**) |
| Networking | `esp_wifi` STA, `esp_http_client` + `esp_crt_bundle` (TLS), SNTP |
| JPEG | The camera outputs **UYVY**, but the server accepts only JPEG/PNG, so frames must be encoded on the device. Use a hardware JPEG encoder if the ESP32-S31 has one (**to verify**, the sources do not say). Otherwise use the `esp_new_jpeg` software encoder. Target 1280×720 JPEG of 60–150 KB, well under the 2 MB limit |
| Queue storage | Filesystem on the onboard SPI NAND (FATFS or LittleFS through the BSP's NAND support, **to verify**) |

## 3. Firmware tasks (FreeRTOS, design choice)

| Task | Rate | Responsibility |
|---|---|---|
| `imu_sampler` | BMI270 FIFO, high ODR (e.g. 400–1600 Hz, **verify in BMI270 datasheet**), driven by INT GPIO2 | Drain the FIFO (accel ±8/16 g + gyro) and stream samples to the detector |
| `detector` | per sample | Remove gravity, filter, threshold, debounce, gyro-based rejection. On an event: snapshot the GNSS state and request a frame |
| `gnss_reader` | 5–10 Hz | Parse NMEA/UBX and keep a ring of the last ~2 s of fixes (time, lat, lng, speed, course, hAcc/HDOP) |
| `camera` | low rate (e.g. 5–10 fps, **to verify** against CPU/PSRAM budget) | Keep a small PSRAM ring of recent frames (one 720p UYVY frame ≈ 1.8 MB) and supply the frame closest to the requested time |
| `capture` | per event | JPEG-encode the frame, create a UUID v4 `clientReportId`, set `capturedAt`, build the JSON |
| `queue_store` | per event | Write the report to NAND atomically **before** any network attempt |
| `uplink` | on notify or backoff timer | Flush the queue oldest first and apply the response rules (§6) |
| `heartbeat` | every 5 min and at boot | `POST /api/v1/device/heartbeat` `{firmwareVersion, batteryPct, queuedReports}` |
| `net_manager` | events | Wi-Fi connect/reconnect, SNTP after connecting, publish online/offline state |
| `ui` | ~2–5 Hz | AMOLED status (Wi-Fi, time sync, queue size, last detection and its result, key error). Vibration pulse on detection and on manual report |

```mermaid
flowchart LR
    INT(["BMI270 FIFO + INT"]) --> S["imu_sampler"] -- "stream buffer" --> DET["detector"]
    G(["GNSS UART0"]) --> GR["gnss_reader"] --> GS[("fix ring")]
    BTN(["Button GPIO7"]) --> CAP
    DET -- "event: t, peakG, axis" --> CAP["capture<br/>(JPEG encode)"]
    GS --> CAP
    CAMT["camera<br/>frame ring (PSRAM)"] --> CAP
    CAP --> QS["queue_store"] --> NQ[("NAND queue")]
    QS -- notify --> UP["uplink"]
    NQ --> UP
    NM["net_manager<br/>Wi-Fi + SNTP"] --> UP
    NM --> HB["heartbeat"]
    UP -- "POST /reports" --> SRV(["Portal server"])
    HB -- "POST /heartbeat" --> SRV
    UP --> UI["ui: AMOLED + haptics"]
    DET --> UI
```

## 4. Detection pipeline (design choice)

```mermaid
flowchart LR
    A["BMI270 accel + gyro"] --> B["Remove gravity<br/>(high-pass or subtract<br/>low-pass estimate)"]
    B --> C["Low-pass ~30-50 Hz"]
    C --> D{"vertical accel ≥ threshold_g<br/>and speed ≥ min_speed?"}
    D -- no --> A
    D -- yes --> R{"gyro shows turn / hard<br/>braking pattern?"}
    R -- yes --> A
    R -- no --> E["Peak window ~150 ms<br/>→ peakG, axis"]
    E --> F{"inside refractory<br/>window?"}
    F -- yes --> A
    F -- no --> G["GNSS fix interpolated<br/>at t_impact"]
    G --> H["Frame from t_impact − lookahead/speed<br/>(front-facing) or just after (rear-facing)"]
    H --> I["Optional depth reading"] --> J["Report → queue"]
```

| Step | Guidance | Server-side reason |
|---|---|---|
| Sensor setup | BMI270 at high ODR and a ±8 g or ±16 g range so hits do not clip (**verify** ODR/range options in the datasheet) | — |
| False-trigger rejection | Use the gyro: sustained yaw rate (turns) or pitch from braking is not an impact. A pothole is a short vertical spike | Fewer false tickets and fewer AI calls |
| Debounce | Refractory window (e.g. 1.5 s or 10 m travelled) so the front and rear wheel yield **one** report | Duplicates merge server-side, but each costs a slot of the 60/min rate limit |
| Speed gate | Ignore events below about 5 km/h | — |
| GPS at impact | Interpolate fixes around `t_impact`. Do not use the fix from upload time | Grouping radius is **10 m**. At 50 km/h a 1 s lag is about 14 m |
| Speed + heading | Always send `gps.speedKmh` and `gps.headingDeg` when there is a fix | Server: `speedFactor = clamp(30 / max(speed,1), 0.5, 2.0)`, so 2.7 g at 60 km/h scores 1.35 (LOW) and at 15 km/h scores 5.4 (CRITICAL). A heading difference over 45° separates opposite lanes |
| Heading at low speed | GNSS course is noisy below a few km/h. A tilt-compensated BMM150 heading could fill in, but vehicle steel and electrics distort it (**optional, to verify** with calibration) | Missing heading only skips the lane check |
| Accuracy | Send `gps.accuracyM` (receiver hAcc, or HDOP-derived) | Above 25 m the report is never merged |
| Camera aim | Use the flip design to face the road. The pothole is under the wheel at impact, so a forward camera needs a pre-impact frame. The 52° lens frames the lane ahead more tightly than the 79° lens | The AI check relies on the defect being visible in the photo |

**Open question:** the contract does not say whether `peakG` is absolute magnitude (≈ 1 g at rest) or the dynamic
component with gravity removed. Severity thresholds (`<1.5 LOW`, `<2.5 MEDIUM`, `<3.5 HIGH`, `≥3.5 CRITICAL` after
speed normalisation) assume one of the two. Agree on it and write it into the spec.

## 5. Device state machine

```mermaid
stateDiagram-v2
    [*] --> Boot
    Boot --> LoadConfig: NVS (key, URL, thresholds)
    LoadConfig --> Fault: key missing or camera/GNSS module not detected
    LoadConfig --> WiFiConnect
    WiFiConnect --> TimeSync: connected
    WiFiConnect --> OfflineQueueing: timeout (keep detecting)
    TimeSync --> Ready: SNTP ok
    TimeSync --> Ready: SNTP failed (capturedAt null until synced)
    Ready --> Ready: detect, queue, upload 201 or 200
    Ready --> OfflineQueueing: Wi-Fi lost, 5xx or timeout
    OfflineQueueing --> Ready: Wi-Fi back and flush ok
    Ready --> RateLimited: 429
    RateLimited --> Ready: after Retry-After
    Ready --> KeyRejected: 401
    OfflineQueueing --> KeyRejected: 401
    KeyRejected --> LoadConfig: new key provisioned
    Fault --> LoadConfig: fixed or provisioned
```

Detection runs in every state except `Fault`, and the network state only gates uploads. The AMOLED shows the current
state. A GNSS fix (rather than NTP) can also set the clock (**design choice**).

## 6. Offline queue, retries and response handling

The rules come from the [firmware guide §4–5](../firmware-integration-guide.md) and match server behaviour on `main`:

| Server response | Device action | Queue |
|---|---|---|
| `201` `{reportId, potholeId, isNewPothole}` | Done. `potholeId: null` means it was suppressed by an ignore zone, which still counts as success | **Delete** |
| `200`, same shape, `isNewPothole: false` | Duplicate `clientReportId` that the server already stored | **Delete** |
| `400 VALIDATION_ERROR` with `fields` | Drop and log `fields` | **Delete** |
| `413 PAYLOAD_TOO_LARGE` | Drop, or re-encode smaller | **Delete** |
| `401 UNAUTHORIZED` | Stop sending, show a key error on screen, flag the device | Keep, pause uplink |
| `429 RATE_LIMITED` + `Retry-After` | Wait `Retry-After` seconds (60 s if the header is missing), then retry | Keep |
| `5xx`, timeout, no Wi-Fi | Retry with backoff 5 s, 15 s, 60 s, then every 5 min | Keep |

Invariants:
1. **Persist first:** write `<seq>.json` and `<seq>.jpg` to temporary names on NAND, sync, then rename (atomic commit).
2. Create the `clientReportId` once, at detection. **Reuse it on every retry**, because the server is idempotent on `(deviceId, clientReportId)`.
3. Record `capturedAt` (ISO-8601 UTC) at detection. Send `null` if the clock is invalid. The server then uses the receive time.
4. Flush **oldest first** and stop on the first retryable failure.
5. Capacity: 128 MB NAND minus filesystem overhead holds roughly **700–1,500 reports** at 60–150 KB each. Report the queue depth in `queuedReports`. The overflow policy is a hardware-team decision (**to verify**).
6. Stay under **60 requests/min per device**. Reports and heartbeats share this limit.

## 7. Security

| Concern | Measure |
|---|---|
| Identity | One key per device: 32 random bytes, base64url, **43 characters**, shown once by `npm run device:create` (portal register/rotate is **[IN PROGRESS]**). The server keeps only its SHA-256 hash |
| Key at rest | NVS on NOR flash. Enable flash encryption and secure boot for production (**verify** ESP32-S31 support). Never log the key or show it on the AMOLED |
| Transport | HTTPS. Demo: skipping certificate verification is tolerated. **Production: verify against the ESP-IDF CA bundle (`esp_crt_bundle`)**, because Cloudflare edge certificates can come from different public CAs |
| Revocation | Deactivating or rotating the key makes the old key get `401` immediately |
| Debug ports | USB-C console is available. Disable or lock it in production builds (**design choice**) |
| Privacy | Photos can contain people or plates. The server strips EXIF. Blurring is out of scope |

## 8. Configuration and OTA (recommendations)

| Setting | Example | Store |
|---|---|---|
| `base_url` | `https://agora-hack.razifauzi.com`, or `http://<dev-ip>:3000` for dev | NVS |
| `device_key` | 43-char key | NVS (encrypted) |
| `threshold_g`, `refractory_ms`, `min_speed_kmh` | 1.0 g, 1500 ms, 5 km/h (tune from drive logs) | NVS |
| `camera_lookahead_m`, `jpeg_quality`, lens/orientation | 3 m, q≈80, front-facing | NVS |
| Wi-Fi SSID/password | vehicle or phone hotspot | NVS |
| `firmwareVersion` | `1.0.3` (≤ 32 chars) | build constant |

Provisioning options are the touch screen, BLE or USB-C serial (design choice). **The server has no OTA endpoint.**
We recommend `esp_https_ota` with two app partitions in the 16 MB NOR, signed images and rollback, with images hosted
separately. A server-side OTA endpoint would need a new plan.

## 9. Testing

| Level | How |
|---|---|
| Contract | `curl` twice (guide §10), expecting `201` then `200` with the same ids |
| Fleet behaviour | `npm run sim -w @pothole/simulator -- --url <base> --keys <k1,k2> --reports 20 --interval 2s [--false-rate 0.15] [--retry-dup] [--offline-burst] [--seed 42]`. Simulates GPS noise σ ≈ 3 m, varied speed and heading, about 15 % false triggers, duplicate resends, back-dated bursts, 429/5xx handling |
| Bring-up | BSP examples `camera_photo_app` / `camera_lcd_preview` for the camera. A UART echo for the GNSS module on H1 |
| Detection tuning | Log raw BMI270 + GNSS to NAND on drives, replay offline, and tune `threshold_g`, the refractory window and the gyro rejection |
| Field checklist | [Firmware guide §11](../firmware-integration-guide.md) |

The simulator differs from spec §12 on purpose: it takes `--keys` instead of `--devices N` and uses synthetic sharp JPEGs.
