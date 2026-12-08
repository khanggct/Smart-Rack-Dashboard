#include "fan_control.h"
void setup() {
  setupFanRelayEarly();
  Serial.begin(115200);
  setupFanTopics();
  setupWifi();
  setupMqtt();
}
void loop() {
  loopWifi();
  loopMqtt();
}
