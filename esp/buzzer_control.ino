enum BuzzerMode { BUZZER_OFF, BUZZER_SHORT, BUZZER_LONG };

const int buzzer_pin = 25;
const unsigned long BUZZER_SHORT_BEEP_MS = 100;
const unsigned long BUZZER_LONG_BEEP_MS = 500;
const int NUMBER_SHORT_BEEP = 3;
const int BEEP_FREQUENCY = 2000;
unsigned long last_beep = 0;
int beep_index = 0;
BuzzerMode buzzer_status = BUZZER_OFF;

void setupBuzzer() {
  pinMode(buzzer_pin, OUTPUT);
  digitalWrite(buzzer_pin, LOW);
}

void buzzer_beep_short() {
  if (beep_index >= NUMBER_SHORT_BEEP) {
    if (millis() - last_beep >= BUZZER_SHORT_BEEP_MS) {
      buzzer_status = BUZZER_OFF;
    }
    return;
  }
  if (beep_index == 0 || millis() - last_beep >= BUZZER_SHORT_BEEP_MS * 2) {
    last_beep = millis();
    tone(buzzer_pin, BEEP_FREQUENCY, BUZZER_SHORT_BEEP_MS);
    beep_index++;
  }
}

void buzzer_beep_long() {
  if (beep_index >= 1) {
    if (millis() - last_beep >= BUZZER_LONG_BEEP_MS) {
      buzzer_status = BUZZER_OFF;
    }
    return;
  }
  last_beep = millis();
  tone(buzzer_pin, BEEP_FREQUENCY, BUZZER_LONG_BEEP_MS);
  beep_index++;
}

void loopBuzzer() {
  if (buzzer_status == BUZZER_OFF) {
    beep_index = 0;
    return;
  }
  if (buzzer_status == BUZZER_SHORT) buzzer_beep_short();
  else buzzer_beep_long();
}

// Lenh MQTT: short, long, off.
void controlBuzzer(String command) {
  command.trim();
  command.toLowerCase();

  if (command == "short") buzzer_status = BUZZER_SHORT;
  else if (command == "long") buzzer_status = BUZZER_LONG;
  else if (command == "off") buzzer_status = BUZZER_OFF;
  else return;

  noTone(buzzer_pin);
  beep_index = 0;
  last_beep = millis();
}
