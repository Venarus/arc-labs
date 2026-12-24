import { Clapperboard, Download, Video } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { actions } from '../../app/actions';
import { benchView } from '../../app/benchView';
import { useSession, useStore } from '../../app/hooks';
import { bridge } from '../../app/services';
import { recordSound } from '../../app/sound';
import { simulationStore } from '../../app/stores';
import { Button, Select, Switch } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';

const TEXT = {
  title: ['Tanıtım videosu', 'Short video'],
  intro: ['Kamera devrenin çevresinde döner; çalışan devre, ışıkları ve sesiyle birlikte kısa bir videoya alınır.', 'The camera goes around the circuit; the running circuit is filmed with its lights and its sound.'],
  empty: ['Önce tezgâha bir devre koyun.', 'Put a circuit on the bench first.'],
  length: ['Süre', 'Length'],
  seconds: ['{count} saniye', '{count} seconds'],
  shape: ['Biçim', 'Format'],
  wide: ['Yatay 1280 × 720', 'Wide 1280 × 720'],
  square: ['Kare 1080 × 1080', 'Square 1080 × 1080'],
  tall: ['Dikey 720 × 1280', 'Tall 720 × 1280'],
  turn: ['Kamera dönsün', 'Turn the camera'],
  run: ['Devreyi çalıştır', 'Run the circuit'],
  label: ['Devrenin adını yaz', 'Show the name of the circuit'],
  record: ['Videoyu çek', 'Record'],
  recording: ['Çekiliyor… %{share}', 'Recording… {share}%'],
  cancel: ['Vazgeç', 'Cancel'],
  save: ['Videoyu kaydet (WebM)', 'Save the video (WebM)'],
  saved: ['Kaydedildi: {path}', 'Saved: {path}'],
  failed: ['Video çekilemedi: {reason}', 'The video was not made: {reason}'],
  note: ['WebM dosyası Chrome, Edge ve Firefox’ta açılır; YouTube ve çoğu paylaşım sitesi doğrudan kabul eder.', 'A WebM file opens in Chrome, Edge and Firefox; YouTube and most sites accept it as it is.'],
} as const;

const SHAPES = { wide: [1280, 720], square: [1080, 1080], tall: [720, 1280] } as const;
type Shape = keyof typeof SHAPES;
const LENGTHS = ['6', '10', '15'] as const;
const FPS = 30;

interface Film {
  url: string;
  data: Uint8Array;
}

function drawTitle(context: CanvasRenderingContext2D, width: number, height: number, name: string): void {
  const size = Math.round(Math.min(width, height) * 0.045);
  const shade = context.createLinearGradient(0, height - size * 4, 0, height);
  shade.addColorStop(0, 'rgba(10, 10, 12, 0)');
  shade.addColorStop(1, 'rgba(10, 10, 12, 0.85)');
  context.fillStyle = shade;
  context.fillRect(0, height - size * 4, width, size * 4);
  context.fillStyle = '#f4f1ea';
  context.font = `600 ${size}px "Inter Variable", "Segoe UI", sans-serif`;
  context.fillText(name, size, height - size * 1.35, width - size * 2);
  context.fillStyle = '#c79a6b';
  context.font = `500 ${Math.round(size * 0.52)}px "Inter Variable", "Segoe UI", sans-serif`;
  context.fillText('Arc Labs', size, height - size * 0.55);
}

