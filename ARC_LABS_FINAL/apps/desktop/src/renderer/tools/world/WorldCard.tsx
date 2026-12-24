import { Box, Coffee, Flame, Hand, Lamp, Magnet, Trash2, type LucideIcon } from 'lucide-react';
import { useMemo } from 'react';
import { useSession, useStore, useT } from '../../app/hooks';
import { resolveDefinition, setSelection } from '../../app/services';
import { libraryStore } from '../../app/stores';
import { IconButton, Switch } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { MAX_LIFT, MAX_PROPS, PROP_KINDS, PROPS, readWorld, sensorsOf, type PropKind, type Quantity, type WorldProp } from '../../../integration/world/world';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { addProp, changeProp, changeWorld, removeProp, worldStore } from './worldLive';

const TEXT = {
  title: ['Sanal ortam', 'Virtual environment'],
  intro: ['Tezgâhın çevresine lamba, engel ya da mıknatıs koyun; algılayıcılar bulundukları yerde ne ölçeceklerse onu ölçer.', 'Put a lamp, an obstacle or a magnet around the bench; every sensor measures what it would measure where it stands.'],
  active: ['Ortam algılayıcıları belirlesin', 'The surroundings set the sensors'],
  room: ['Oda', 'Room'],
  light: ['Işık', 'Light'],
  temperature: ['Sıcaklık', 'Temperature'],
  humidity: ['Nem', 'Humidity'],
  add: ['Tezgâha koy', 'Put on the bench'],
  drag: ['3D’de sürükleyerek taşıyın; Shift ile yukarı kaldırın.', 'Drag it in the 3D view; lift it with Shift.'],
  lamp: ['Lamba', 'Lamp'],
  candle: ['Mum', 'Candle'],
  mug: ['Bardak', 'Mug'],
  box: ['Engel', 'Obstacle'],
  hand: ['El', 'Hand'],
  magnet: ['Mıknatıs', 'Magnet'],
  power: ['Güç', 'Strength'],
  warmth: ['Sıcaklık', 'Temperature'],
  lift: ['Yükseklik', 'Height'],
  remove: ['Kaldır', 'Remove'],
  sensors: ['Algılayıcılar', 'Sensors'],
  none: ['Bu devrede çevresine tepki veren bir algılayıcı yok. Kütüphaneden LDR, HC-SR04 ya da bir sıcaklık algılayıcısı ekleyin.', 'No sensor of this circuit reacts to its surroundings. Add an LDR, an HC-SR04 or a temperature sensor from the library.'],
  yes: ['var', 'yes'],
  no: ['yok', 'no'],
  nothing: ['önünde bir şey yok', 'nothing in front of it'],
  motion: ['hareket', 'motion'],
  magnetNear: ['mıknatıs', 'magnet'],
  note: ['Basitleştirilmiş fizik: ışık uzaklığın karesiyle, mıknatıs küpüyle azalır. Gölge ve yansıma yaklaşıktır.', 'Simplified physics: light falls with the square of the distance, a magnet with its cube. Shadows and reflections are approximate.'],
} as const;

const ICONS: Readonly<Record<PropKind, LucideIcon>> = { lamp: Lamp, candle: Flame, mug: Coffee, box: Box, hand: Hand, magnet: Magnet };
const UNIT: Readonly<Partial<Record<Quantity, string>>> = { light: 'lx', temperature: '°C', humidity: '%', object: '°C', flame: '%' };

/** Position of the light slider (0 … 100) and the light it stands for: fine steps in the dark, up to daylight. */
const lightAt = (position: number): number => Math.round((position / 100) ** 3 * 10_000);
const positionOf = (light: number): number => Math.round(Math.cbrt(light / 10_000) * 100);

