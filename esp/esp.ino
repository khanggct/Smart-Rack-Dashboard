#include <WiFi.h>
#include <PubSubClient.h>
#include <math.h>

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

// Du lieu dung chung giua cam bien, LCD va MQTT.
float C_degree = NAN;
float F_degree = NAN;
String temp_status = "Chua co du lieu";

void setup() {
  Serial.begin(115200);
  setupBuzzer();
  setupFan();
  setupTemperature();
  setupLcd();
  setupMfrc();
  setupServo();
  setupWifi();
  setupMqtt();
}

void loop() {
  loopWifi();
  loopMqtt();
  loopFan();
  loopTemperature();
  loopBuzzer();
  loopMfrc();
}
