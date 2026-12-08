void setup() {
  // put your setup code here, to run once:
  Serial.begin(115200);
  setupWifi();
  setupMqtt();
  setupMfrc();
  setupServo();
}

void loop() {
  // put your main code here, to run repeatedly:
  loopWifi();
  loopMqtt();
  loopMfrc();
//  loopServo();
}
