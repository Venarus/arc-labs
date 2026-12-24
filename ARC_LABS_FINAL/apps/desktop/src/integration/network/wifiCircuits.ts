/** Three small circuits for the virtual network: a web page, measurements for the cloud, messages over MQTT. */
import type { CircuitPlan } from '../build/assemble';

type Language = 'tr' | 'en';
const pick = (language: Language, turkish: string, english: string): string => (language === 'en' ? english : turkish);

const connect = (language: Language): string => `  Serial.begin(115200);
  WiFi.begin(${pick(language, 'AG, SIFRE', 'SSID, PASSWORD')});
  while (WiFi.status() != WL_CONNECTED) {
    delay(200);
    Serial.print(".");
  }
  Serial.println();
  Serial.print("${pick(language, 'Kartin adresi: http://', 'Address of the board: http://')}");
  Serial.println(WiFi.localIP());`;

const credentials = (language: Language): string => `const char* ${pick(language, 'AG', 'SSID')} = "ArcLabs";          // ${pick(language, 'sanal ağda her ad ve şifre geçerlidir', 'the virtual network takes every name and password')}
const char* ${pick(language, 'SIFRE', 'PASSWORD')} = "12345678";`;

const webSketch = (language: Language): string => {
  const [server, page, home, lamp, on, off] = [pick(language, 'sunucu', 'server'), pick(language, 'SAYFA', 'PAGE'), pick(language, 'anaSayfa', 'homePage'), pick(language, 'lamba', 'lamp'), pick(language, 'yanıyor', 'on'), pick(language, 'sönük', 'off')];
  return `// ${pick(language, 'Web sayfasından lamba: sayfayı kart gönderir, düğmeler kartın /led adresini çağırır.', 'A lamp on a web page: the board sends the page, its buttons call the address /led of the board.')}
#include <WiFi.h>
#include <WebServer.h>

${credentials(language)}
const int LED = 23;
WebServer ${server}(80);

const char ${page}[] PROGMEM = R"rawliteral(<!doctype html>
<html><head><meta charset="utf-8"><title>ESP32</title>
<style>
  body { margin: 0; padding: 28px; font: 16px system-ui; text-align: center; background: #f4f1ec; color: #2b2622; }
  .${lamp} { width: 74px; height: 74px; margin: 18px auto; border-radius: 50%; background: #d8d2c8; }
  .${lamp}.on { background: #ff5a4a; box-shadow: 0 0 34px #ff5a4a; }
  button { padding: 11px 26px; margin: 4px; border: 0; border-radius: 9px; font: inherit; color: #fff; background: #b07a45; }
  small { color: #8b8176; }
</style></head><body>
<h2>${pick(language, 'Masa lambası', 'Desk lamp')}</h2>
<div class="${lamp}" id="${lamp}"></div>
<p id="state">…</p>
<button id="on" onclick="set(1)">${pick(language, 'Aç', 'On')}</button>
<button id="off" onclick="set(0)">${pick(language, 'Kapat', 'Off')}</button>
<p><small id="uptime"></small></p>
<script>
  const show = (state) => {
    document.getElementById('${lamp}').className = state.on ? '${lamp} on' : '${lamp}';
    document.getElementById('state').textContent = state.on ? '${on}' : '${off}';
    document.getElementById('uptime').textContent = '${pick(language, 'Kart ', 'The board has been on for ')}' + state.seconds + '${pick(language, ' saniyedir açık', ' seconds')}';
  };
  const ask = async (address) => show(await (await fetch(address)).json());
  const set = (on) => ask('/led?on=' + on);
  ask('/state');
  setInterval(() => ask('/state'), 2000);
</script></body></html>)rawliteral";

void ${home}() {
  ${server}.send(200, "text/html", ${page});
}

void ${pick(language, 'durumuGonder', 'sendState')}() {
  String json = "{\\"on\\":" + String(digitalRead(LED)) + ",\\"seconds\\":" + String(millis() / 1000) + "}";
  ${server}.send(200, "application/json", json);
}

void ${pick(language, 'lambayiAyarla', 'setLamp')}() {
  digitalWrite(LED, ${server}.arg("on") == "1" ? HIGH : LOW);
  ${pick(language, 'durumuGonder', 'sendState')}();
}

void setup() {
  pinMode(LED, OUTPUT);
${connect(language)}
  ${server}.on("/", ${home});
  ${server}.on("/state", ${pick(language, 'durumuGonder', 'sendState')});
  ${server}.on("/led", ${pick(language, 'lambayiAyarla', 'setLamp')});
  ${server}.begin();
}

void loop() {
  ${server}.handleClient();
  delay(2);
}
`;
};

