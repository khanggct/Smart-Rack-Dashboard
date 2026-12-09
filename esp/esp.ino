#include <WiFi.h>
#include <PubSubClient.h>

// Mot ket noi MQTT dung chung, giong cach to chuc tren new-tip.
WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

void setup() {
  setupFan();
  Serial.begin(115200);
  setupWifi();
  setupMqtt();
  setupMfrc();
  setupServo();
}

void loop() {
  loopWifi();
  loopMqtt();
  loopFan();
  loopMfrc();
}
