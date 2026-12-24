/** Sanal ağın (sketch/network.ts) MicroPython modülleri: network, socket, requests ve umqtt.simple. */

import { Connection, rawRequest, VirtualNetwork } from '../sketch/network.ts';
import type { Airwaves } from '../sketch/network.ts';
import { after, co, Pending } from '../sketch/runtime.ts';
import type { Wait } from '../sketch/runtime.ts';
import { bytesOf, encode } from './builtins.ts';
import { boardOf } from './hardware.ts';
import { functions, jsonOf, nativeClass, PLAIN_MODULES } from './modules.ts';
import { Bytes, Dict, List, Native, Obj, osError, raise, str, toInt, Tuple } from './objects.ts';
import type { Class, Value } from './objects.ts';
import type { PythonMachine } from './vm.ts';

const MS = 1e9;
const network = (vm: PythonMachine): VirtualNetwork => VirtualNetwork.of(boardOf(vm));
/** Ağ üzerindeki iş devrenin o anında yapılır. */
const act = (vm: PythonMachine, work: (net: VirtualNetwork) => unknown): unknown => boardOf(vm).commit(() => work(network(vm)) as Value);
const textOf = (vm: PythonMachine, value: Value): string => new Bytes(bytesOf(vm, value)).text;

const wlanClass = (): Class =>
  nativeClass('WLAN', (_, self, [mode = 0]) => void (self.native = { mode: toInt(mode), active: false, name: 'ESP-AP' }), {
    active: (vm, [self, on]) => {
      const state = self.native as { mode: number; active: boolean; name: string };
      if (on === undefined) return state.active;
      state.active = Boolean(on);
      if (state.mode === 1) return after(act(vm, (net) => net.openAccessPoint(state.active ? state.name : '')), () => state.active);
      return state.active ? true : after(act(vm, (net) => net.leave()), () => false);
    },
    connect: (vm, [self, name]) => {
      if (!(self.native as { active: boolean }).active) return raise('OSError', 'Wifi Internal State Error');
      return after(act(vm, (net) => net.join(textOf(vm, name))), () => null);
    },
    disconnect: (vm) => after(act(vm, (net) => net.leave()), () => null),
    isconnected: (vm) => network(vm).connected(),
    status: (vm, [, what]) => (what === 'rssi' ? -52 : { 0: 1000, 1: 201, 3: 1010, 6: 1001 }[network(vm).status()]),
    ifconfig: (vm, [self]) => {
      const mode = (self.native as { mode: number }).mode;
      const ip = mode === 1 ? '192.168.4.1' : network(vm).connected() ? network(vm).ip() : '0.0.0.0';
      return new Tuple([ip, '255.255.255.0', mode === 1 ? ip : '192.168.1.1', '192.168.1.1']);
    },
    config: (vm, [self, what], keywords) => {
      const state = self.native as { mode: number; active: boolean; name: string };
      const name = keywords.get('ssid') ?? keywords.get('essid');
      if (name !== undefined) {
        state.name = textOf(vm, name);
        if (state.mode === 1 && state.active) return after(act(vm, (net) => net.openAccessPoint(state.name)), () => null);
      }
      return what === 'mac' ? Bytes.of('\x28\xcd\xc1\x0a\x1b\x2c') : what === 'ssid' || what === 'essid' ? network(vm).name() : null;
    },
    scan: () => new List([['ArcLabs', -48], ['Ev_Internet', -63], ['Okul_WiFi', -78]].map(([name, power]) => new Tuple([encode(name as string), Bytes.of('\x02\0\0\0\0\x01'), 6, power, 3, false]))),
  });

/* ------------------------------ socket ------------------------------ */

interface Socket {
  port: number;
  connection: Connection | null;
  /** Yanıt beklerken en uzun süre (ps); null: süresiz. */
  timeout: number | null;
}

const socketClass = (): Class => {
  const made: Class = nativeClass('socket', (_, self) => void (self.native = { port: -1, connection: null, timeout: null } satisfies Socket), {
    setsockopt: () => null,
    setblocking: (_, [self, on]) => void ((self.native as Socket).timeout = on ? null : 0),
    settimeout: (_, [self, seconds]) => void ((self.native as Socket).timeout = seconds === null ? null : toInt(seconds) * 1000 * MS),
    bind: (_, [self, address]) => void ((self.native as Socket).port = toInt((address as Tuple).items[1])),
    listen: (vm, [self]) => after(act(vm, (net) => net.serve((self.native as Socket).port)), () => null),
    accept: (vm, [self]) =>
      co((function* (): Generator<Wait, Value, boolean> {
        const socket = self.native as Socket;
        const end = socket.timeout === null ? Number.POSITIVE_INFINITY : vm.time + socket.timeout;
        yield { until: vm.time };
        for (;;) {
          const request = network(vm).next();
          if (request !== null) {
            const client = new Obj(made);
            const connection = new Connection(request);
            connection.input = rawRequest(request, network(vm).ip());
            client.native = { port: -1, connection, timeout: null } satisfies Socket;
            return new Tuple([client, new Tuple(['192.168.1.7', 51234])]);
          }
          if (vm.time >= end) return osError(socket.timeout === 0 ? 11 : 110);
          yield { until: Math.min(end, vm.time + MS) };
        }
      })()),
    connect: (vm, [self, address]) => {
      const [host, port] = (address as Tuple).items;
      if (!network(vm).connected()) return osError(113);
      (self.native as Socket).connection = new Connection(null, str(host), toInt(port));
      return null;
    },
    recv: (vm, [self, count]) =>
      co((function* (): Generator<Wait, Value, boolean> {
        const { connection } = self.native as Socket;
        if (connection === null) return osError(107);
        yield { until: Math.max(vm.time, connection.readyAt) };
        const text = connection.input.slice(0, toInt(count));
        connection.input = connection.input.slice(text.length);
        return Bytes.of(text);
      })()),
    readline: (vm, [self]) =>
      co((function* (): Generator<Wait, Value, boolean> {
        const { connection } = self.native as Socket;
        if (connection === null) return osError(107);
        yield { until: Math.max(vm.time, connection.readyAt) };
        const at = connection.input.indexOf('\n');
        const text = at < 0 ? connection.input : connection.input.slice(0, at + 1);
        connection.input = connection.input.slice(text.length);
        return Bytes.of(text);
      })()),
    send: (vm, [self, data]) => {
      const { connection } = self.native as Socket;
      const text = textOf(vm, data);
      if (connection === null || !connection.open) return osError(104);
      return after(act(vm, (net) => {
        connection.output += text;
        net.pump(connection);
        return 0;
      }), () => text.length);
    },
    sendall: (vm, [self, data]) => after(vm.callNow(vm.getAttribute(self, 'send'), [data]), () => null),
    write: (vm, [self, data]) => vm.callNow(vm.getAttribute(self, 'send'), [data]),
    makefile: (_, [self]) => self,
    close: (vm, [self]) => {
      const { connection, port } = self.native as Socket;
      return after(act(vm, (net) => (connection !== null ? net.finish(connection) : port >= 0 ? net.close(port) : 0)), () => null);
    },
  });
  return made;
};

