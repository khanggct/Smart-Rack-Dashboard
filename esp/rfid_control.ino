#include <SPI.h>
#include <MFRC522.h>

#define SS_PIN 17
#define RST_PIN 16

MFRC522 mfrc(SS_PIN, RST_PIN);

void setupMfrc() {
  SPI.begin();
  mfrc.PCD_Init();
}

void loopMfrc() {
  if (!mfrc.PICC_IsNewCardPresent())
    return;
  if (!mfrc.PICC_ReadCardSerial())
    return;

  unsigned int uid = 0;
  String content = "";
  
  memcpy(&uid, mfrc.uid.uidByte, mfrc.uid.size);
  Serial.println (uid);
  mqttClient.publish("smart-track/data/rfid-uid", String(uid).c_str());
  mfrc.PICC_HaltA();
}
