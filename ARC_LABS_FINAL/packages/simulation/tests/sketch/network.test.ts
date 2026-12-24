/** Sanal ağ: web sunucuları, dışarıya istekler ve MQTT; ESP32, ESP8266 ve Pico W'nin yaygın örnekleri. */
import { describe, expect, it } from 'vitest';
import { checkBoardSketch } from '../../src/sketch/editor.ts';
import { decodeUrl, parseReply, topicMatches, type Airwaves, type NetworkReport, type WebRequest } from '../../src/sketch/network.ts';
import { bench } from '../helpers/bench.ts';

interface Event {
  time: number;
  request?: WebRequest;
  air?: Airwaves;
}

/** Programı çalıştırır, verilen anlarda istekleri iletir; ağın son hâlini ve seri çıkışı verir. */
function online(sketch: string, until: number, events: readonly Event[] = [], model = 'esp32') {
  const pins: Record<string, string> = model === 'esp8266' ? { gnd: '0', d4: 'led' } : model === 'esp32' ? { gnd: '0', gpio2: 'led' } : { gnd: '0', gp15: 'led' };
  const run = bench({ U1: [model, pins, { sketch }], R1: ['resistor', { a: 'led', b: '0' }, { resistance: 1000 }] }).tran(until, {
    timeStep: 1e-3,
    events: events.map(({ time, request, air }) => ({ time, componentId: 'U1', state: { ...(request ? { webRequest: `${JSON.stringify(request)}\n` } : {}), ...(air ? { airwaves: JSON.stringify(air) } : {}) } })),
  });
  const state = run.output.snapshot?.components.U1?.state as Record<string, unknown>;
  expect(state.programError ?? '').toBe('');
  return { run, serial: String(state.serialOutput ?? ''), network: JSON.parse(String(state.network)) as NetworkReport };
}
const get = (id: number, path: string, more: Partial<WebRequest> = {}): WebRequest => ({ id, method: 'GET', path, ...more });

const CONNECT = `
  Serial.begin(115200);
  WiFi.begin("ArcLabs", "12345678");
  while (WiFi.status() != WL_CONNECTED) { delay(100); Serial.print("."); }
  Serial.println();
  Serial.println(WiFi.localIP());`;

