#include <PubSubClient.h>
#include <WiFi.h>

const char* mqttServer = "uee61e0f.ala.asia-southeast1.emqxsl.com";
const uint16_t mqttPort = 8883;

WiFiClient wifiClient;
PubSubClient mqttClient(wifiClient);

void mqttConnect() {
  while(!mqttClient.connected()) {
    Serial.println("Attempting MQTT connection...");
    String clientId = "ESP32Client-" + String(random(0xffff), HEX);
    if(mqttClient.connect(clientId.c_str())) {
      Serial.println("connected");
      // subscribe topic here
    }
    else {
      Serial.print(mqttClient.state());
      Serial.println("try again in 5 seconds");
      delay(5000);
    }
  }
}


void callback(char* topic, byte* message, unsigned int length) {
  Serial.println(topic);
  String msg;
  for(int i=0; i<length; i++) {
    msg += (char)message[i];
  }
  Serial.println(msg);
}

void setupMqtt() {
  mqttClient.setServer(mqttServer, mqttPort);
  mqttClient.setCallback(callback);
  mqttClient.setKeepAlive(90);  
}

void loopMqtt() {
  if(!mqttClient.connected()) {
    mqttConnect();
  }
  mqttClient.loop();
}
