#include "fan_control.h"

void setup() {
  // Initialize fan relay OFF before Serial, Wi-Fi, or MQTT.
  setupFanRelayEarly();

  Serial.begin(115200);
  setupFanTopics();
  setupWifi();
  setupMqtt();
  setupMfrc();
  setupServo();
}

void loop() {
  loopWifi();
  loopMqtt();
  loopMfrc();
  // loopServo();
}
