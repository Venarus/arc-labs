import { ArrowRight, Globe, Play, Plus, RotateCw, Send, Trash2, Wifi, WifiOff } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { assembleCircuit } from '../../../integration/build/assemble';
import { fieldCourses, fromBytes, MAX_ANSWERS, networkStore, pathOf, type OwnAnswer } from '../../../integration/network/network';
import { WIFI_CIRCUITS, wifiPlan, type WifiCircuit } from '../../../integration/network/wifiCircuits';
import { Plot, seriesColor } from '../../../integration/simulation/workbench/Plot';
import type { NetworkEvent } from '@notreda/simulation';
import { actions } from '../../app/actions';
import { useBrowser, useSession, useStore, useT } from '../../app/hooks';
import { projectController } from '../../app/projectController';
import { resolveDefinition } from '../../app/services';
import { appInfoStore, simulationStore } from '../../app/stores';
import { Button, IconButton, Select, Switch } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { networkView, publishMessage, setAnswers, setOnline, shownBoard } from './networkLive';

const TEXT = {
  title: ['Sanal ağ', 'Virtual network'],
  note: ['Hiçbir veri bilgisayarınızdan çıkmaz: yönlendirici, siteler ve MQTT aracısı uygulamanın içindedir. WebSocket, HTTPS sertifikası ve internetten yüklenen betikler desteklenmez.', 'Nothing leaves your computer: the router, the sites and the MQTT broker are inside of the application. WebSockets, HTTPS certificates and scripts from the internet are not supported.'],
  intro: ['WiFi olan bir kartın web sayfasını burada açar, gönderdiği verileri ve MQTT iletilerini burada görürsünüz.', 'Open the web page of a board with WiFi here and see the data and MQTT messages it sends.'],
  begin: ['Hazır bir devreyle başlayın:', 'Begin with a ready circuit:'],
  web: ['Web sayfasından lamba', 'Lamp on a web page'],
  cloud: ['Buluta ölçüm gönder', 'Measurements for the cloud'],
  mqtt: ['MQTT ile lamba', 'Lamp over MQTT'],
  waiting: ['Program henüz WiFi kullanmadı. WiFi.begin(…) çalışınca kart burada görünür.', 'The program has not used WiFi yet. The board appears here once it runs WiFi.begin(…).'],
  run: ['Çalıştır', 'Run'],
  router: ['Kablosuz ağ açık', 'Wireless network on'],
  board: ['Kart', 'Board'],
  connected: ['{ssid} ağına bağlı', 'on the network {ssid}'],
  connecting: ['{ssid} ağına bağlanıyor…', 'joining {ssid}…'],
  gone: ['{ssid} ağı bulunamadı', '{ssid} not found'],
  own: ['kendi ağını kurdu: {ssid}', 'runs its own network: {ssid}'],
  address: ['Adres', 'Address'],
  open: ['Aç', 'Open'],
  again: ['Yenile', 'Reload'],
  page: ['Kartın web sayfası', 'Web page of the board'],
  browser: ['Kartın sayfası kurulu uygulamada açılır; istekler ve iletiler burada da görünür.', 'The page of the board opens in the desktop application; requests and messages are shown here as well.'],
  noServer: ['Program bir web sunucusu başlatmadı (server.begin).', 'The program has started no web server (server.begin).'],
  sent: ['ThingSpeak’e gönderilenler', 'Sent to ThingSpeak'],
  messages: ['MQTT aracısı', 'MQTT broker'],
  listens: ['Kart dinliyor: {topics}', 'The board listens to: {topics}'],
  deaf: ['Kart hiçbir konuya abone değil.', 'The board has subscribed to no topic.'],
  topic: ['Konu', 'Topic'],
  message: ['İleti', 'Message'],
  publish: ['Yayımla', 'Publish'],
  happened: ['Ağda olanlar', 'On the network'],
  quiet: ['Henüz bir şey yok.', 'Nothing yet.'],
  sites: ['Kendi siteleriniz', 'Your own sites'],
  sitesHint: ['Program bu adresle başlayan bir adres istediğinde yazdığınız yanıtı alır. example.com, httpbin.org, api.thingspeak.com, worldtimeapi.org ve api.openweathermap.org hazırdır.', 'A program that asks for an address beginning like this gets your answer. example.com, httpbin.org, api.thingspeak.com, worldtimeapi.org and api.openweathermap.org are built in.'],
  addSite: ['Site ekle', 'Add a site'],
  answer: ['Yanıt', 'Answer'],
  remove: ['Kaldır', 'Remove'],
  join: ['bağlanıyor', 'joining'],
  joined: ['bağlandı', 'joined'],
  lost: ['bağlantı koptu', 'connection lost'],
  left: ['ağdan ayrıldı', 'left the network'],
  ap: ['kendi ağını kurdu', 'opened its own network'],
  'ap-off': ['kendi ağını kapattı', 'closed its own network'],
  request: ['istek', 'request'],
  reply: ['yanıt', 'reply'],
  sentTo: ['gönderdi', 'sent'],
  unknown: ['bu adres sanal internette yok', 'no such address on the virtual internet'],
  offline: ['ağ yok', 'no network'],
  broker: ['aracıya bağlandı', 'joined the broker'],
  subscribe: ['abone oldu', 'subscribed'],
  published: ['yayımladı', 'published'],
  arrived: ['ileti geldi', 'message'],
} as const;

