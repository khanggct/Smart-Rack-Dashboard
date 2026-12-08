#include <ESP32Servo.h>

const int SERVO_PIN = 4;
Servo servo;

void setupServo() {
  servo.attach(SERVO_PIN);
}
