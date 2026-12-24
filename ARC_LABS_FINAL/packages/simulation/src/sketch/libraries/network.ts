/** Ağ kitaplıkları: WiFi, WebServer, ESPAsyncWebServer, HTTPClient, PubSubClient. Ağın kendisi `network.ts`tedir. */

import { boardOf } from '../board.ts';
import type { Repeater } from '../board.ts';
import { Connection, decodeUrl, parseQuery, rawRequest, VirtualNetwork } from '../network.ts';
import type { WebRequest } from '../network.ts';
import type { BoardProfile } from '../profiles.ts';
import { after, Pending } from '../runtime.ts';
import type { Native, SketchLibrary } from '../runtime.ts';
import type { Machine } from '../vm.ts';

const netOf = (vm: Machine): VirtualNetwork => VirtualNetwork.of(boardOf(vm));
/** Yerli işlevin verdiği null, programda 0 olarak durur. */
const nothing = (value: unknown): boolean => value === null || value === undefined || value === 0;
/** Geri alınamayacak ağ işi. */
const act = (work: (network: VirtualNetwork, args: any[]) => unknown): Native => (vm, args) => boardOf(vm).commit(() => work(netOf(vm), args));

/** İşlenmekte olan istek (WebServer, AsyncWebServer). */
interface Exchange {
  request: WebRequest;
  path: string;
  args: [string, string][];
  headers: string[];
  location: string | undefined;
  answered: boolean;
}

function exchangeFor(request: WebRequest): Exchange {
  const at = request.path.indexOf('?');
  const query = at < 0 ? '' : request.path.slice(at + 1);
  const body = request.body ?? '';
  const form = body !== '' && (request.type ?? '').includes('urlencoded');
  return {
    request,
    path: decodeUrl(at < 0 ? request.path : request.path.slice(0, at)),
    args: [...parseQuery(query), ...(form ? parseQuery(body) : []), ...(body !== '' && !form ? ([['plain', body]] as [string, string][]) : [])],
    headers: [],
    location: undefined,
    answered: false,
  };
}