const EVENTS: Readonly<Record<NetworkEvent, keyof typeof TEXT>> = {
  join: 'join',
  joined: 'joined',
  lost: 'lost',
  left: 'left',
  ap: 'ap',
  'ap-off': 'ap-off',
  request: 'request',
  reply: 'reply',
  sent: 'sentTo',
  unknown: 'unknown',
  offline: 'offline',
  broker: 'broker',
  subscribe: 'subscribe',
  publish: 'published',
  message: 'arrived',
};
const TROUBLE: ReadonlySet<NetworkEvent> = new Set(['lost', 'unknown', 'offline']);

/** The page of a board in a frame that can reach nothing but this board (see main/services/boardWeb.ts). */
function Browser({ address }: { address: string }) {
  const say = useTexts(TEXT);
  const [typed, setTyped] = useState('/');
  const [shown, setShown] = useState({ path: '/', turn: 0 });
  const go = (path: string): void => {
    setTyped(path);
    setShown((current) => ({ path, turn: current.turn + 1 }));
  };
  return (
    <div className="nl-net__browser">
      <form
        onSubmit={(event) => {
          event.preventDefault();
          go(pathOf(typed));
        }}
      >
        <span>{address}</span>
        <input value={typed} aria-label={say('address')} spellCheck={false} data-testid="network-path" onChange={(event) => setTyped(event.target.value)} />
        <IconButton label={say('open')} icon={<ArrowRight {...ICON_SMALL} />} type="submit" data-testid="network-open" />
        <IconButton label={say('again')} icon={<RotateCw {...ICON_SMALL} />} data-testid="network-reload" onClick={() => go(shown.path)} />
      </form>
      <iframe key={shown.turn} src={`arcweb://board${shown.path}`} title={say('page')} sandbox="allow-scripts allow-forms allow-same-origin" referrerPolicy="no-referrer" data-testid="network-page" />
    </div>
  );
}

