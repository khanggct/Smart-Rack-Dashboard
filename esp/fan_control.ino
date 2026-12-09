#include <ArduinoJson.h>

const int FAN_PIN = 33;
const char* FAN_DEVICE_ID = "qa-rack-01";
const char* TOPIC_FAN_COMMAND = "smart-rack/qa/qa-rack-01/command/fan";
const char* TOPIC_FAN_ACK = "smart-rack/qa/qa-rack-01/ack/fan";

void setupFan() {
  pinMode(FAN_PIN, OUTPUT);
  digitalWrite(FAN_PIN, LOW);
}

// Nhom thong nhat gui dung JSON: commandId va desiredState (on/off).
void controlFan(byte* payload, unsigned int length) {
  JsonDocument command;
  deserializeJson(command, payload, length);
  String state = command["desiredState"].as<String>();

  if (state == "on") digitalWrite(FAN_PIN, HIGH);
  else if (state == "off") digitalWrite(FAN_PIN, LOW);
  else return;

  JsonDocument ack;
  ack["schemaVersion"] = 1;
  ack["commandId"] = command["commandId"].as<String>();
  ack["deviceId"] = FAN_DEVICE_ID;
  ack["reportedState"] = state;
  String result;
  serializeJson(ack, result);
  mqttClient.publish(TOPIC_FAN_ACK, result.c_str(), false);
}
