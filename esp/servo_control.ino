#include <ESP32Servo.h>

const int SERVO_PIN = 4;
Servo servo;

void setupServo() {
  servo.attach(SERVO_PIN);
}

// 0 = lock, 1 = temp_unlock, 2 = perm_unlock

int status = 0;
int t = 0;

void sendMqttServoStatus(const char* msg) {
  if (mqttClient.connected()) {
      mqttClient.publish(TOPIC_SERVO_STATUS, msg);
    }
}

void controlServo(byte* message, unsigned int length) {
  char msg[length+1];
  memcpy(msg, message, length);
  msg[length] = '\0';
  
  Serial.println((char*)msg);
  if (!strncmp((char*)msg, "lock", length)) {
    status = 0;
    sendMqttServoStatus("locked");
  }
  else if (!strncmp((char*)msg, "temp_unlock", length)) {
    status = 1;
    t = millis();
    sendMqttServoStatus("unlocked");
  }
  else if (!strncmp((char*)msg, "perm_unlock", length)) {
    status = 2;
    sendMqttServoStatus("unlocked");
  }
}

void loopServo() {
  if (status == 0)
    servo.write(0);
  else if (status == 1) {
    if (millis() - t > 5000) {
      sendMqttServoStatus("locked");
      status = 0;
    }
    else servo.write(90);
  }
  else servo.write(90);
}
