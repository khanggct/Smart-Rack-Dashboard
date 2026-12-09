#include <SPI.h>
#include <MFRC522.h>

const int RFID_SS_PIN = 17;
const int RFID_RST_PIN = 16;
MFRC522 mfrc(RFID_SS_PIN, RFID_RST_PIN);

void setupMfrc() {
  SPI.begin();
  mfrc.PCD_Init();
}

void loopMfrc() {
  if (!mfrc.PICC_IsNewCardPresent() || !mfrc.PICC_ReadCardSerial()) return;

  String uid;
  for (byte i = 0; i < mfrc.uid.size; i++) {
    if (mfrc.uid.uidByte[i] < 16) uid += '0';
    uid += String(mfrc.uid.uidByte[i], HEX);
  }
  uid.toUpperCase();

  Serial.println(uid);
  if (mqttClient.connected()) mqttClient.publish(TOPIC_RFID, uid.c_str());
  mfrc.PICC_HaltA();
  mfrc.PCD_StopCrypto1();
}
