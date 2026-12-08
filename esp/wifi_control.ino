#include <WiFi.h>

const char* ssid = "Domino Homestay";
const char* password = "0918807253";

void wifiConnect() {
  WiFi.begin(ssid, password);
  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print('.');
  }
  Serial.println("Wifi connected!");
}

void setupWifi() {
  Serial.print("Connecting to Wifi...");
  wifiConnect();
}

void loopWifi() {
  if (WiFi.status() != WL_CONNECTED) {
    Serial.print("Reconnecting to WiFi");
    wifiConnect();
  }
}
