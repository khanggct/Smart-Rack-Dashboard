#include <ESP32Servo.h>

Servo servo;

void setupServo() {
  servo.attach(4);
}

void loopServo() {
  servo.write(90);
  delay(1000);
  servo.write(0);
  delay(1000);
}