/* ------------------------------ requests ------------------------------ */

function requests(): Record<string, Value> {
  const Response = nativeClass('Response', (_, self, [status, body]) => {
    self.dict.set('status_code', status);
    self.dict.set('content', Bytes.of(body));
    self.dict.set('text', new TextDecoder().decode(Bytes.of(body).data));
    return null;
  }, { json: (_, [self]) => jsonOf(self.dict.get('text')), close: () => null });
  const send = (method: string) => (vm: PythonMachine, [url, given]: Value[], keywords: ReadonlyMap<string, Value>): unknown => {
    const json = keywords.get('json');
    const data = json !== undefined ? vm.callNow((PLAIN_MODULES.json as (vm: PythonMachine) => Record<string, Value>)(vm).dumps, [json]) : (keywords.get('data') ?? given ?? '');
    const sent = vm.time;
    return boardOf(vm).commit(() => {
      const net = network(vm);
      const answer = net.fetch(method, textOf(vm, url), data === null ? '' : textOf(vm, data));
      if (answer === null) return osError(net.connected() ? 111 : 113);
      return new Pending({ until: sent + net.roundTrip }, () => vm.callNow(Response, [answer.status, answer.body]));
    });
  };
  return { Response, ...functions({ get: send('GET'), post: send('POST'), put: send('PUT'), patch: send('PATCH'), delete: send('DELETE') }) };
}

/* ------------------------------ MQTT ------------------------------ */

const mqttClass = (): Class => {
  const deliver = (vm: PythonMachine, self: Obj): boolean => {
    const letter = network(vm).letter();
    if (letter === null) return false;
    const { callback } = self.native as { callback: Value };
    if (callback !== null) vm.callNow(callback, [Bytes.of(letter.topic), Bytes.of(letter.text)]);
    return true;
  };
  return nativeClass('MQTTClient', (vm, self, [name, server]) => void (self.native = { name: textOf(vm, name), server: textOf(vm, server), callback: null }), {
    set_callback: (_, [self, callback]) => void ((self.native as { callback: Value }).callback = callback),
    connect: (vm, [self]) => {
      const { name, server } = self.native as { name: string; server: string };
      return after(act(vm, (net) => net.connectBroker(name, server)), (fine) => (fine === 1 ? 0 : osError(113)));
    },
    disconnect: (vm) => after(act(vm, (net) => net.disconnectBroker()), () => null),
    publish: (vm, [, topic, message]) => after(act(vm, (net) => net.publish(textOf(vm, topic), textOf(vm, message))), (fine) => (fine === 1 ? null : osError(113))),
    subscribe: (vm, [, topic]) => after(act(vm, (net) => net.subscribe(textOf(vm, topic))), (fine) => (fine === 1 ? null : osError(113))),
    check_msg: (vm, [self]) => after(boardOf(vm).exactly(() => (network(vm).brokerConnected() ? 0 : osError(113))), () => void deliver(vm, self)),
    wait_msg: (vm, [self]) =>
      co((function* (): Generator<Wait, Value, boolean> {
        while (!deliver(vm, self)) yield { until: vm.time + 5 * MS };
        return null;
      })()),
    ping: () => null,
  });
};

export const WEB_MODULES: Readonly<Record<string, (vm: PythonMachine) => Record<string, Value>>> = {
  network: () => ({ WLAN: wlanClass(), STA_IF: 0, AP_IF: 1, STAT_IDLE: 1000, STAT_CONNECTING: 1001, STAT_GOT_IP: 1010, STAT_NO_AP_FOUND: 201, AUTH_OPEN: 0, AUTH_WPA2_PSK: 3 }),
  socket: () => ({
    socket: socketClass(),
    AF_INET: 2,
    SOCK_STREAM: 1,
    SOL_SOCKET: 1,
    SO_REUSEADDR: 2,
    ...functions({ getaddrinfo: (_, [host, port]) => new List([new Tuple([2, 1, 0, '', new Tuple([host, port])])]) }),
  }),
  requests,
  'umqtt.simple': () => ({ MQTTClient: mqttClass() }),
  ntptime: () => functions({ settime: () => null }),
};

export type { Airwaves };
export { Dict, Native };