export function VideoCard() {
  const say = useTexts(TEXT);
  const project = useSession((state) => state.document);
  const running = useStore(simulationStore, (state) => state.status === 'running');
  const view = useStore(benchView, (state) => state.view);
  const [length, setLength] = useState<(typeof LENGTHS)[number]>('6');
  const [shape, setShape] = useState<Shape>('wide');
  const [turn, setTurn] = useState(true);
  const [run, setRun] = useState(true);
  const [label, setLabel] = useState(true);
  const [share, setShare] = useState<number | null>(null);
  const [film, setFilm] = useState<Film | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => () => (film ? URL.revokeObjectURL(film.url) : undefined), [film]);

  const record = async (): Promise<void> => {
    if (!view?.drawFrame || !project) return;
    setMessage(null);
    setFilm(null);
    if (run && !running) {
      actions.startSimulation();
      // The first moments of a circuit show nothing yet.
      await new Promise((resolve) => setTimeout(resolve, 900));
    }
    const [width, height] = SHAPES[shape];
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) return;
    const stream = canvas.captureStream(FPS);
    const audio = run || running ? recordSound() : null;
    if (audio) stream.addTrack(audio.track);
    const type = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find((entry) => MediaRecorder.isTypeSupported(entry)) ?? 'video/webm';
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 9_000_000 });
    const parts: Blob[] = [];
    recorder.ondataavailable = (event) => parts.push(event.data);
    const total = Number(length) * 1000;
    let frame = 0;
    let cancelled = false;
    const finished = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    stop.current = () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      if (recorder.state !== 'inactive') recorder.stop();
    };
    setShare(0);
    view.drawFrame(context, 0, 0, width, height);
    recorder.start(500);
    const began = performance.now();
    let last = began;
    const tick = (now: number): void => {
      if (now - began >= total) {
        recorder.stop();
        return;
      }
      frame = requestAnimationFrame(tick);
      if (now - last < 1000 / FPS - 4) return;
      if (turn) view.orbitBy?.((360 * (now - last)) / total);
      last = now;
      view.drawFrame?.(context, 0, 0, width, height);
      if (label) drawTitle(context, width, height, project.name);
      setShare((now - began) / total);
    };
    frame = requestAnimationFrame(tick);
    await finished;
    audio?.stop();
    stream.getTracks().forEach((track) => track.stop());
    stop.current = null;
    setShare(null);
    if (cancelled) return;
    const blob = new Blob(parts, { type: 'video/webm' });
    if (blob.size === 0) {
      setMessage(say('failed', { reason: '0 B' }));
      return;
    }
    setFilm({ url: URL.createObjectURL(blob), data: new Uint8Array(await blob.arrayBuffer()) });
  };
  const save = async (): Promise<void> => {
    if (!film || !project) return;
    const outcome = await bridge.project.exportFile({ suggestedName: project.name, extension: 'webm', formatLabel: 'WebM', content: film.data });
    if (!outcome.ok) setMessage(say('failed', { reason: outcome.error.message }));
    else if (outcome.value) setMessage(say('saved', { path: outcome.value.filePath }));
  };
  const busy = share !== null;
  return (
    <BenchCard id="video" icon={<Clapperboard size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} onClose={() => stop.current?.()}>
      {!project || project.components.length === 0 ? (
        <p>{say('empty')}</p>
      ) : (
        <div className="nl-video" data-testid="video" data-busy={busy} data-bytes={film?.data.length ?? 0}>
          <p>{say('intro')}</p>
          <label>
            <span>{say('length')}</span>
            <Select value={length} ariaLabel={say('length')} testId="video-length" disabled={busy} options={LENGTHS.map((value) => ({ value, label: say('seconds', { count: value }) }))} onChange={setLength} />
          </label>
          <label>
            <span>{say('shape')}</span>
            <Select<Shape> value={shape} ariaLabel={say('shape')} testId="video-shape" disabled={busy} options={(Object.keys(SHAPES) as Shape[]).map((value) => ({ value, label: say(value) }))} onChange={setShape} />
          </label>
          <Switch checked={turn} label={say('turn')} disabled={busy} testId="video-turn" onChange={setTurn} />
          <Switch checked={run} label={say('run')} disabled={busy} testId="video-run" onChange={setRun} />
          <Switch checked={label} label={say('label')} disabled={busy} testId="video-label" onChange={setLabel} />
          <div className="nl-card__actions">
            {busy ? (
              <Button variant="secondary" data-testid="video-cancel" onClick={() => stop.current?.()}>
                {say('cancel')}
              </Button>
            ) : (
              <Button variant={film ? 'secondary' : 'primary'} icon={<Video {...ICON_SMALL} />} disabled={!view?.drawFrame} data-testid="video-record" onClick={() => void record()}>
                {say('record')}
              </Button>
            )}
            {film && (
              <Button variant="primary" icon={<Download {...ICON_SMALL} />} data-testid="video-save" onClick={() => void save()}>
                {say('save')}
              </Button>
            )}
          </div>
          {busy && <progress max={1} value={share} aria-label={say('recording', { share: Math.round(share * 100) })} />}
          {film && <video src={film.url} controls loop autoPlay muted aria-label={`${say('title')}: ${project.name}`} />}
          {message && (
            <p className="nl-task__note" data-testid="video-message">
              {message}
            </p>
          )}
        </div>
      )}
    </BenchCard>
  );
}