export function WorldCard() {
  const { locale } = useT();
  const say = useTexts(TEXT);
  const project = useSession((state) => state.document);
  const definitions = useStore(libraryStore, (state) => state.byId);
  const selected = useStore(worldStore, (state) => state.selected);
  const world = readWorld(project);
  // `definitions` is a dependency on purpose: the parts are known once the library is there.
  const sensors = useMemo(() => (project ? sensorsOf(project, resolveDefinition) : []), [project, definitions]);
  const number = (value: number, digits = 3): string => value.toLocaleString(locale, { maximumSignificantDigits: digits });

  const shown = (sensor: (typeof sensors)[number]): string => {
    const value = sensor.component.parameters[sensor.parameterId] ?? sensor.definition.parameters.find((parameter) => parameter.id === sensor.parameterId)?.default;
    if (typeof value === 'boolean') return `${say(sensor.quantity === 'motion' ? 'motion' : 'magnetNear')} ${say(value ? 'yes' : 'no')}`;
    if (typeof value !== 'number') return '';
    if (sensor.quantity === 'distance') return world.active && value >= sensor.max ? say('nothing') : `${number(value * 100)} cm`;
    if (sensor.quantity === 'field') return `${number(value * 1000)} mT`;
    return `${number(value)} ${UNIT[sensor.quantity] ?? ''}`;
  };
  const room = (key: 'light' | 'temperature' | 'humidity', min: number, max: number, value: number, text: string, change: (position: number) => number) => (
    <label>
      <span>
        {say(key)}
        <b>{text}</b>
      </span>
      <input type="range" min={min} max={max} value={value} disabled={!world.active} data-testid={`world-${key}`} onChange={(event) => changeWorld((current) => ({ ...current, [key]: change(Number(event.target.value)) }), { coalesceKey: key })} />
    </label>
  );
  const thing = (prop: WorldProp) => {
    const Icon = ICONS[prop.kind];
    const { power } = PROPS[prop.kind];
    return (
      <li key={prop.id} className={prop.id === selected ? 'is-selected' : ''} data-testid={`world-prop-${prop.kind}`} data-x={prop.x} data-y={prop.y} data-z={prop.z} onPointerDown={() => worldStore.setState({ selected: prop.id })}>
        <header>
          <Icon {...ICON_SMALL} />
          <strong>{say(prop.kind)}</strong>
          <IconButton label={say('remove')} icon={<Trash2 {...ICON_SMALL} />} data-testid={`world-remove-${prop.kind}`} onClick={() => removeProp(prop.id)} />
        </header>
        {power && (
          <label>
            <span>
              {say(prop.kind === 'mug' ? 'warmth' : 'power')}
              <b>
                {number(prop.power)} {power.unit}
              </b>
            </span>
            <input type="range" min={power.min} max={power.max} step={power.step} value={prop.power} data-testid={`world-power-${prop.kind}`} onChange={(event) => changeProp(prop.id, { power: Number(event.target.value) }, 'power')} />
          </label>
        )}
        <label>
          <span>
            {say('lift')}
            <b>{number(prop.y / 10)} cm</b>
          </span>
          <input type="range" min={0} max={MAX_LIFT} step={5} value={prop.y} data-testid={`world-lift-${prop.kind}`} onChange={(event) => changeProp(prop.id, { y: Number(event.target.value) }, 'lift')} />
        </label>
      </li>
    );
  };

  return (
    <BenchCard id="world" icon={<Lamp size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')}>
      <div className="nl-world" data-testid="world" data-active={world.active} data-props={world.props.length}>
        <p>{say('intro')}</p>
        <Switch checked={world.active} label={say('active')} testId="world-active" onChange={(active) => changeWorld((current) => ({ ...current, active }))} />
        <h3>{say('add')}</h3>
        <div className="nl-world__add">
          {PROP_KINDS.map((kind) => {
            const Icon = ICONS[kind];
            return (
              <button key={kind} type="button" disabled={!project || world.props.length >= MAX_PROPS} data-testid={`world-add-${kind}`} onClick={() => addProp(kind)}>
                <Icon size={19} strokeWidth={1.5} />
                {say(kind)}
              </button>
            );
          })}
        </div>
        {world.active && world.props.length > 0 && (
          <>
            <p className="nl-task__note">{say('drag')}</p>
            <ul className="nl-world__props">{world.props.map(thing)}</ul>
          </>
        )}
        <h3>{say('room')}</h3>
        <div className="nl-world__room">
          {room('light', 0, 100, positionOf(world.light), `${number(world.light)} lx`, lightAt)}
          {room('temperature', -20, 60, world.temperature, `${number(world.temperature)} °C`, (value) => value)}
          {room('humidity', 0, 100, world.humidity, `% ${number(world.humidity)}`, (value) => value)}
        </div>
        <h3>{say('sensors')}</h3>
        {sensors.length === 0 ? (
          <p>{say('none')}</p>
        ) : (
          <ul className="nl-world__sensors">
            {sensors.map((sensor) => (
              <li key={`${sensor.component.id}-${sensor.parameterId}`}>
                <button type="button" onClick={() => setSelection({ kind: 'component', id: sensor.component.id })}>
                  {sensor.component.reference}
                </button>
                <span>{sensor.definition.name[locale.startsWith('en') ? 'en' : 'tr'] ?? sensor.definition.name.tr}</span>
                <b data-testid={`world-sensor-${sensor.component.reference}-${sensor.parameterId}`}>{shown(sensor)}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
    </BenchCard>
  );
}
