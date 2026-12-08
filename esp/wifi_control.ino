#include <WebServer.h>
#include <Preferences.h>

const unsigned long WIFI_TIMEOUT = 15000;
WebServer server(80);
Preferences preferences;
String savedSSID;
String savedPassword;
String pendingSSID;
String pendingPassword;
String wifiStatus = "Nhap Wi-Fi va bam Ket noi.";
bool storageReady = false;
bool portalOpen = false;
bool connecting = false;
unsigned long connectStartedAt = 0;
unsigned long lastWifiRetryAt = 0;

const char WIFI_PAGE[] PROGMEM = R"HTML(
<!DOCTYPE html>
<html lang="vi">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Smart Rack - Wi-Fi</title>
<style>
body{font:16px sans-serif;max-width:400px;margin:40px auto;padding:16px}
input,button{box-sizing:border-box;width:100%;padding:12px;margin:8px 0}
</style>
<h2>Cau hinh Wi-Fi</h2>
<form method="post" action="/save">
  <input name="ssid" placeholder="Ten Wi-Fi" maxlength="32" required>
  <input name="password" type="password" placeholder="Mat khau" maxlength="63">
  <button>Ket noi va luu</button>
</form>
<p id="status"></p>
<script>
async function updateStatus() {
  try {
    const response = await fetch('/status', {cache:'no-store'});
    document.getElementById('status').textContent = await response.text();
  } catch {
    document.getElementById('status').textContent =
      'Ket noi lai SmartRack-Setup va mo 192.168.4.1.';
  }
}
updateStatus();
setInterval(updateStatus, 2000);
</script>
</html>
)HTML";

void saveWifi() {
  if (!storageReady || connecting) {
    server.send(503, "text/plain; charset=utf-8", "Chua the luu. Hay thu lai sau.");
    return;
  }

  String ssid = server.arg("ssid");
  String password = server.arg("password");
  if (ssid.isEmpty() || ssid.length() > 32 ||
      (!password.isEmpty() && (password.length() < 8 || password.length() > 63))) {
    server.send(400, "text/plain; charset=utf-8",
                "SSID: 1-32 byte. Mat khau: de trong hoac 8-63 byte.");
    return;
  }

  pendingSSID = ssid;
  pendingPassword = password;
  wifiStatus = "Dang ket noi, vui long doi toi da 15 giay...";
  server.sendHeader("Location", "/");
  server.send(303);

  wifiClient.stop();
  WiFi.disconnect();
  WiFi.begin(pendingSSID.c_str(), pendingPassword.c_str());
  connecting = true;
  connectStartedAt = millis();
}

void openWifiPortal() {
  if (portalOpen) return;
  WiFi.mode(WIFI_AP_STA);
  if (!WiFi.softAP("SmartRack-Setup", "racksetup123")) return;

  server.on("/", HTTP_GET, []() {
    server.send_P(200, "text/html; charset=utf-8", WIFI_PAGE);
  });
  server.on("/save", HTTP_POST, saveWifi);
  server.on("/status", HTTP_GET, []() {
    server.sendHeader("Cache-Control", "no-store");
    server.send(200, "text/plain; charset=utf-8", wifiStatus);
  });
  server.begin();
  portalOpen = true;
  Serial.println("Wi-Fi: SmartRack-Setup | Mat khau: racksetup123");
  Serial.println("Mo http://192.168.4.1 de cau hinh.");
}

void setupWifi() {
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false);
  storageReady = preferences.begin("rack-wifi", false);
  if (storageReady) {
    savedSSID = preferences.getString("ssid", "");
    savedPassword = preferences.getString("password", "");
  }

  if (!savedSSID.isEmpty()) {
    WiFi.begin(savedSSID.c_str(), savedPassword.c_str());
    unsigned long startedAt = millis();
    while (WiFi.status() != WL_CONNECTED && millis() - startedAt < WIFI_TIMEOUT) {
      delay(250);
    }
  }
  if (WiFi.status() != WL_CONNECTED) openWifiPortal();
  Serial.println("Gui ky tu c qua Serial de doi Wi-Fi.");
}

void loopWifi() {
  if (Serial.available() && Serial.read() == 'c') openWifiPortal();
  if (portalOpen) server.handleClient();

  if (connecting) {
    if (WiFi.status() == WL_CONNECTED) {
      // Chi luu Wi-Fi sau khi ket noi thanh cong.
      preferences.putString("ssid", pendingSSID);
      preferences.putString("password", pendingPassword);
      bool saved = preferences.getString("ssid", "") == pendingSSID &&
                   preferences.getString("password", "__missing__") == pendingPassword;
      if (saved) {
        savedSSID = pendingSSID;
        savedPassword = pendingPassword;
      }
      wifiStatus = saved ? "Da ket noi va luu Wi-Fi." : "Da ket noi nhung luu that bai.";
      pendingPassword = "";
      connecting = false;
      Serial.println(wifiStatus);
    } else if (millis() - connectStartedAt >= WIFI_TIMEOUT) {
      WiFi.disconnect();
      wifiStatus = "Ket noi that bai. Kiem tra lai ten va mat khau.";
      pendingPassword = "";
      connecting = false;
      lastWifiRetryAt = millis();
    }
    return;
  }

  if (WiFi.status() != WL_CONNECTED && millis() - lastWifiRetryAt >= 30000) {
    lastWifiRetryAt = millis();
    openWifiPortal();
    if (!savedSSID.isEmpty()) WiFi.begin(savedSSID.c_str(), savedPassword.c_str());
  }
}

bool isWifiConnecting() {
  return connecting;
}
