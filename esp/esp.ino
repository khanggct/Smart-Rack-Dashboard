#include <WiFi.h>
#include <PubSubClient.h>
#include <math.h>

const char* TOPIC_FAN_COMMAND = "smart-rack/fan/set";
const char* TOPIC_FAN_STATUS = "smart-rack/fan/status";
const char* TOPIC_TEMPERATURE = "smart-rack/temperature";
const char* TOPIC_STATUS = "smart-rack/status";
const char* TOPIC_BUZZER = "smart-rack/buzzer";
const char* TOPIC_SERVO_COMMAND = "smart-rack/lock/set";
const char* TOPIC_SERVO_STATUS = "smart-rack/lock/status";
const char* TOPIC_RFID = "smart-rack/rfid";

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
  loopBuzzer();
  loopServo();
  loopTemperature();

  loopMfrc();
}
