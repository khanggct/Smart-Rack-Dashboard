const int FAN_PIN = 33;
const char* TOPIC_FAN_COMMAND = "smart-rack/fan/set";
const char* TOPIC_FAN_STATUS = "smart-rack/fan/status";

void setupFan() {
  pinMode(FAN_PIN, OUTPUT);
  digitalWrite(FAN_PIN, LOW);
}

void controlFan(String command) {
  command.trim();
  command.toLowerCase();
  if (command == "on") digitalWrite(FAN_PIN, HIGH);
  else if (command == "off") digitalWrite(FAN_PIN, LOW);
  else return;

  // Bao dau ra vua dat, khong phai cam bien xac nhan quat quay.
  mqttClient.publish(TOPIC_FAN_STATUS, command.c_str(), false);
}
