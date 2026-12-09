#include <ArduinoJson.h>

const int FAN_PIN = 33;
const char* FAN_DEVICE_ID = "qa-rack-01";
const char* TOPIC_FAN_COMMAND = "smart-rack/qa/qa-rack-01/command/fan";
const char* TOPIC_FAN_ACK = "smart-rack/qa/qa-rack-01/ack/fan";

void setupFan() {
  pinMode(FAN_PIN, OUTPUT);
  digitalWrite(FAN_PIN, LOW); // Quat tat khi khoi dong.
}

// Node-RED gui JSON; ESP32 chi dat chan relay va tra ACK.
void controlFan(byte* payload, unsigned int length) {
  JsonDocument command;
  if (deserializeJson(command, payload, length)) {
    Serial.println("Lenh quat khong phai JSON hop le.");
    return;
  }

  String commandId = command["commandId"] | "";
  String state = command["desiredState"] | "";
  if (commandId.isEmpty() || (state != "on" && state != "off")) return;

  digitalWrite(FAN_PIN, state == "on" ? HIGH : LOW);
  Serial.println(state == "on" ? "Da bat quat." : "Da tat quat.");

  JsonDocument ack;
  ack["schemaVersion"] = 1;
  ack["commandId"] = commandId;
  ack["deviceId"] = FAN_DEVICE_ID;
  ack["reportedState"] = state;
  String result;
  serializeJson(ack, result);
  if (!mqttClient.publish(TOPIC_FAN_ACK, result.c_str(), false)) {
    Serial.println("Khong gui duoc ACK quat.");
  }
}
