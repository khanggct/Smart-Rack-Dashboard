#include <ArduinoJson.h>

const int FAN_PIN = 33;
const char* TOPIC_FAN_COMMAND = "smart-rack/qa/qa-rack-01/command/fan";

void setupFan() {
  pinMode(FAN_PIN, OUTPUT);
  digitalWrite(FAN_PIN, LOW);
}

// Node-RED gui JSON: {"desiredState":"on"} hoac {"desiredState":"off"}.
void controlFan(byte* payload, unsigned int length) {
  JsonDocument command;
  deserializeJson(command, payload, length);
  String state = command["desiredState"].as<String>();

  if (state == "on") digitalWrite(FAN_PIN, HIGH);
  else if (state == "off") digitalWrite(FAN_PIN, LOW);
}