const NATIVES: Readonly<Record<string, Native>> = {
  __wifiJoin: act((network, [ssid]) => network.join(ssid)),
  __wifiLeave: act((network) => network.leave()),
  __wifiStatus: (vm) => netOf(vm).status(),
  __wifiIp: (vm) => (netOf(vm).connected() ? netOf(vm).ip() : '0.0.0.0'),
  __wifiName: (vm) => netOf(vm).name(),
  __wifiPoint: act((network, [ssid]) => network.openAccessPoint(ssid)),
  __netServe: act((network, [port]) => network.serve(port)),
  __netClose: act((network, [port]) => network.close(port)),

  /* Ham bağlantı (WiFiServer, WiFiClient) */
  __netAccept: act((network) => {
    const request = network.next();
    if (request === null) return null;
    const connection = new Connection(request);
    connection.input = rawRequest(request, network.ip());
    return connection;
  }),
  __netDial: act((network, [host, port]) => (network.connected() ? new Connection(null, String(host), Number(port)) : null)),
  __netAvailable: (vm, [connection]) => {
    if (!(connection instanceof Connection)) return 0;
    return connection.readyAt > vm.time ? 0 : connection.input.length;
  },
  __netRead: (vm, [connection]) => {
    if (!(connection instanceof Connection) || connection.readyAt > vm.time || connection.input === '') return -1;
    return boardOf(vm).commit(() => {
      const byte = connection.input.charCodeAt(0) & 0xff;
      connection.input = connection.input.slice(1);
      return byte;
    });
  },
  __netPeek: (vm, [connection]) => (connection instanceof Connection && connection.readyAt <= vm.time && connection.input !== '' ? connection.input.charCodeAt(0) & 0xff : -1),
  __netWrite: act((network, [connection, text]) => {
    if (!(connection instanceof Connection) || !connection.open) return 0;
    connection.output += text;
    network.pump(connection);
    return text.length;
  }),
  __netOpen: (_vm, [connection]) => (connection instanceof Connection && (connection.open || connection.input !== '') ? 1 : 0),
  __netStop: act((network, [connection]) => (connection instanceof Connection ? network.finish(connection) : 0)),

  /* İstek ve yanıt (WebServer) */
  __webNext: act((network) => {
    const request = network.next();
    return request === null ? null : exchangeFor(request);
  }),
  __webGiven: (_vm, [exchange]) => (nothing(exchange) ? 0 : 1),
  __webPath: (_vm, [exchange]) => (exchange as Exchange).path,
  __webMethod: (_vm, [exchange]) => ({ GET: 1, POST: 2, DELETE: 4, PUT: 8, PATCH: 16 })[(exchange as Exchange).request.method] ?? 1,
  __webCount: (_vm, [exchange]) => (exchange as Exchange).args.length,
  __webName: (_vm, [exchange, index]) => (exchange as Exchange).args[index]?.[0] ?? '',
  __webValue: (_vm, [exchange, index]) => (exchange as Exchange).args[index]?.[1] ?? '',
  __webFind: (_vm, [exchange, name]) => (exchange as Exchange).args.findIndex((entry) => entry[0] === name),
  __webHeader: act((_network, [exchange, name, value]) => {
    if (String(name).toLowerCase() === 'location') (exchange as Exchange).location = value;
    return 0;
  }),
  __webSend: act((network, [exchange, status, type, body]) => {
    const own = exchange as Exchange;
    if (own.answered) return 0;
    own.answered = true;
    return network.reply({ id: own.request.id, status, type: type === '' ? 'text/plain' : type, body, ...(own.location === undefined ? {} : { location: own.location }) });
  }),
  __webAnswered: (_vm, [exchange]) => ((exchange as Exchange).answered ? 1 : 0),
  /** Eşzamansız sunucu: istekleri program ne yaparsa yapsın, kesme gibi araya girerek işler. */
  __webPoll: (vm, [run]) => {
    const board = boardOf(vm);
    return board.commit(() => {
      const repeater: Repeater = { period: 10e9, active: true };
      board.holdInterrupts(1);
      board.every(repeater, (at) => {
        if (netOf(vm).waiting > 0) board.invoke(run, [], at);
      });
      return 0;
    });
  },

  /* Dışarıya istek (HTTPClient) */
  __httpSend: (vm, [method, url, body]) => {
    const network = netOf(vm);
    return after(
      boardOf(vm).commit(() => network.fetch(method, url, body)),
      (answer) => new Pending({ until: vm.time + network.roundTrip }, () => answer ?? null),
    );
  },
  __httpStatus: (_vm, [answer]) => (nothing(answer) ? -1 : (answer as { status: number }).status),
  __httpBody: (_vm, [answer]) => (nothing(answer) ? '' : (answer as { body: string }).body),

  /* MQTT */
  __mqttConnect: act((network, [client, host]) => network.connectBroker(client, host)),
  __mqttConnected: (vm) => (netOf(vm).brokerConnected() ? 1 : 0),
  __mqttLeave: act((network) => network.disconnectBroker()),
  __mqttSubscribe: act((network, [topic]) => network.subscribe(topic)),
  __mqttUnsubscribe: act((network, [topic]) => network.unsubscribe(topic)),
  __mqttPublish: act((network, [topic, text]) => network.publish(topic, text)),
  __mqttLetter: act((network) => network.letter()),
  __mqttGiven: (_vm, [letter]) => (nothing(letter) ? 0 : 1),
  __mqttTopic: (_vm, [letter]) => (letter as { topic: string }).topic,
  __mqttText: (_vm, [letter]) => (letter as { text: string }).text,
};