describe('sanal WiFi', () => {
  it('WebServer: yollar, parametreler, bulunamayan sayfa ve bacak denetimi', () => {
    const sketch = `#include <WiFi.h>
#include <WebServer.h>
WebServer server(80);
int parlaklik = 0;
void anasayfa() { server.send(200, "text/html", "<h1>Merhaba</h1>"); }
void setup() {${CONNECT}
  pinMode(2, OUTPUT);
  server.on("/", anasayfa);
  server.on("/led", HTTP_GET, []() {
    digitalWrite(2, server.arg("on") == "1");
    server.send(200, "text/plain", server.arg("on") == "1" ? "ACIK" : "KAPALI");
  });
  server.on("/ayar", HTTP_POST, []() { parlaklik = server.arg("p").toInt(); server.sendHeader("Location", "/"); server.send(303); });
  server.begin();
}
void loop() { server.handleClient(); }`;
    const { run, serial, network } = online(sketch, 2.5, [
      { time: 1.6, request: get(1, '/') },
      { time: 1.8, request: get(2, '/led?on=1') },
      { time: 2.0, request: get(3, '/yok') },
      { time: 2.2, request: get(4, '/ayar', { method: 'POST', body: 'p=42', type: 'application/x-www-form-urlencoded' }) },
    ]);
    expect(serial).toMatch(/^\.{10,13}\r\n192\.168\.1\.42\r\n/);
    expect(network).toMatchObject({ connected: true, ip: '192.168.1.42', mode: 'station', ssid: 'ArcLabs', ports: [80] });
    expect(network.replies.map((reply) => [reply.id, reply.status, reply.body])).toEqual([[1, 200, '<h1>Merhaba</h1>'], [2, 200, 'ACIK'], [3, 404, 'Not found: /yok'], [4, 303, '']]);
    expect(network.replies[3]?.location).toBe('/');
    expect(network.replies[0]?.type).toBe('text/html');
    expect(run.at('v(led)', 1.7)).toBeLessThan(0.1);
    expect(run.at('v(led)', 2.4)).toBeGreaterThan(3);
  });

  it('ham WiFiServer örneği (yazdırarak yanıt) ve kartın kendi ağı', () => {
    const sketch = `#include <WiFi.h>
WiFiServer server(80);
String header;
void setup() { Serial.begin(115200); WiFi.softAP("Kartim", "12345678"); Serial.println(WiFi.softAPIP()); server.begin(); pinMode(2, OUTPUT); }
void loop() {
  WiFiClient client = server.available();
  if (client) {
    String currentLine = "";
    while (client.connected()) {
      if (client.available()) {
        char c = client.read();
        header += c;
        if (c == '\\n') {
          if (currentLine.length() == 0) {
            client.println("HTTP/1.1 200 OK");
            client.println("Content-type:text/html");
            client.println("Connection: close");
            client.println();
            if (header.indexOf("GET /on") >= 0) digitalWrite(2, HIGH);
            client.println("<p>" + String(digitalRead(2)) + "</p>");
            client.println();
            break;
          } else currentLine = "";
        } else if (c != '\\r') currentLine += c;
      }
    }
    header = "";
    client.stop();
  }
}`;
    const { serial, network } = online(sketch, 0.8, [{ time: 0.2, request: get(1, '/') }, { time: 0.5, request: get(2, '/on') }]);
    expect(serial).toBe('192.168.4.1\r\n');
    expect(network).toMatchObject({ mode: 'access-point', apIp: '192.168.4.1', ip: null, connected: false });
    expect(network.replies.map((reply) => [reply.status, reply.type, reply.body.trim()])).toEqual([[200, 'text/html', '<p>0</p>'], [200, 'text/html', '<p>1</p>']]);
  });

  it('ESPAsyncWebServer: program beklerken de yanıt verir, sayfadaki yer tutucuları doldurur', () => {
    const sketch = `#include <WiFi.h>
#include <ESPAsyncWebServer.h>
AsyncWebServer server(80);
int sayi = 7;
const char sayfa[] PROGMEM = R"rawliteral(<style>p{width:50%;}</style><b>%SICAKLIK%</b>)rawliteral";
String doldur(const String& ad) { if (ad == "SICAKLIK") return String(sayi); return String(); }
void setup() {${CONNECT}
  server.on("/", HTTP_GET, [](AsyncWebServerRequest *request) { request->send_P(200, "text/html", sayfa, doldur); });
  server.on("/ekle", HTTP_GET, [](AsyncWebServerRequest *request) {
    if (request->hasParam("n")) sayi += request->getParam("n")->value().toInt();
    request->send(200, "text/plain", String(sayi));
  });
  server.begin();
}
void loop() { delay(1000); }`;
    expect(checkBoardSketch('esp32', sketch)).toEqual([]);
    const { network } = online(sketch, 2.2, [{ time: 1.6, request: get(1, '/') }, { time: 1.8, request: get(2, '/ekle?n=5') }]);
    expect(network.replies.map((reply) => reply.body)).toEqual(['<style>p{width:50%;}</style><b>7</b>', '12']);
  });

  it('HTTPClient: ThingSpeak alanları toplanır, bilinmeyen adres −1 verir, kullanıcının sitesi yanıtlar', () => {
    const sketch = `#include <WiFi.h>
#include <HTTPClient.h>
void setup() {${CONNECT}
  HTTPClient http;
  http.begin("http://api.thingspeak.com/update?api_key=ABC&field1=" + String(21.5) + "&field2=40");
  Serial.println(http.GET());
  Serial.println(http.getString());
  http.end();
  http.begin("http://sensor.yok/");
  Serial.println(http.GET());
  http.end();
  http.begin("https://benim.site/durum");
  http.addHeader("Content-Type", "application/json");
  Serial.println(http.POST("{\\"a\\":1}"));
  Serial.println(http.getString());
}
void loop() {}`;
    const { serial, network } = online(sketch, 2.2, [{ time: 0.01, air: { online: true, answers: [{ url: 'https://benim.site', body: '{"durum":"iyi"}' }] } }]);
    expect(serial.split('\r\n').slice(1)).toEqual(['192.168.1.42', '200', '1', '-1', '200', '{"durum":"iyi"}', '']);
    expect(network.points.map((point) => point.fields)).toEqual([{ field1: 21.5, field2: 40 }]);
  });

  it('ESP8266: aynı kitaplıklar; yönlendirici kapanınca bağlantı kopar', () => {
    const sketch = `#include <ESP8266WiFi.h>
#include <ESP8266WebServer.h>
ESP8266WebServer server(80);
void setup() {${CONNECT}
  server.on("/", []() { server.send(200, "text/plain", "8266"); });
  server.begin();
}
void loop() { server.handleClient(); }`;
    const { network } = online(sketch, 2.2, [{ time: 1.6, request: get(1, '/') }, { time: 1.9, air: { online: false } }, { time: 2.0, request: get(2, '/') }], 'esp8266');
    expect(network.replies.map((reply) => [reply.status, reply.body])).toEqual([[200, '8266'], [0, 'no-network']]);
    expect(network.connected).toBe(false);
    expect(network.log.at(-2)?.event).toBe('lost');
  });

  it('MQTT: yayımlar, abone olur ve gelen iletiyi geri çağrıya verir', () => {
    const sketch = `#include <WiFi.h>
#include <PubSubClient.h>
WiFiClient hat;
PubSubClient mqtt(hat);
void geldi(char* konu, byte* veri, unsigned int uzunluk) {
  Serial.print(konu); Serial.print("=");
  for (unsigned int i = 0; i < uzunluk; i++) Serial.print((char)veri[i]);
  Serial.println();
}
void setup() {${CONNECT}
  mqtt.setServer("broker.hivemq.com", 1883);
  mqtt.setCallback(geldi);
}
void loop() {
  if (!mqtt.connected()) { if (mqtt.connect("kart1")) { mqtt.subscribe("ev/+/lamba"); mqtt.publish("ev/salon/sicaklik", "21.5"); } }
  mqtt.loop();
  delay(20);
}`;
    const { serial, network } = online(sketch, 2.4, [{ time: 1.9, air: { online: true, publish: { topic: 'ev/salon/lamba', text: 'AC' } } }, { time: 2.1, air: { online: true, publish: { topic: 'baska/konu', text: 'x' } } }]);
    expect(serial.split('\r\n').slice(2)).toEqual(['ev/salon/lamba=AC', '']);
    expect(network.mqtt).toEqual({ connected: true, topics: ['ev/+/lamba'] });
    expect(network.log.some((line) => line.event === 'publish' && line.text === 'ev/salon/sicaklik: 21.5')).toBe(true);
  });

  it('WiFi olmayan kartta başlık bulunamaz ve nedeni söylenir', () => {
    const [problem] = checkBoardSketch('arduino-uno', '#include <WiFi.h>\nvoid setup(){}\nvoid loop(){}');
    expect(problem?.message).toMatch(/WiFi/);
    expect(checkBoardSketch('raspberry-pi-pico-w', '#include <WiFi.h>\nvoid setup(){WiFi.begin("a","b");}\nvoid loop(){}')).toEqual([]);
  });

  it('yardımcılar: ham yanıt, adres çözme, konu süzgeci', () => {
    expect(parseReply(3, 'HTTP/1.1 302 Found\r\nLocation: /x\r\nContent-Type: text/html\r\n\r\ngövde')).toEqual({ id: 3, status: 302, type: 'text/html', body: 'gövde', location: '/x' });
    expect(parseReply(4, 'yalnız metin')).toMatchObject({ status: 200, body: 'yalnız metin' });
    expect(decodeUrl('a%20b+c%C5%9F')).toBe('a b c\u00c5\u009f');
    expect(topicMatches('ev/#', 'ev/a/b')).toBe(true);
    expect(topicMatches('ev/+/b', 'ev/a/c')).toBe(false);
    expect(topicMatches('ev/+', 'ev/a/c')).toBe(false);
  });
});