function Broker({ topics }: { topics: readonly string[] }) {
  const say = useTexts(TEXT);
  const first = topics[0]?.replace(/[+#]/g, 'test') ?? '';
  const [topic, setTopic] = useState(first);
  const [message, setMessage] = useState('1');
  useEffect(() => setTopic((current) => (current === '' ? first : current)), [first]);
  return (
    <section>
      <h3>{say('messages')}</h3>
      <p className="nl-task__note" data-testid="network-topics">
        {topics.length > 0 ? say('listens', { topics: topics.map(fromBytes).join(', ') }) : say('deaf')}
      </p>
      <form
        className="nl-net__publish"
        onSubmit={(event) => {
          event.preventDefault();
          publishMessage(topic, message);
        }}
      >
        <input value={topic} aria-label={say('topic')} placeholder={say('topic')} spellCheck={false} data-testid="network-topic" onChange={(event) => setTopic(event.target.value)} />
        <input value={message} aria-label={say('message')} placeholder={say('message')} spellCheck={false} data-testid="network-message" onChange={(event) => setMessage(event.target.value)} />
        <Button variant="secondary" type="submit" icon={<Send {...ICON_SMALL} />} data-testid="network-publish">
          {say('publish')}
        </Button>
      </form>
    </section>
  );
}

function Sites({ answers }: { answers: readonly OwnAnswer[] }) {
  const say = useTexts(TEXT);
  const change = (index: number, patch: Partial<OwnAnswer>, key: string): void =>
    setAnswers(
      answers.map((answer, at) => (at === index ? { ...answer, ...patch } : answer)),
      `${key}:${index}`,
    );
  return (
    <details className="nl-net__sites" open={answers.length > 0}>
      <summary>{say('sites')}</summary>
      <p className="nl-task__note">{say('sitesHint')}</p>
      {answers.map((answer, index) => (
        <div key={index} className="nl-net__site">
          <input value={answer.url} aria-label={say('address')} placeholder="http://sunucum.com/durum" spellCheck={false} data-testid={`network-site-${index}`} onChange={(event) => change(index, { url: event.target.value }, 'url')} />
          <IconButton label={say('remove')} icon={<Trash2 {...ICON_SMALL} />} onClick={() => setAnswers(answers.filter((_, at) => at !== index))} />
          <textarea value={answer.body} aria-label={say('answer')} placeholder={'{"derece": 21}'} rows={2} spellCheck={false} data-testid={`network-answer-${index}`} onChange={(event) => change(index, { body: event.target.value }, 'body')} />
        </div>
      ))}
      <Button variant="ghost" icon={<Plus {...ICON_SMALL} />} disabled={answers.length >= MAX_ANSWERS} data-testid="network-add-site" onClick={() => setAnswers([...answers, { url: 'http://sunucum.com/', body: '{"derece": 21}' }])}>
        {say('addSite')}
      </Button>
    </details>
  );
}

export function NetworkCard() {
  const browser = useBrowser();
  const { language, locale } = useT();
  const say = useTexts(TEXT);
  const { boards, online, answers } = useStore(networkStore, (state) => state);
  useStore(networkView, (state) => state.board);
  const status = useStore(simulationStore, (state) => state.status);
  const version = useStore(appInfoStore, (state) => state.info?.version ?? '');
  const references = useSession((state) => state.document?.components);
  const running = status === 'running' || status === 'paused';
  const boardId = shownBoard();
  const report = running && boardId ? boards[boardId] : undefined;
  const courses = useMemo(() => fieldCourses(report?.points ?? []), [report?.points]);
  const nameOf = (id: string): string => references?.find((component) => component.id === id)?.reference ?? id;
  const number = (value: number): string => value.toLocaleString(locale, { maximumSignificantDigits: 4 });
  const build = (circuit: WifiCircuit): void => {
    const { project } = assembleCircuit(wifiPlan(circuit, language), { appVersion: version, resolve: resolveDefinition });
    void projectController.openDocument(project);
  };

  const station = report && (report.mode === 'station' || report.mode === 'both');
  const ssid = fromBytes(report?.ssid ?? '');
  const ip = report?.ip ?? report?.apIp ?? null;
  const state = !report ? '' : station ? say(report.connected ? 'connected' : online ? 'connecting' : 'gone', { ssid }) : say('own', { ssid });

  return (
    <BenchCard id="network" icon={<Wifi size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} wide>
      <div className="nl-net" data-testid="network" data-connected={report?.connected ?? false} data-ip={ip ?? ''} data-points={report?.points.length ?? 0} data-board={report && boardId ? nameOf(boardId) : ''}>
        <div className="nl-net__bar">
          <Switch checked={online} label={say('router')} testId="network-online" onChange={setOnline} />
          {!running && (
            <Button variant="primary" icon={<Play {...ICON_SMALL} fill="currentColor" />} data-testid="network-run" onClick={actions.startSimulation}>
              {say('run')}
            </Button>
          )}
          {Object.keys(boards).length > 1 && <Select value={boardId ?? ''} ariaLabel={say('board')} testId="network-board" options={Object.keys(boards).map((id) => ({ value: id, label: nameOf(id) }))} onChange={(board) => networkView.setState({ board })} />}
        </div>

        {!report ? (
          <>
            <p>{running ? say('waiting') : say('intro')}</p>
            <div className="nl-net__ready">
              <p>{say('begin')}</p>
              {WIFI_CIRCUITS.map((circuit) => (
                <Button key={circuit} variant="secondary" data-testid={`network-build-${circuit}`} onClick={() => build(circuit)}>
                  {say(circuit)}
                </Button>
              ))}
            </div>
          </>
        ) : (
          <>
            <p className="nl-net__state" data-testid="network-state">
              {online ? <Globe {...ICON_SMALL} /> : <WifiOff {...ICON_SMALL} />}
              <strong>{nameOf(boardId as string)}</strong> {state}
            </p>
            {!ip || report.ports.length === 0 ? <p className="nl-task__note">{say('noServer')}</p> : browser ? <p className="nl-task__hint">{say('browser')}</p> : <Browser key={boardId} address={`http://${ip}`} />}
            {courses.length > 0 && (
              <section>
                <h3>{say('sent')}</h3>
                <div className="nl-net__plot">
                  <Plot series={courses.map(({ field, x, y }, index) => ({ id: field, label: field, color: seriesColor(index), x, y }))} formatX={(value) => `${number(value)} s`} formatY={number} testId="network-plot" />
                </div>
                <p className="nl-net__last">
                  {courses.map(({ field, y }, index) => (
                    <span key={field} style={{ color: seriesColor(index) }}>
                      {field}: <b>{number(y[y.length - 1] ?? 0)}</b>
                    </span>
                  ))}
                </p>
              </section>
            )}
            {report.mqtt.connected && <Broker topics={report.mqtt.topics} />}
            <section>
              <h3>{say('happened')}</h3>
              {report.log.length === 0 ? (
                <p className="nl-task__note">{say('quiet')}</p>
              ) : (
                <ol className="nl-net__log" data-testid="network-log">
                  {[...report.log].reverse().map((line, index) => (
                    <li key={report.log.length - index} className={TROUBLE.has(line.event) ? 'is-trouble' : ''}>
                      <time>{line.time.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s</time>
                      <span>{say(EVENTS[line.event])}</span>
                      <code>{fromBytes(line.text)}</code>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </>
        )}
        <Sites answers={answers} />
      </div>
    </BenchCard>
  );
}