const BASE = `
void __wifiJoin(const String& ssid);
bool __wifiLeave();
int __wifiStatus();
String __wifiIp();
String __wifiName();
bool __wifiPoint(const String& ssid);
void __netServe(int port);
void __netClose(int port);
handle __netAccept();
handle __netDial(const String& host, int port);
int __netAvailable(handle connection);
int __netRead(handle connection);
int __netPeek(handle connection);
int __netWrite(handle connection, const String& text);
bool __netOpen(handle connection);
void __netStop(handle connection);
handle __webNext();
bool __webGiven(handle exchange);
String __webPath(handle exchange);
int __webMethod(handle exchange);
int __webCount(handle exchange);
String __webName(handle exchange, int index);
String __webValue(handle exchange, int index);
int __webFind(handle exchange, const String& name);
void __webHeader(handle exchange, const String& name, const String& value);
void __webSend(handle exchange, int status, const String& type, const String& body);
bool __webAnswered(handle exchange);
void __webPoll(void (*run)());
handle __httpSend(const String& method, const String& url, const String& body);
int __httpStatus(handle answer);
String __httpBody(handle answer);
bool __mqttConnect(const String& client, const String& host);
bool __mqttConnected();
void __mqttLeave();
bool __mqttSubscribe(const String& topic);
bool __mqttUnsubscribe(const String& topic);
bool __mqttPublish(const String& topic, const String& text);
handle __mqttLetter();
bool __mqttGiven(handle letter);
String __mqttTopic(handle letter);
String __mqttText(handle letter);

enum HTTPMethod { HTTP_ANY = 0, HTTP_GET = 1, HTTP_POST = 2, HTTP_DELETE = 4, HTTP_PUT = 8, HTTP_PATCH = 16 };

class WiFiClient : public Stream {
public:
  handle __link;
  bool __linked;
  WiFiClient() { __linked = false; }
  void __take(handle link) { __link = link; __linked = __webGiven(link); }
  int connect(const char* host, uint16_t port) { __take(__netDial(host, port)); return __linked; }
  int connect(const String& host, uint16_t port) { __take(__netDial(host, port)); return __linked; }
  uint8_t connected() { return __linked && __netOpen(__link); }
  int available() { return __linked ? __netAvailable(__link) : 0; }
  int read() { return __linked ? __netRead(__link) : -1; }
  int peek() { return __linked ? __netPeek(__link) : -1; }
  size_t write(uint8_t value) { return __put(String((char)value)); }
  size_t __put(const String& text) { return __linked ? __netWrite(__link, text) : 0; }
  void stop() { if (__linked) __netStop(__link); __linked = false; }
  void setInsecure() {}
  void setNoDelay(bool on) {}
  operator bool() { return __linked && __netOpen(__link); }
};
typedef WiFiClient WiFiClientSecure;

class WiFiServer {
public:
  int __port;
  WiFiServer(int port = 80) { __port = port; }
  void begin(int port = 0) { if (port > 0) __port = port; __netServe(__port); }
  void end() { __netClose(__port); }
  void close() { __netClose(__port); }
  void setNoDelay(bool on) {}
  WiFiClient available() { WiFiClient client; client.__take(__netAccept()); return client; }
  WiFiClient accept() { return available(); }
};
`;

const NETWORK_BASE: SketchLibrary = { headers: ['notreda_network.h'], source: BASE, natives: NATIVES };

const WIFI: SketchLibrary = {
  headers: ['WiFi.h', 'ESP8266WiFi.h', 'WiFiClient.h', 'WiFiServer.h', 'WiFiAP.h', 'WiFiClientSecure.h', 'WiFiClientSecureBearSSL.h', 'WiFiMulti.h', 'AsyncTCP.h', 'ESPAsyncTCP.h'],
  source: `
#include <notreda_network.h>
#define WL_IDLE_STATUS 0
#define WL_NO_SSID_AVAIL 1
#define WL_SCAN_COMPLETED 2
#define WL_CONNECTED 3
#define WL_CONNECT_FAILED 4
#define WL_CONNECTION_LOST 5
#define WL_DISCONNECTED 6
#define WIFI_OFF 0
#define WIFI_STA 1
#define WIFI_AP 2
#define WIFI_AP_STA 3
#define WIFI_MODE_STA 1
#define WIFI_MODE_AP 2
class WiFiClass {
public:
  void begin(const char* ssid, const char* password = "") { __wifiJoin(ssid); }
  void begin(const String& ssid, const String& password) { __wifiJoin(ssid); }
  int status() { return __wifiStatus(); }
  bool isConnected() { return __wifiStatus() == WL_CONNECTED; }
  int waitForConnectResult(unsigned long ms = 60000) {
    unsigned long start = millis();
    while (__wifiStatus() == WL_DISCONNECTED && millis() - start < ms) delay(50);
    return __wifiStatus();
  }
  void mode(int kind) {}
  bool disconnect(bool off = false) { return __wifiLeave(); }
  bool reconnect() { __wifiJoin(__wifiName()); return true; }
  void setAutoReconnect(bool on) {}
  void setAutoConnect(bool on) {}
  void persistent(bool on) {}
  void setSleep(bool on) {}
  void setHostname(const char* name) {}
  void hostname(const char* name) {}
  IPAddress localIP() { IPAddress ip; ip.__parse(__wifiIp()); return ip; }
  IPAddress gatewayIP() { return IPAddress(192, 168, 1, 1); }
  IPAddress subnetMask() { return IPAddress(255, 255, 255, 0); }
  IPAddress dnsIP() { return IPAddress(192, 168, 1, 1); }
  String SSID() { return __wifiName(); }
  String SSID(int index) { return index == 0 ? "ArcLabs" : index == 1 ? "Ev_Internet" : "Okul_WiFi"; }
  long RSSI() { return __wifiStatus() == WL_CONNECTED ? -52 : 0; }
  long RSSI(int index) { return -48 - 11 * index; }
  int channel(int index = 0) { return 6; }
  int scanNetworks() { delay(2000); return 3; }
  void scanDelete() {}
  String macAddress() { return "A4:CF:12:D3:E4:F5"; }
  bool config(IPAddress ip, IPAddress gateway, IPAddress subnet) { return true; }
  bool softAP(const char* ssid, const char* password = "") { return __wifiPoint(ssid); }
  bool softAP(const String& ssid, const String& password) { return __wifiPoint(ssid); }
  bool softAPConfig(IPAddress ip, IPAddress gateway, IPAddress subnet) { return true; }
  bool softAPdisconnect(bool off = false) { return __wifiPoint(""); }
  IPAddress softAPIP() { return IPAddress(192, 168, 4, 1); }
  int softAPgetStationNum() { return 1; }
};
WiFiClass WiFi;
class WiFiMulti {
public:
  void addAP(const char* ssid, const char* password = "") { __name = ssid; }
  int run() { if (__wifiStatus() == WL_IDLE_STATUS) WiFi.begin(__name, ""); return WiFi.waitForConnectResult(5000); }
  String __name;
};
typedef WiFiMulti ESP8266WiFiMulti;
`,
};

