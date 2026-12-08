#include <DHT.h>

const int dht_pin = 32;
const unsigned long read_temp_time_interval = 2000;
unsigned long last_read_temp = 0;
DHT dht(dht_pin, DHT22);

void setupTemperature() {
  dht.begin();
}

void readTemperature() {
  C_degree = dht.readTemperature();
  if (!isfinite(C_degree)) {
    F_degree = NAN;
    temp_status = "Loi Cam Bien";
  } else {
    F_degree = C_degree * 1.8f + 32.0f;
    temp_status = C_degree > 30.0f ? "NONG!" : "BINH THUONG";
    if (mqttClient.connected()) {
      mqttClient.publish(TOPIC_TEMPERATURE, String(C_degree, 1).c_str());
    }
  }
  printLcd();
}

void loopTemperature() {
  if (millis() - last_read_temp >= read_temp_time_interval) {
    last_read_temp = millis();
    readTemperature();
  }
}

