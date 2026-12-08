#ifndef SMART_RACK_FAN_CONTROL_H
#define SMART_RACK_FAN_CONTROL_H
#include <Arduino.h>
#ifndef SMART_RACK_ENV
#define SMART_RACK_ENV "qa"
#endif
#ifndef SMART_RACK_DEVICE_ID
#define SMART_RACK_DEVICE_ID "qa-rack-01"
#endif
constexpr uint8_t FAN_RELAY_PIN = 33;
constexpr uint8_t FAN_RELAY_ON_LEVEL = HIGH;
constexpr uint8_t FAN_RELAY_OFF_LEVEL = LOW;
constexpr size_t FAN_MAX_COMMAND_BYTES = 512;
struct FanCommandRecord {
  String id;
  String desired;
  String reason;
  String issued;
  String expires;
  int64_t expiresMs = 0;
  String ack;
  bool pending = false;
};
void setupFanRelayEarly();
void setupFanTopics();
const String& getFanCommandTopic();
const String& getFanAckTopic();
const String& getFanStatusTopic();
const String& getCurrentFanState();
void applyFanState(bool turnOn);
void handleFanMqttMessage(const String& topic, const String& msg);
void loopFanModule();
#endif