/** Bir sunucuya tanımlanabilen en çok yol. */
const ROUTES = 24;

const WEB_SERVER: SketchLibrary = {
  headers: ['WebServer.h', 'ESP8266WebServer.h'],
  source: `
#include <WiFi.h>
class WebServer {
public:
  int __port;
  int __count;
  String __path[${ROUTES}];
  int __method[${ROUTES}];
  void (*__handler[${ROUTES}])();
  void (*__missing)();
  handle __now;
  bool __busy;
  WebServer(int port = 80) { __port = port; __count = 0; __missing = NULL; __busy = false; }
  void on(const String& path, void (*handler)()) { on(path, HTTP_ANY, handler); }
  void on(const String& path, int method, void (*handler)()) {
    if (__count >= ${ROUTES}) return;
    __path[__count] = path;
    __method[__count] = method;
    __handler[__count++] = handler;
  }
  void onNotFound(void (*handler)()) { __missing = handler; }
  void begin() { __netServe(__port); }
  void begin(int port) { __port = port; __netServe(port); }
  void stop() { __netClose(__port); }
  void close() { __netClose(__port); }
  void enableCORS(bool on = true) {}
  void handleClient() {
    handle next = __webNext();
    if (!__webGiven(next)) return;
    __now = next;
    __busy = true;
    String path = __webPath(__now);
    int kind = __webMethod(__now);
    bool found = false;
    for (int i = 0; i < __count && !found; i++) {
      if (__path[i] == path && (__method[i] == HTTP_ANY || __method[i] == kind)) { found = true; __handler[i](); }
    }
    if (!found) {
      if (__missing != NULL) __missing();
      else send(404, "text/plain", "Not found: " + path);
    }
    if (!__webAnswered(__now)) send(200, "text/plain", "");
    __busy = false;
  }
  String uri() { return __busy ? __webPath(__now) : String(""); }
  int method() { return __busy ? __webMethod(__now) : 0; }
  int args() { return __busy ? __webCount(__now) : 0; }
  String argName(int index) { return __webName(__now, index); }
  String arg(int index) { return __webValue(__now, index); }
  String arg(const String& name) { int at = __busy ? __webFind(__now, name) : -1; return at < 0 ? String("") : __webValue(__now, at); }
  String arg(const char* name) { return arg(String(name)); }
  bool hasArg(const String& name) { return __busy && __webFind(__now, name) >= 0; }
  void sendHeader(const String& name, const String& value, bool first = false) { __webHeader(__now, name, value); }
  void send(int status, const char* type = "", const String& body = "") { __webSend(__now, status, type, body); }
  void send(int status, const String& type, const String& body) { __webSend(__now, status, type, body); }
  void send_P(int status, const char* type, const char* body) { __webSend(__now, status, type, String(body)); }
};
typedef WebServer ESP8266WebServer;
`,
};

