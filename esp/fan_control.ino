#include <ArduinoJson.h>

const int FAN_PIN = 33;
// Relay kich muc LOW thi doi cho HIGH va LOW.
const int FAN_ON_LEVEL = HIGH;
const int FAN_OFF_LEVEL = LOW;
const char* TOPIC_FAN_COMMAND = "smart-rack/fan/set";
const char* TOPIC_FAN_STATUS = "smart-rack/fan/status";

bool fanIsOn = false;
String fanMode = "auto";
bool fanStatusPending = false;

void setupFan() {
  digitalWrite(FAN_PIN, FAN_OFF_LEVEL);
  pinMode(FAN_PIN, OUTPUT);
  fanIsOn = false;
  fanStatusPending = true;
}

// Lenh MQTT: {"state":"on","mode":"manual"}.
void controlFan(byte* message, unsigned int length) {
  JsonDocument command;
  if (deserializeJson(command, message, length)) {
    Serial.println("Lenh quat khong phai JSON hop le");
    return;
  }

  String state = command["state"] | "";
  String mode = command["mode"] | "";
  if (state != "on" && state != "off") {
    Serial.println("state phai la on hoac off");
    return;
  }
  if (mode != "auto" && mode != "manual") {
    Serial.println("mode phai la auto hoac manual");
    return;
  }

  fanIsOn = (state == "on");
  fanMode = mode;
  digitalWrite(FAN_PIN, fanIsOn ? FAN_ON_LEVEL : FAN_OFF_LEVEL);
  fanStatusPending = true;
}

void loopFan() {
  if (!fanStatusPending || !mqttClient.connected()) return;

  JsonDocument status;
  status["state"] = fanIsOn ? "on" : "off";
  status["mode"] = fanMode;

  char buffer[128];
  serializeJson(status, buffer, sizeof(buffer));
  if (mqttClient.publish(TOPIC_FAN_STATUS, buffer, true)) {
    fanStatusPending = false;
  }
}
