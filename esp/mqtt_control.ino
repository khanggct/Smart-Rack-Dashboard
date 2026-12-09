const char* MQTT_SERVER = "broker.hivemq.com";
const uint16_t MQTT_PORT = 1883;
const char* TOPIC_STATUS = "smart-rack/status";
unsigned long lastMqttRetryAt = 0;
bool mqttAttempted = false;
String mqttClientId;

void callback(char* topic, byte* payload, unsigned int length) {
  if (String(topic) != TOPIC_FAN_COMMAND) return;
  String command;
  for (unsigned int i = 0; i < length; i++) command += (char)payload[i];
  controlFan(command);
}

void setupMqtt() {
  mqttClient.setServer(MQTT_SERVER, MQTT_PORT);
  mqttClient.setCallback(callback);
  mqttClient.setKeepAlive(15);
  mqttClient.setSocketTimeout(2);
  mqttClientId = "rack-" + WiFi.macAddress();
}

void loopMqtt() {
  if (WiFi.status() != WL_CONNECTED) {
    wifiClient.stop();
    return;
  }
  if (mqttClient.connected()) {
    mqttClient.loop();
    return;
  }

  // Thu ket noi lai moi 5 giay, khong dung while cho MQTT.
  if (mqttAttempted && millis() - lastMqttRetryAt < 5000) return;
  mqttAttempted = true;
  lastMqttRetryAt = millis();
  if (!mqttClient.connect(mqttClientId.c_str(), TOPIC_STATUS, 1, true, "offline")) {
    Serial.print("Loi MQTT: ");
    Serial.println(mqttClient.state());
    return;
  }
  if (!mqttClient.subscribe(TOPIC_FAN_COMMAND, 1) ||
      !mqttClient.publish(TOPIC_STATUS, "online", true)) {
    wifiClient.stop();
    return;
  }
  Serial.println("Da ket noi HiveMQ.");
}