const ASYNC_SERVER: SketchLibrary = {
  headers: ['ESPAsyncWebServer.h', 'ESPAsyncWebSrv.h'],
  source: `
#include <WiFi.h>
class AsyncWebParameter {
public:
  String __name;
  String __value;
  const String& name() { return __name; }
  const String& value() { return __value; }
};
class AsyncWebServerRequest {
public:
  handle __now;
  AsyncWebParameter __found;
  String url() { return __webPath(__now); }
  int method() { return __webMethod(__now); }
  int params() { return __webCount(__now); }
  int args() { return __webCount(__now); }
  bool hasParam(const String& name, bool post = false) { return __webFind(__now, name) >= 0; }
  bool hasArg(const char* name) { return __webFind(__now, name) >= 0; }
  AsyncWebParameter* getParam(const String& name, bool post = false) { return getParam(__webFind(__now, name)); }
  AsyncWebParameter* getParam(int index) {
    if (index < 0) return NULL;
    __found.__name = __webName(__now, index);
    __found.__value = __webValue(__now, index);
    return &__found;
  }
  String arg(const String& name) { int at = __webFind(__now, name); return at < 0 ? String("") : __webValue(__now, at); }
  void send(int status) { __webSend(__now, status, "text/plain", ""); }
  void send(int status, const char* type, const String& body) { __webSend(__now, status, type, body); }
  void send(int status, const char* type, const char* body, String (*processor)(const String&)) { __webSend(__now, status, type, __fill(String(body), processor)); }
  void send_P(int status, const char* type, const char* body) { __webSend(__now, status, type, String(body)); }
  void send_P(int status, const char* type, const char* body, String (*processor)(const String&)) { send(status, type, body, processor); }
  void redirect(const char* url) { __webHeader(__now, "Location", url); __webSend(__now, 302, "text/plain", ""); }
  void redirect(const String& url) { __webHeader(__now, "Location", url); __webSend(__now, 302, "text/plain", ""); }
  String __fill(const String& text, String (*processor)(const String&)) {
    String result = "";
    int at = 0;
    while (true) {
      int start = text.indexOf('%', at);
      int end = start < 0 ? -1 : text.indexOf('%', start + 1);
      if (end < 0) return result + text.substring(at);
      String name = text.substring(start + 1, end);
      bool word = name.length() > 0 && name.length() < 32;
      for (unsigned int i = 0; i < name.length() && word; i++) word = isAlphaNumeric(name[i]) || name[i] == '_';
      if (word) { result += text.substring(at, start) + processor(name); at = end + 1; }
      else { result += text.substring(at, start + 1); at = start + 1; }
    }
  }
};
int __asyncCount = 0;
String __asyncPath[${ROUTES}];
int __asyncMethod[${ROUTES}];
void (*__asyncHandler[${ROUTES}])(AsyncWebServerRequest*);
void (*__asyncMissing)(AsyncWebServerRequest*) = NULL;
AsyncWebServerRequest __asyncRequest;
void __asyncServe() {
  handle next = __webNext();
  if (!__webGiven(next)) return;
  __asyncRequest.__now = next;
  String path = __asyncRequest.url();
  int kind = __asyncRequest.method();
  for (int i = 0; i < __asyncCount; i++) {
    if (__asyncPath[i] == path && (__asyncMethod[i] == HTTP_ANY || __asyncMethod[i] == kind)) { __asyncHandler[i](&__asyncRequest); return; }
  }
  if (__asyncMissing != NULL) __asyncMissing(&__asyncRequest);
  else __asyncRequest.send(404, "text/plain", "Not found: " + path);
}
class AsyncWebServer {
public:
  int __port;
  AsyncWebServer(int port) { __port = port; }
  void on(const char* path, int method, void (*handler)(AsyncWebServerRequest*)) {
    if (__asyncCount >= ${ROUTES}) return;
    __asyncPath[__asyncCount] = path;
    __asyncMethod[__asyncCount] = method;
    __asyncHandler[__asyncCount++] = handler;
  }
  void on(const char* path, void (*handler)(AsyncWebServerRequest*)) { on(path, HTTP_ANY, handler); }
  void onNotFound(void (*handler)(AsyncWebServerRequest*)) { __asyncMissing = handler; }
  void begin() { __netServe(__port); __webPoll(__asyncServe); }
  void end() { __netClose(__port); }
};
`,
};

