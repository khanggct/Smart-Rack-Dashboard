#include "fan_control.h"
#include <ArduinoJson.h>
#include <initializer_list>
#include <PubSubClient.h>
#include <driver/gpio.h>
#include <esp_err.h>
#include <time.h>
#include <sys/time.h>
extern PubSubClient mqttClient;
static String fanCommandTopic;
static String fanAckTopic;
static String fanStatusTopic;
static String fanState = "off";
static FanCommandRecord commands[16];
static unsigned long lastAckAttempt = 0;
constexpr int64_t MAX_COMMAND_TTL_MS = 60000;
constexpr int64_t FUTURE_TOLERANCE_MS = 5000;

void setupFanRelayEarly() {
  // Application-level OFF initialization; reset/boot-ROM electrical behavior
  // must still be checked on the real circuit.
  ESP_ERROR_CHECK(gpio_set_level(static_cast<gpio_num_t>(FAN_RELAY_PIN), FAN_RELAY_OFF_LEVEL));
  pinMode(FAN_RELAY_PIN, OUTPUT);
  applyFanState(false);
}
void setupFanTopics() {
  setenv("TZ", "UTC0", 1);
  tzset();
  fanCommandTopic = String("smart-rack/") + SMART_RACK_ENV + "/" + SMART_RACK_DEVICE_ID + "/command/fan";
  fanAckTopic = String("smart-rack/") + SMART_RACK_ENV + "/" + SMART_RACK_DEVICE_ID + "/ack/fan";
  fanStatusTopic = String("smart-rack/") + SMART_RACK_ENV + "/" + SMART_RACK_DEVICE_ID + "/status";
}
const String& getFanCommandTopic() { return fanCommandTopic; }
const String& getFanAckTopic() { return fanAckTopic; }
const String& getFanStatusTopic() { return fanStatusTopic; }
const String& getCurrentFanState() { return fanState; }
void applyFanState(bool on) {
  digitalWrite(FAN_RELAY_PIN, on ? FAN_RELAY_ON_LEVEL : FAN_RELAY_OFF_LEVEL);
  fanState = on ? "on" : "off";
}
static int64_t utcNowMs() {
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  if (tv.tv_sec < 1577836800) return 0;
  return int64_t(tv.tv_sec) * 1000 + tv.tv_usec / 1000;
}
static bool parseUtcMs(const String& s, int64_t& value) {
  if ((s.length() != 20 && s.length() != 24) || s[4] != '-' || s[7] != '-' || s[10] != 'T' ||
      s[13] != ':' || s[16] != ':' || s[s.length()-1] != 'Z') return false;
  if (s.length() == 24 && s[19] != '.') return false;
  for (size_t i = 0; i < s.length()-1; ++i) {
    if (i == 4 || i == 7 || i == 10 || i == 13 || i == 16 || (i == 19 && s.length() == 24)) continue;
    if (s[i] < '0' || s[i] > '9') return false;
  }
  int y=s.substring(0,4).toInt(), mo=s.substring(5,7).toInt(), d=s.substring(8,10).toInt();
  int h=s.substring(11,13).toInt(), mi=s.substring(14,16).toInt(), sec=s.substring(17,19).toInt();
  if (y < 2020 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || sec > 59) return false;
  struct tm t = {};
  t.tm_year=y-1900; t.tm_mon=mo-1; t.tm_mday=d; t.tm_hour=h; t.tm_min=mi; t.tm_sec=sec;
  const time_t epoch=mktime(&t);
  if (epoch < 1577836800) return false;
  struct tm check = {};
  gmtime_r(&epoch,&check);
  if (check.tm_year != y-1900 || check.tm_mon != mo-1 || check.tm_mday != d ||
      check.tm_hour != h || check.tm_min != mi || check.tm_sec != sec) return false;
  value=int64_t(epoch)*1000 + (s.length()==24 ? s.substring(20,23).toInt() : 0);
  return true;
}
static String utcIso(int64_t ms) {
  const time_t sec=time_t(ms/1000);
  struct tm t = {};
  gmtime_r(&sec,&t);
  char text[25];
  snprintf(text,sizeof(text),"%04d-%02d-%02dT%02d:%02d:%02d.%03dZ",
    t.tm_year+1900,t.tm_mon+1,t.tm_mday,t.tm_hour,t.tm_min,t.tm_sec,int(ms%1000));
  return String(text);
}
static bool validId(const String& id) {
  if (id.length()==0 || id.length()>64) return false;
  for (size_t i=0;i<id.length();++i) {
    char c=id[i];
    if (!((c>='a'&&c<='z')||(c>='A'&&c<='Z')||(c>='0'&&c<='9')||c=='-'||c=='_'||c=='.')) return false;
  }
  return true;
}
static void sendStoredAck(FanCommandRecord& record) {
  if (!mqttClient.connected()) { record.pending=true; return; }
  record.pending=!mqttClient.publish(fanAckTopic.c_str(),record.ack.c_str(),false);
  if (record.pending) Serial.println("[FAN ACK] publish failed; queued for retry");
}
void handleFanMqttMessage(const String& topic,const String& input) {
  if (topic != fanCommandTopic) return;
  if (input.length()==0 || input.length()>FAN_MAX_COMMAND_BYTES) { Serial.println("[FAN REJECT] payload size"); return; }
  JsonDocument doc;
  const auto err=deserializeJson(doc,input.c_str(),input.length(),DeserializationOption::NestingLimit(3));
  if (err || !doc.is<JsonObject>()) { Serial.println("[FAN REJECT] invalid JSON"); return; }
  if (!doc["schemaVersion"].is<int>() || doc["schemaVersion"].as<int>()!=1) { Serial.println("[FAN REJECT] schemaVersion"); return; }
  for (const char* key : {"commandId","deviceId","desiredState","reason","issuedAt","expiresAt"}) {
    if (!doc[key].is<const char*>()) { Serial.println("[FAN REJECT] missing/wrong field type"); return; }
  }
  const String id=doc["commandId"].as<String>(), device=doc["deviceId"].as<String>();
  const String desired=doc["desiredState"].as<String>(), reason=doc["reason"].as<String>();
  const String issued=doc["issuedAt"].as<String>(), expires=doc["expiresAt"].as<String>();
  if (!validId(id) || device!=SMART_RACK_DEVICE_ID || (desired!="on"&&desired!="off") || (reason!="auto"&&reason!="manual")) {
    Serial.println("[FAN REJECT] command/device/state/reason"); return;
  }
  int64_t issuedMs=0, expiresMs=0;
  if (!parseUtcMs(issued,issuedMs)||!parseUtcMs(expires,expiresMs)||expiresMs<=issuedMs||expiresMs-issuedMs>MAX_COMMAND_TTL_MS) {
    Serial.println("[FAN REJECT] invalid timestamps/TTL"); return;
  }
  const int64_t now=utcNowMs();
  if (now==0) { Serial.println("[FAN REJECT] waiting for NTP; relay unchanged"); return; }
  if (issuedMs>now+FUTURE_TOLERANCE_MS || now>=expiresMs) { Serial.println("[FAN REJECT] future/expired command"); return; }
  int freeSlot=-1;
  for (size_t i=0;i<16;++i) {
    auto& record=commands[i];
    if (record.id==id && record.expiresMs>now) {
      if (record.desired!=desired||record.reason!=reason||record.issued!=issued||record.expires!=expires) {
        Serial.println("[FAN REJECT] reused commandId with different content"); return;
      }
      // Return original execution ACK; do not touch GPIO again.
      sendStoredAck(record); return;
    }
    if (record.id.length()==0 || record.expiresMs<=now) freeSlot=int(i);
  }
  // Never evict an unexpired ID, otherwise delayed duplicate commands could run again.
  if (freeSlot<0) { Serial.println("[FAN REJECT] command cache busy"); return; }
  auto& record=commands[freeSlot];
  record.id=id;record.desired=desired;record.reason=reason;record.issued=issued;record.expires=expires;record.expiresMs=expiresMs;
  applyFanState(desired=="on");
  JsonDocument ack;
  ack["schemaVersion"]=1;ack["commandId"]=id;ack["deviceId"]=SMART_RACK_DEVICE_ID;
  ack["reportedState"]=fanState;ack["acknowledgedAt"]=utcIso(now);
  record.ack="";serializeJson(ack,record.ack);
  record.pending=true;
  sendStoredAck(record);
}
void loopFanModule() {
  if (!mqttClient.connected() || millis()-lastAckAttempt<250) return;
  lastAckAttempt=millis();
  const int64_t now=utcNowMs();
  for (auto& record : commands) {
    if (!record.pending) continue;
    if (now==0 || now>=record.expiresMs) { record.pending=false; continue; }
    sendStoredAck(record);break;
  }
}
