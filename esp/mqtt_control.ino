#include <PubSubClient.h>
#include <WiFi.h>
#include <time.h>
#include "fan_control.h"

// Confirmed team broker on main: HiveMQ Public (port 1883, no TLS)
const char* mqttServer = "broker.hivemq.com";
const uint16_t mqttPort = 1883;

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

static unsigned long lastMqttAttemptMs = 0;
static bool ntpConfigured = false;
constexpr unsigned long MQTT_RETRY_INTERVAL_MS = 5000;

static void ensureNtpOnce() {
  if (ntpConfigured || WiFi.status() != WL_CONNECTED) return;
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
  ntpConfigured = true;
}

void mqttConnectWithRetry() {
  if (WiFi.status() != WL_CONNECTED || mqttClient.connected()) return;

  unsigned long now = millis();
  if (lastMqttAttemptMs != 0 && (now - lastMqttAttemptMs) < MQTT_RETRY_INTERVAL_MS) {
    return;
  }
  lastMqttAttemptMs = now;

  ensureNtpOnce();

  String clientId = String("esp32-") + SMART_RACK_DEVICE_ID + "-" + String((uint32_t)ESP.getEfuseMac(), HEX);
  Serial.println("[MQTT] Attempting connection to " + String(mqttServer) + ":" + String(mqttPort) + "...");

  if (mqttClient.connect(clientId.c_str(), getFanStatusTopic().c_str(), 1, true, "offline")) {
    Serial.println("[MQTT] Connected as " + clientId);
    if (!mqttClient.publish(getFanStatusTopic().c_str(), "online", true)) Serial.println("[MQTT] online status publish failed");
    const String& fanCmdTopic = getFanCommandTopic();
    if (fanCmdTopic.length() > 0) {
      if (!mqttClient.subscribe(fanCmdTopic.c_str(), 1)) {
        Serial.println("[MQTT] subscribe failed; reconnecting");
        mqttClient.disconnect();
        return;
      }
      Serial.println("[MQTT] Subscribed: " + fanCmdTopic);
    }
  } else {
    Serial.print("[MQTT] Connect failed rc=");
    Serial.print(mqttClient.state());
    Serial.println(" (scheduled retry in 5s; connect itself is synchronous)");
  }
}

void callback(char* topic, byte* message, unsigned int length) {
  if (length > FAN_MAX_COMMAND_BYTES) { Serial.println("[MQTT] oversized packet rejected"); return; }
  String topicStr(topic);
  String msg;
  msg.reserve(length);
  for (unsigned int i = 0; i < length; i++) {
    msg += (char)message[i];
  }

  Serial.println("[MQTT RX] " + topicStr + " -> " + msg);
  handleFanMqttMessage(topicStr, msg);
}

void setupMqtt() {
  mqttClient.setServer(mqttServer, mqttPort);
  mqttClient.setCallback(callback);
  mqttClient.setKeepAlive(30);
  mqttClient.setSocketTimeout(1);
  if (!mqttClient.setBufferSize(1024)) Serial.println("[MQTT] buffer allocation failed");
}

void loopMqtt() {
  if (!mqttClient.connected()) {
    mqttConnectWithRetry();
  }
  mqttClient.loop();
  loopFanModule();
}