const HTTP_CLIENT: SketchLibrary = {
  headers: ['HTTPClient.h', 'ESP8266HTTPClient.h'],
  source: `
#include <WiFi.h>
#define HTTP_CODE_OK 200
#define HTTP_CODE_CREATED 201
#define HTTP_CODE_MOVED_PERMANENTLY 301
#define HTTP_CODE_NOT_FOUND 404
#define HTTPC_ERROR_CONNECTION_REFUSED (-1)
class HTTPClient {
public:
  String __url;
  handle __answer;
  bool __asked;
  HTTPClient() { __asked = false; }
  bool begin(const String& url) { __url = url; __asked = false; return true; }
  bool begin(WiFiClient& client, const String& url) { return begin(url); }
  bool begin(const String& host, int port, const String& path = "/") { return begin("http://" + host + path); }
  void addHeader(const String& name, const String& value) {}
  void setTimeout(int ms) {}
  void setReuse(bool on) {}
  void setFollowRedirects(int mode) {}
  void setAuthorization(const char* user, const char* password) {}
  int sendRequest(const char* method, const String& body = "") { __answer = __httpSend(method, __url, body); __asked = true; return __httpStatus(__answer); }
  int GET() { return sendRequest("GET"); }
  int POST(const String& body) { return sendRequest("POST", body); }
  int PUT(const String& body) { return sendRequest("PUT", body); }
  int PATCH(const String& body) { return sendRequest("PATCH", body); }
  int DELETE() { return sendRequest("DELETE"); }
  String getString() { return __asked ? __httpBody(__answer) : String(""); }
  int getSize() { return getString().length(); }
  void end() { __asked = false; }
  String errorToString(int code) { return code == -1 ? "connection refused" : "HTTP " + String(code); }
};
`,
};

const MQTT: SketchLibrary = {
  headers: ['PubSubClient.h'],
  source: `
#include <WiFi.h>
class PubSubClient {
public:
  String __host;
  void (*__callback)(char*, uint8_t*, unsigned int);
  char __topic[128];
  uint8_t __payload[513];
  PubSubClient() { __callback = NULL; }
  PubSubClient(WiFiClient& client) { __callback = NULL; }
  void setServer(const char* host, int port) { __host = host; }
  void setCallback(void (*callback)(char*, uint8_t*, unsigned int)) { __callback = callback; }
  void setClient(WiFiClient& client) {}
  void setBufferSize(int size) {}
  void setKeepAlive(int seconds) {}
  bool connect(const char* id) { delay(150); return __mqttConnect(id, __host); }
  bool connect(const char* id, const char* user, const char* password) { return connect(id); }
  void disconnect() { __mqttLeave(); }
  bool connected() { return __mqttConnected(); }
  int state() { return __mqttConnected() ? 0 : -1; }
  bool subscribe(const char* topic, int qos = 0) { return __mqttSubscribe(topic); }
  bool unsubscribe(const char* topic) { return __mqttUnsubscribe(topic); }
  bool publish(const char* topic, const char* text) { return __mqttPublish(topic, text); }
  bool publish(const char* topic, const char* text, bool retained) { return __mqttPublish(topic, text); }
  bool loop() {
    handle letter = __mqttLetter();
    if (__mqttGiven(letter) && __callback != NULL) {
      String topic = __mqttTopic(letter);
      topic.toCharArray(__topic, 128);
      String text = __mqttText(letter);
      unsigned int length = text.length() > 512 ? 512 : text.length();
      for (unsigned int i = 0; i < length; i++) __payload[i] = text[i];
      __payload[length] = 0;
      __callback(__topic, __payload, length);
    }
    return __mqttConnected();
  }
};
`,
};

/** WiFi olan kartlar: ESP32, ESP8266 ve Pico W. */
const hasRadio = (profile: BoardProfile): boolean => profile.family.defines.ESP32 !== undefined || profile.family.defines.ESP8266 !== undefined || /pico-w/.test(profile.id);

export const networkLibraries = (profile: BoardProfile): SketchLibrary[] => (hasRadio(profile) ? [NETWORK_BASE, WIFI, WEB_SERVER, ASYNC_SERVER, HTTP_CLIENT, MQTT] : []);
