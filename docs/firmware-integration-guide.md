# ESP Mosaico → Pothole Portal: Firmware Integration Guide

For the firmware/hardware team. This describes exactly how a device sends pothole reports to the portal.
Source of truth for the contract: `docs/superpowers/specs/2026-11-28-pothole-portal-design.md` §5.

---

## 1. Overview

```
ESP Mosaico (WiFi)
   │  HTTPS POST https://agora-hack.razifauzi.com/api/v1/device/reports
   │  Header  X-Device-Key: <device secret key>
   │  Body    multipart/form-data:  "data" (JSON)  +  "photo" (JPEG)
   ▼
Portal server → groups duplicate reports into one pothole, scores severity,
                AI-checks the photo, shows it to the authorities.
```

| Item | Value |
|---|---|
| Base URL (production) | `https://agora-hack.razifauzi.com` |
| Base URL (local dev) | `http://<dev-machine-ip>:3000` |
| Report endpoint | `POST /api/v1/device/reports` |
| Heartbeat endpoint | `POST /api/v1/device/heartbeat` |
| Auth | `X-Device-Key` header on every request |
| Transport | HTTPS (TLS) over WiFi |

---

## 2. Getting a device key

Each physical device has its own secret key (43 characters). It is shown **once** when the device is registered — store it in the firmware (or NVS/config), never print it to serial logs.

- Now: an admin runs, on the server (Dokploy terminal):
  `npm run device:create -w @pothole/server -- --name "Car 1"`
- Later: Portal → **Devices → Register device**.

If a key leaks, the admin rotates it and the old key stops working (`401`).

---

## 3. Sending a report

### 3.1 When
Send one report each time the device detects a pothole (accelerometer spike, manual button, or vision trigger). Capture the photo as close to the impact as possible.

### 3.2 Request format

`POST /api/v1/device/reports`
Headers:
```
X-Device-Key: <key>
Content-Type: multipart/form-data; boundary=<boundary>
```
Exactly **two parts**, in this order:

| Part name | Content | Limits |
|---|---|---|
| `data` | JSON text (below) | ≤ 64 KB |
| `photo` | JPEG (or PNG) image, `Content-Type: image/jpeg` | ≤ 2 MB |

Extra parts or fields are rejected (`400`).

### 3.3 The `data` JSON

```json
{
  "clientReportId": "3f1c7a2e-8b4d-4c1a-9e2f-1a2b3c4d5e6f",
  "capturedAt": "2026-11-28T03:12:45Z",
  "trigger": "ACCEL_SPIKE",
  "gps":   { "lat": 3.1390, "lng": 101.6869, "accuracyM": 4.5, "headingDeg": 92, "speedKmh": 38 },
  "accel": { "peakG": 2.7, "axis": "Z" },
  "measurement": { "lengthCm": 45, "widthCm": 30, "depthCm": 6, "method": "ULTRASONIC", "confidence": 0.8 },
  "firmwareVersion": "1.0.3",
  "batteryPct": 87
}
```

| Field | Required | Type / allowed values | Notes |
|---|---|---|---|
| `clientReportId` | **yes** | UUID v4 string | Generate once per report; **reuse on every retry** (see §5) |
| `capturedAt` | no | ISO-8601 UTC (`...Z`) or with offset, or `null` | Device time from NTP. `null` if time not synced — server uses receive time |
| `trigger` | no | `ACCEL_SPIKE` (default), `MANUAL`, `VISION` | |
| `gps.lat` | **yes** | −90…90 | Decimal degrees |
| `gps.lng` | **yes** | −180…180 | Decimal degrees |
| `gps.accuracyM` | no | ≥ 0 | GPS horizontal accuracy (HDOP-derived). Reports worse than **25 m** are never merged with other reports |
| `gps.headingDeg` | no | 0 ≤ x < 360 | Direction of travel; used to tell opposite lanes apart |
| `gps.speedKmh` | no | ≥ 0 | Vehicle speed; **important** — the server normalises g-force by speed |
| `accel.peakG` | no | ≥ 0 | Peak impact acceleration in g **with gravity removed** (high-pass filtered magnitude, ≈ 0 when driving smoothly). Severity thresholds assume this: < 1.5 LOW, < 2.5 MEDIUM, < 3.5 HIGH, ≥ 3.5 CRITICAL at 30 km/h |
| `accel.axis` | no | `X`, `Y`, `Z` | Axis of the peak |
| `measurement.lengthCm` / `widthCm` / `depthCm` | no | > 0 | Server computes area = length × width |
| `measurement.method` | no | `ULTRASONIC`, `TOF`, `VISION`, `ACCEL_ESTIMATE`, `MANUAL` | How the size was measured |
| `measurement.confidence` | no | 0…1 | How much to trust the measurement |
| `firmwareVersion` | no | string ≤ 32 chars | Shown on the portal Devices page |
| `batteryPct` | no | 0…100 | Shown on the portal Devices page |

Send only fields you actually have — omit unknown ones rather than sending zeros.

### 3.4 Photo
- JPEG from the camera; VGA (640×480) or SVGA (800×600) is plenty — typically 30–150 KB.
- The server strips all EXIF/GPS metadata and re-encodes the image.

