#include <WiFi.h>

#if __has_include("wifi_secrets.h")
#include "wifi_secrets.h"
#else
#define SMART_RACK_WIFI_SSID "YOUR_WIFI_SSID"
#define SMART_RACK_WIFI_PASSWORD "YOUR_WIFI_PASSWORD"
#endif
const char* ssid = SMART_RACK_WIFI_SSID;
const char* password = SMART_RACK_WIFI_PASSWORD;

static unsigned long lastWifiAttemptMs = 0;
constexpr unsigned long WIFI_RETRY_INTERVAL_MS = 10000;

void setupWifi() {
  WiFi.mode(WIFI_STA);
  if (String(ssid) == "YOUR_WIFI_SSID") {
    Serial.println("[WiFi] Placeholder SSID detected; skipping WiFi.begin");
    return;
  }
  Serial.println("[WiFi] Starting non-blocking connection to " + String(ssid) + "...");
  WiFi.begin(ssid, password);
  lastWifiAttemptMs = millis();
}

void loopWifi() {
  if (WiFi.status() == WL_CONNECTED) return;
  if (String(ssid) == "YOUR_WIFI_SSID") return;

  unsigned long now = millis();
  if ((now - lastWifiAttemptMs) < WIFI_RETRY_INTERVAL_MS) return;
  lastWifiAttemptMs = now;

  Serial.println("[WiFi] Disconnected; triggering non-blocking reconnect...");
  WiFi.disconnect(false, false);
  WiFi.begin(ssid, password);
}