const cloudSketch = (language: Language): string => `// ${pick(language, 'Buluta ölçüm: sıcaklık ve nemi 3 saniyede bir ThingSpeak’e gönderir.', 'Measurements for the cloud: sends temperature and humidity to ThingSpeak every 3 seconds.')}
// ${pick(language, 'Gerçek ThingSpeak hesabında iki gönderim arasında en az 15 saniye olmalıdır.', 'With a real ThingSpeak account there must be 15 seconds between two updates.')}
#include <WiFi.h>
#include <HTTPClient.h>
#include <DHT.h>

${credentials(language)}
const char* ${pick(language, 'ANAHTAR', 'API_KEY')} = "ANAHTARINIZ";
DHT dht(4, DHT22);

void setup() {
${connect(language)}
  dht.begin();
}

void loop() {
  delay(3000);
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)) {
    Serial.println("${pick(language, 'DHT22 okunamadi', 'DHT22 not readable')}");
    return;
  }
  HTTPClient http;
  String url = "http://api.thingspeak.com/update?api_key=" + String(${pick(language, 'ANAHTAR', 'API_KEY')});
  url += "&field1=" + String(t, 1) + "&field2=" + String(h, 1);
  http.begin(url);
  int ${pick(language, 'kod', 'code')} = http.GET();
  Serial.printf("%.1f C  %.1f %%  -> %d\\n", t, h, ${pick(language, 'kod', 'code')});
  http.end();
}
`;

const mqttSketch = (language: Language): string => {
  const [lamp, state] = [pick(language, 'ev/salon/lamba', 'home/living/lamp'), pick(language, 'ev/salon/durum', 'home/living/state')];
  return `// ${pick(language, 'MQTT lambası: konuya gelen 1 yakar, 0 söndürür; kart durumunu geri yayımlar.', 'MQTT lamp: 1 on the topic switches it on, 0 off; the board publishes its state.')}
#include <WiFi.h>
#include <PubSubClient.h>

${credentials(language)}
const int LED = 23;
const char* ${pick(language, 'LAMBA', 'LAMP')} = "${lamp}";
const char* ${pick(language, 'DURUM', 'STATE')} = "${state}";
WiFiClient ${pick(language, 'hat', 'line')};
PubSubClient mqtt(${pick(language, 'hat', 'line')});

void ${pick(language, 'geldi', 'received')}(char* topic, byte* data, unsigned int length) {
  bool on = length > 0 && data[0] == '1';
  digitalWrite(LED, on);
  mqtt.publish(${pick(language, 'DURUM', 'STATE')}, on ? "${pick(language, 'yaniyor', 'on')}" : "${pick(language, 'sonuk', 'off')}");
}

void ${pick(language, 'baglan', 'reconnect')}() {
  while (!mqtt.connected()) {
    if (mqtt.connect("arclabs-esp32")) mqtt.subscribe(${pick(language, 'LAMBA', 'LAMP')});
    else delay(1000);
  }
}

void setup() {
  pinMode(LED, OUTPUT);
${connect(language)}
  mqtt.setServer("broker.hivemq.com", 1883);
  mqtt.setCallback(${pick(language, 'geldi', 'received')});
}

void loop() {
  if (!mqtt.connected()) ${pick(language, 'baglan', 'reconnect')}();
  mqtt.loop();
  delay(10);
}
`;
};

export const WIFI_CIRCUITS = ['web', 'cloud', 'mqtt'] as const;
export type WifiCircuit = (typeof WIFI_CIRCUITS)[number];

const LAMP_PARTS = [
  { reference: 'A1', definitionId: 'board-esp32-devkitc' },
  { reference: 'R1', definitionId: 'resistor-axial', parameters: { resistance: 220 } },
  { reference: 'D1', definitionId: 'led-5mm' },
];
const LAMP_NETS = { LED: ['A1.gpio23', 'R1.1'], ANOT: ['R1.2', 'D1.anode'], GND: ['D1.cathode', 'A1.gnd'] };

export function wifiPlan(circuit: WifiCircuit, language: Language): CircuitPlan {
  if (circuit === 'cloud') {
    return {
      name: pick(language, 'Buluta Ölçüm Gönderen İstasyon', 'Station that Reports to the Cloud'),
      description: pick(language, 'ESP32, DHT22’nin sıcaklık ve nemini ThingSpeak’e gönderir.', 'An ESP32 sends the temperature and humidity of a DHT22 to ThingSpeak.'),
      parts: [
        { reference: 'A1', definitionId: 'board-esp32-devkitc' },
        { reference: 'S1', definitionId: 'sensor-dht22' },
        { reference: 'R1', definitionId: 'resistor-axial', parameters: { resistance: 10_000 } },
      ],
      nets: { '3V3': ['A1.3v3', 'S1.vdd', 'R1.1'], VERI: ['A1.gpio4', 'S1.data', 'R1.2'], GND: ['A1.gnd', 'S1.gnd'] },
      rails: { plus: '3V3', minus: 'GND' },
      sketches: { A1: cloudSketch(language) },
      analysis: 'interactive',
    };
  }
  return {
    name: circuit === 'web' ? pick(language, 'Web Sayfasından Lamba', 'Lamp on a Web Page') : pick(language, 'MQTT ile Lamba', 'Lamp over MQTT'),
    description: circuit === 'web' ? pick(language, 'ESP32 kendi web sayfasını sunar; sayfadaki düğmeler LED’i yakar.', 'An ESP32 serves its own web page; the buttons on it switch the LED.') : pick(language, 'ESP32 bir MQTT konusuna abone olur ve gelen iletiyle LED’i yakar.', 'An ESP32 subscribes to an MQTT topic and switches the LED with every message.'),
    parts: LAMP_PARTS,
    nets: LAMP_NETS,
    sketches: { A1: circuit === 'web' ? webSketch(language) : mqttSketch(language) },
    analysis: 'interactive',
  };
}