---

## 4. Responses and what the device must do

| HTTP | Body | Meaning | Device action |
|---|---|---|---|
| `201` | `{ "reportId", "potholeId", "isNewPothole" }` | Stored | ✅ Delete from local queue |
| `200` | same shape, `isNewPothole: false` | Duplicate of an already-received `clientReportId` | ✅ Delete from local queue |
| `400` | `{ "error": { "code": "VALIDATION_ERROR", "fields": {...} } }` | Bad data/photo | ❌ Drop it (retrying won't help); log `fields` for debugging |
| `401` | `{ "error": { "code": "UNAUTHORIZED" } }` | Key wrong/disabled | ⛔ Stop sending, flag device for attention |
| `413` | `{ "error": { "code": "PAYLOAD_TOO_LARGE" } }` | Photo > 2 MB | ❌ Drop, or re-capture at lower resolution |
| `429` | `{ "error": { "code": "RATE_LIMITED" } }` + `Retry-After` header | > 60 requests/min | ⏸ Wait `Retry-After` seconds, then retry |
| `5xx` / timeout / no WiFi | — | Server or network problem | 🔁 Keep in queue, retry with backoff |

Note: `suppressed` reports (inside an admin-defined ignore zone, e.g. a known speed bump) still return `201` with `potholeId: null` — treat as success.

---

## 5. Offline queue and retries (important)

WiFi on a moving vehicle is unreliable. Never lose a report:

1. When a pothole is detected, build the report (new `clientReportId`, `capturedAt`, JSON + JPEG) and **save it to SD card / flash first**.
2. Try to send. On `201`/`200`/`400`/`413` remove it from the queue.
3. On `5xx`, timeout or no WiFi: keep it; retry with backoff (e.g. 5 s, 15 s, 60 s, then every 5 min).
4. Send queued reports **oldest first**.
5. **Always reuse the same `clientReportId`** for a given report. The server de-duplicates on it, so retries never create duplicate potholes.

---

## 6. Heartbeat

Every **5 minutes** (and at boot), send:

`POST /api/v1/device/heartbeat`
```
X-Device-Key: <key>
Content-Type: application/json

{ "firmwareVersion": "1.0.3", "batteryPct": 87, "queuedReports": 3 }
```
All fields optional. Response `204` (no body). The portal shows a device as **offline** after 30 minutes without a report or heartbeat.

---

## 7. Time (NTP)

Sync time right after WiFi connects:
```cpp
configTime(0, 0, "pool.ntp.org", "time.google.com");   // UTC
```
If time isn't valid yet, send `"capturedAt": null` (the server uses receive time). For queued reports, record `capturedAt` at detection time — that's what makes offline reports show the correct time.

---

## 8. TLS / HTTPS

The domain is served through Cloudflare with a public certificate.
- **Hackathon/demo:** `WiFiClientSecure::setInsecure()` works but skips certificate verification.
- **Production:** verify the server certificate using the ESP-IDF/Arduino root CA bundle (`setCACertBundle`) — Cloudflare edge certificates can be issued by different public CAs, so a bundle is more robust than pinning one root.

---

## 9. Reference implementation (Arduino-ESP32, ESP32-CAM with PSRAM)

> **Using ESP-Mosaico V1.2 (ESP32-S31)?** The upload protocol below is identical, but the hardware differs: no microSD (queue on the onboard 128 MB NAND), the camera module outputs UYVY frames that must be JPEG-encoded before upload, and GPS is an external module on header H1 UART0. See `docs/architecture/02-esp-mosaico-device.md`.

> Starting point — not compiled against your exact board. Adapt pins/camera config and add your SD-card queue.

```cpp
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <time.h>
#include "esp_camera.h"
#include "esp_random.h"

const char* BASE_URL   = "https://agora-hack.razifauzi.com";
const char* DEVICE_KEY = "PASTE_KEY_FROM_DEVICE_CREATE";
const char* FW_VERSION = "1.0.0";

// ---- helpers ---------------------------------------------------------------
String uuidV4() {
  uint8_t b[16];
  esp_fill_random(b, sizeof b);
  b[6] = (b[6] & 0x0F) | 0x40;   // version 4
  b[8] = (b[8] & 0x3F) | 0x80;   // RFC 4122 variant
  char s[37];
  snprintf(s, sizeof s,
    "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
    b[0],b[1],b[2],b[3],b[4],b[5],b[6],b[7],b[8],b[9],b[10],b[11],b[12],b[13],b[14],b[15]);
  return String(s);
}

String isoNowOrNull() {
  time_t now = time(nullptr);
  if (now < 1700000000) return "null";             // clock not synced yet
  struct tm t; gmtime_r(&now, &t);
  char buf[25]; strftime(buf, sizeof buf, "%Y-%m-%dT%H:%M:%SZ", &t);
  return "\"" + String(buf) + "\"";
}

// ---- report ----------------------------------------------------------------
// Returns HTTP status (or negative HTTPClient error code on network failure).
int sendReport(const String& json, const uint8_t* jpg, size_t jpgLen) {
  String boundary = "----pothole" + String(esp_random(), HEX);
  String head = "--" + boundary + "\r\n"
                "Content-Disposition: form-data; name=\"data\"\r\n\r\n" + json + "\r\n"
                "--" + boundary + "\r\n"
                "Content-Disposition: form-data; name=\"photo\"; filename=\"p.jpg\"\r\n"
                "Content-Type: image/jpeg\r\n\r\n";
  String tail = "\r\n--" + boundary + "--\r\n";

  size_t len = head.length() + jpgLen + tail.length();
  uint8_t* body = (uint8_t*)ps_malloc(len);
  if (!body) return -100;                            // out of memory
  memcpy(body, head.c_str(), head.length());
  memcpy(body + head.length(), jpg, jpgLen);
  memcpy(body + head.length() + jpgLen, tail.c_str(), tail.length());

  WiFiClientSecure client;
  client.setInsecure();                              // demo only — see §8
  HTTPClient http;
  http.setTimeout(15000);
  http.begin(client, String(BASE_URL) + "/api/v1/device/reports");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  http.addHeader("Content-Type", "multipart/form-data; boundary=" + boundary);
  int code = http.POST(body, len);
  http.end();
  free(body);
  return code;
}

// Build the JSON for one detection. Keep clientReportId with the queued report!
String buildReportJson(const String& clientReportId, const String& capturedAt,
                       double lat, double lng, float accuracyM, float headingDeg,
                       float speedKmh, float peakG) {
  char buf[512];
  snprintf(buf, sizeof buf,
    "{\"clientReportId\":\"%s\",\"capturedAt\":%s,\"trigger\":\"ACCEL_SPIKE\","
    "\"gps\":{\"lat\":%.7f,\"lng\":%.7f,\"accuracyM\":%.1f,\"headingDeg\":%.1f,\"speedKmh\":%.1f},"
    "\"accel\":{\"peakG\":%.2f},\"firmwareVersion\":\"%s\"}",
    clientReportId.c_str(), capturedAt.c_str(), lat, lng, accuracyM, headingDeg, speedKmh, peakG, FW_VERSION);
  return String(buf);
}

// ---- heartbeat -------------------------------------------------------------
int sendHeartbeat(int batteryPct, int queued) {
  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  http.begin(client, String(BASE_URL) + "/api/v1/device/heartbeat");
  http.addHeader("X-Device-Key", DEVICE_KEY);
  http.addHeader("Content-Type", "application/json");
  String body = "{\"firmwareVersion\":\"" + String(FW_VERSION) + "\",\"batteryPct\":" +
                String(batteryPct) + ",\"queuedReports\":" + String(queued) + "}";
  int code = http.POST(body);
  http.end();
  return code;                                       // 204 = ok
}

// ---- usage sketch ----------------------------------------------------------
// void onPotholeDetected() {
//   camera_fb_t* fb = esp_camera_fb_get();
//   String id = uuidV4();
//   String json = buildReportJson(id, isoNowOrNull(), lat, lng, acc, heading, speed, peakG);
//   saveToQueue(id, json, fb->buf, fb->len);         // persist FIRST (SD/flash)
//   esp_camera_fb_return(fb);
//   flushQueue();                                    // try to send now
// }
//
// void flushQueue() {                                // oldest first
//   while (queueHasItems()) {
//     QueuedReport r = queuePeekOldest();
//     int code = sendReport(r.json, r.jpg, r.jpgLen);
//     if (code == 200 || code == 201 || code == 400 || code == 413) { queuePop(); continue; }
//     if (code == 401) { flagBadKey(); return; }
//     return;                                         // 429 / 5xx / network: retry later with backoff
//   }
// }
```

---

## 10. Testing without hardware

**curl** (replace `<KEY>`, any JPEG works):
```bash
curl -i -X POST https://agora-hack.razifauzi.com/api/v1/device/reports \
  -H "X-Device-Key: <KEY>" \
  --form-string 'data={"clientReportId":"3f1c7a2e-8b4d-4c1a-9e2f-1a2b3c4d5e6f","gps":{"lat":3.139,"lng":101.6869,"speedKmh":30},"accel":{"peakG":2.7}}' \
  -F "photo=@photo.jpg;type=image/jpeg"
```
Run it twice: first `201`, then `200` with the same ids.

**Simulator** (fake fleet of devices, from this repo):
```bash
npm run sim -w @pothole/simulator -- --url https://agora-hack.razifauzi.com --keys <KEY1>,<KEY2> --reports 20 --interval 2s
```

---

## 11. Checklist before field testing

- [ ] Device key stored securely, not printed to serial
- [ ] NTP sync after WiFi connect; `capturedAt` null when unsynced
- [ ] New UUID per report, reused on retries
- [ ] Report persisted to SD/flash before sending; queue flushed oldest-first
- [ ] Response codes handled per §4 (esp. 400/413 drop, 5xx retry, 429 wait)
- [ ] GPS speed and heading included (needed for severity and lane separation)
- [ ] Photo ≤ 2 MB (VGA/SVGA)
- [ ] Heartbeat every 5 minutes
- [ ] Tested with curl / simulator against the server
