import { ArrowLeft, ArrowRight, CircleAlert, FileDown, FileUp, PackagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { definitionIdOf } from '../../../integration/ownParts/definition';
import { shapeOf, trianglesOf } from '../../../integration/ownParts/model';
import { tileOf } from '../../../integration/ownParts/picture';
import { HOUSINGS, MAX_PINS, MAX_RULES, MAX_SETTINGS, newRule, problemsOf, ROLES, RULE_KINDS, TEMPLATES, templateOf, type FieldProblem, type Housing, type OwnPart, type OwnRule, type Role, type RuleKind, type Template } from '../../../integration/ownParts/spec';
import { definitionFor, importOwnPart, ownPartsStore, removeOwnPart, saveOwnPart } from '../../../integration/ownParts/store';
import { saveTextFile } from '../../../integration/simulation/workbench/environment';
import { useSession, useStore, useT } from '../../app/hooks';
import { addToProject } from '../../app/placement';
import { libraryStore, uiStore } from '../../app/stores';
import { Button, IconButton, Select } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { MeshPreview, type PreviewBody } from '../make/MeshPreview';
import { useTexts } from '../texts';

const TEXT = {
  title: ['Kendi parçanı ekle', 'Add your own part'],
  note: ['Parça, seçtiğiniz kurallara göre çalışır; gerçek bir parçanın veri sayfası yerine geçmez. PCB’de bacak yerlerini üretmeden önce gerçek parçayla karşılaştırın.', 'The part follows the rules you choose; it does not replace a data sheet. Compare the holes with the real part before you make a PCB.'],
  start: ['Neye benziyor?', 'What is it like?'],
  startText: ['En yakın olanla başlayın; adını, bacaklarını ve davranışını sonra değiştirirsiniz.', 'Begin with the closest one; its name, pins and behaviour are changed afterwards.'],
  'analog-sensor': ['Analog sensör', 'Analog sensor'],
  'analog-sensorText': ['Ölçtüğünü gerilim olarak verir', 'Gives what it measures as a voltage'],
  'digital-sensor': ['Var/yok sensörü', 'Yes/no sensor'],
  'digital-sensorText': ['Eşik aşılınca çıkışı değişir', 'Its output changes at a limit'],
  relay: ['Röle ya da anahtar', 'Relay or switch'],
  relayText: ['Bir bacağın gerilimiyle iki ucu birleştirir', 'Joins two pins when another one goes high'],
  lamp: ['Lamba ya da LED', 'Lamp or LED'],
  lampText: ['Üzerinden akım geçince yanar', 'Shines when current flows'],
  gate: ['Mantık entegresi', 'Logic chip'],
  gateText: ['Çıkışı girişlerin formülüdür', 'Its output is a formula of the inputs'],
  empty: ['Boş', 'Empty'],
  emptyText: ['Her şeyi kendim gireceğim', 'I enter everything myself'],
  mine: ['Kendi parçalarım', 'My own parts'],
  edit: ['Düzenle', 'Edit'],
  remove: ['Sil', 'Delete'],
  add: ['Tezgâha koy', 'Put on the bench'],
  file: ['Dosyaya kaydet', 'Save as a file'],
  open: ['Dosyadan parça al', 'Take a part from a file'],
  badFile: ['Bu dosya bir Arc Labs parçası değil.', 'This file is not a part of Arc Labs.'],
  back: ['Geri', 'Back'],
  name: ['Adı', 'Name'],
  description: ['Kısa açıklama (isteğe bağlı)', 'Short description (optional)'],
  shape: ['Biçimi', 'Shape'],
  module: ['Modül kartı', 'Module board'],
  dip: ['Entegre (DIP)', 'Chip (DIP)'],
  leads: ['İki bacaklı', 'Two leads'],
  color: ['Rengi', 'Colour'],
  pins: ['Bacaklar', 'Pins'],
  pinName: ['Bacağın adı', 'Name of the pin'],
  role: ['Görevi', 'Purpose'],
  supply: ['Besleme (+)', 'Supply (+)'],
  ground: ['Toprak (GND)', 'Ground (GND)'],
  input: ['Giriş', 'Input'],
  output: ['Çıkış', 'Output'],
  passive: ['Genel uç', 'Any'],
  addPin: ['Bacak ekle', 'Add a pin'],
  settings: ['Çalışırken değiştirilebilen değerler', 'Values that can be changed while it runs'],
  settingsText: ['Sensörün ölçtüğü büyüklük ya da bir düğme: simülasyonda kaydırıcı olarak görünür.', 'What a sensor measures, or a button: they are sliders and switches in the simulation.'],
  settingName: ['Değerin adı', 'Name of the value'],
  number: ['Sayı', 'Number'],
  switch: ['Açık/kapalı', 'On/off'],
  kind: ['Türü', 'Kind'],
  unit: ['Birim', 'Unit'],
  min: ['En az', 'Least'],
  max: ['En çok', 'Most'],
  begin: ['Başlangıç', 'At the start'],
  on: ['açık', 'on'],
  off: ['kapalı', 'off'],
  addSetting: ['Değer ekle', 'Add a value'],
  rules: ['Nasıl davranır?', 'How does it behave?'],
  addRule: ['Davranış ekle…', 'Add a behaviour…'],
  above: ['üstünde', 'above'],
  below: ['altında', 'below'],
  high: ['HIGH', 'HIGH'],
  low: ['LOW', 'LOW'],
  formula: ['Formül', 'Formula'],
  save: ['Kütüphaneye kaydet', 'Save to the library'],
  saveAdd: ['Kaydet ve tezgâha koy', 'Save and put on the bench'],
  saved: ['“{name}” kütüphanede; Temel Bileşenler altında ve aramada bulunur.', '“{name}” is in the library, under Basic components and in the search.'],
  changed: ['Tezgâhta duran eski kopyalar değişmez; yenisini ekleyip eskisini silin.', 'Copies that are on the bench stay as they are; add the new one and delete the old.'],
  preview: ['Parçanın önizlemesi', 'Preview of the part'],
  fix: ['Eksikler', 'Still missing'],
} as const;

const RULE_NAMES = {
  analog: ['Analog çıkış verir', 'Gives an analog output'],
  digital: ['Sayısal çıkış verir', 'Gives a digital output'],
  logic: ['Mantık formülü', 'Logic formula'],
  'contact-volts': ['Gerilimle kapanan kontak (röle)', 'Contact closed by a voltage (relay)'],
  contact: ['Düğmeyle kapanan kontak', 'Contact closed by a switch'],
  light: ['Işık verir (LED)', 'Gives light (LED)'],
  resistor: ['Direnç', 'Resistor'],
  draw: ['Beslemeden akım çeker', 'Draws current from the supply'],
  source: ['Gerilim kaynağı', 'Voltage source'],
  diode: ['Diyot', 'Diode'],
  capacitor: ['Kondansatör', 'Capacitor'],
} as const satisfies Record<RuleKind, readonly [string, string]>;

/** The rule as a sentence; what stands in braces is a field. */
const SENTENCES = {
  analog: ['{a} çıkışı, {setting} en azdan en çoğa giderken {low} V’tan {high} V’a çıkar.', '{a} goes from {low} V to {high} V while {setting} goes from least to most.'],
  digital: ['{a} çıkışı, {setting} {level} değerinin {above} iken {inverted} olur.', '{a} is {inverted} while {setting} is {above} {level}.'],
  logic: ['{a} = {formula}', '{a} = {formula}'],
  'contact-volts': ['{a} ile {b}, {control} bacağı {level} V’u geçince birleşir (kontak {ohms} Ω).', '{a} and {b} are joined when {control} is above {level} V (contact {ohms} Ω).'],
  contact: ['{a} ile {b}, {setting} açıkken birleşir (kontak {ohms} Ω).', '{a} and {b} are joined while {setting} is on (contact {ohms} Ω).'],
  light: ['{a} ucundan {b} ucuna akım geçince yanar; {value} V ister.', 'Shines when current flows from {a} to {b}; needs {value} V.'],
  resistor: ['{a} ile {b} arasında {value} Ω.', '{value} Ω between {a} and {b}.'],
  draw: ['Çalışırken beslemeden {value} mA çeker.', 'Draws {value} mA from the supply.'],
  source: ['{a} (+) ile {b} (−) arasında {value} V verir; iç direnci {ohms} Ω.', 'Gives {value} V between {a} (+) and {b} (−); inner resistance {ohms} Ω.'],
  diode: ['{a} ucundan {b} ucuna {value} V düşümle iletir.', 'Conducts from {a} to {b} with a drop of {value} V.'],
  capacitor: ['{a} ile {b} arasında {value} nF.', '{value} nF between {a} and {b}.'],
} as const satisfies Record<RuleKind, readonly [string, string]>;

const PROBLEMS = {
  name: ['Parçaya bir ad verin.', 'Give the part a name.'],
  pins: ['Parçanın 2 ile 16 arasında bacağı olmalı.', 'The part needs 2 to 16 pins.'],
  'pin-name': ['{at}. bacağın adı boş ya da formülde kullanılan bir işaret içeriyor.', 'The name of pin {at} is empty or has a sign that formulas use.'],
  'pin-twice': ['“{detail}” adında iki bacak var.', 'Two pins are called “{detail}”.'],
  leads: ['İki bacaklı biçimde tam iki bacak olur.', 'The shape with two leads has exactly two pins.'],
  dip: ['Entegrelerin bacak sayısı çifttir.', 'Chips have an even number of pins.'],
  'setting-name': ['{at}. değerin adı boş.', 'Value {at} has no name.'],
  'setting-range': ['{at}. değerde “en az”, “en çok”tan küçük ve başlangıç ikisinin arasında olmalı.', 'Value {at}: the least must be below the most, and the start between them.'],
  'same-pin': ['{at}. davranışta iki uç aynı bacak.', 'Behaviour {at} uses the same pin twice.'],
  'no-pin': ['{at}. davranışta olmayan bir bacak seçili.', 'Behaviour {at} uses a pin that does not exist.'],
  'no-setting': ['{at}. davranış için önce yukarıdan bir değer ekleyin.', 'Behaviour {at} needs a value; add one above.'],
  'needs-number': ['{at}. davranış sayı türünde bir değer ister.', 'Behaviour {at} needs a value that is a number.'],
  'needs-ground': ['{at}. davranış için bir bacağın görevi “Toprak” olmalı.', 'Behaviour {at} needs a pin whose purpose is ground.'],
  'needs-supply': ['{at}. davranış için “Besleme” ve “Toprak” bacakları gerekir.', 'Behaviour {at} needs a supply pin and a ground pin.'],
  value: ['{at}. davranıştaki bir sayı olabilecek sınırların dışında.', 'A number of behaviour {at} is outside of what is possible.'],
  formula: ['{at}. davranışın formülü anlaşılmadı. Örnek: A VE DEĞİL B', 'The formula of behaviour {at} cannot be read. Example: A AND NOT B'],
  'no-rules': ['En az bir davranış ekleyin.', 'Add at least one behaviour.'],
} as const satisfies Record<FieldProblem, readonly [string, string]>;

/** A number that may be half typed; what is stored is always a number. */
function NumberField({ value, onChange, label, testId, width = 74 }: { value: number; onChange(value: number): void; label: string; testId?: string; width?: number }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((current) => (Number(current.replace(',', '.')) === value && current.trim() !== '' ? current : String(value))), [value]);
  return (
    <input
      className="nl-input"
      style={{ width }}
      inputMode="decimal"
      value={text}
      aria-label={label}
      data-testid={testId}
      onChange={(event) => {
        setText(event.target.value);
        const next = Number(event.target.value.replace(',', '.'));
        if (event.target.value.trim() !== '' && Number.isFinite(next)) onChange(next);
      }}
      onBlur={() => setText(String(value))}
    />
  );
}

export function OwnPartCard() {
  const say = useTexts(TEXT);
  const [draft, setDraft] = useState<OwnPart | null>(null);
  return (
    <BenchCard id="own-part" icon={<PackagePlus size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')} stage={draft !== null} wide>
      {draft ? <Form key={draft.id} start={draft} onDone={() => setDraft(null)} /> : <Beginning onPick={setDraft} />}
    </BenchCard>
  );
}

function Beginning({ onPick }: { onPick(part: OwnPart): void }) {
  const { language } = useT();
  const say = useTexts(TEXT);
  const parts = useStore(ownPartsStore, (state) => state.parts);
  const canAdd = useSession((state) => state.document !== null);
  const [message, setMessage] = useState<string | null>(null);
  const take = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const part = file.size < 200_000 ? importOwnPart(await file.text()) : null;
    setMessage(part ? say('saved', { name: part.name }) : say('badFile'));
  };
  return (
    <div className="nl-ownstart" data-testid="own-start">
      {parts.length > 0 && (
        <section>
          <h3>{say('mine')}</h3>
          <ul>
            {parts.map((part) => (
              <li key={part.id} data-testid={`own-${part.id}`}>
                <img src={tileOf(part, 96)} alt="" />
                <strong>{part.name}</strong>
                <Button variant="secondary" disabled={!canAdd} data-testid={`own-add-${part.id}`} onClick={() => void putOnBench(part)}>
                  {say('add')}
                </Button>
                <IconButton label={say('edit')} icon={<Pencil {...ICON_SMALL} />} data-testid={`own-edit-${part.id}`} onClick={() => onPick(part)} />
                <IconButton label={say('file')} icon={<FileDown {...ICON_SMALL} />} data-testid={`own-file-${part.id}`} onClick={() => void saveTextFile(part.name, 'json', say('mine'), `${JSON.stringify(part, null, 2)}\n`)} />
                <IconButton label={say('remove')} icon={<Trash2 {...ICON_SMALL} />} data-testid={`own-remove-${part.id}`} onClick={() => removeOwnPart(part.id)} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3>{say('start')}</h3>
        <p className="nl-task__note">{say('startText')}</p>
        <div className="nl-ownstart__templates">
          {TEMPLATES.map((template: Template) => (
            <button key={template} type="button" data-testid={`own-template-${template}`} onClick={() => onPick(templateOf(template, language === 'en' ? 'en' : 'tr'))}>
              <strong>{say(template)}</strong>
              <small>{say(`${template}Text`)}</small>
            </button>
          ))}
        </div>
      </section>
      <label className="nl-button nl-button--ghost nl-ownstart__file">
        <FileUp {...ICON_SMALL} />
        {say('open')}
        <input
          type="file"
          accept=".json"
          data-testid="own-open"
          onChange={(event) => {
            void take(event.target.files?.[0]);
            event.target.value = '';
          }}
        />
      </label>
      {message && (
        <p className="nl-task__note" role="status" data-testid="own-message">
          {message}
        </p>
      )}
    </div>
  );
}

function Form({ start, onDone }: { start: OwnPart; onDone(): void }) {
  const say = useTexts(TEXT);
  const names = useTexts(RULE_NAMES);
  const wrong = useTexts(PROBLEMS);
  const canAdd = useSession((state) => state.document !== null);
  const known = useStore(ownPartsStore, (state) => state.parts.some((part) => part.id === start.id));
  const [part, setPart] = useState(start);
  const [message, setMessage] = useState<string | null>(null);
  const problems = useMemo(() => problemsOf(part), [part]);
  const bodies = useMemo<PreviewBody[]>(() => {
    if (part.pins.length < 2) return [];
    // The preview looks along z, the model stands along y.
    return shapeOf(part).boxes.map((box) => ({ color: box.color, offset: [0, 0, 0], mesh: turned(trianglesOf(box)) }));
  }, [part.housing, part.color, part.pins.length, part.rules.some((rule) => rule.kind === 'light')]);

  const change = (patch: Partial<OwnPart>): void => {
    setMessage(null);
    setPart((current) => ({ ...current, ...patch }));
  };
  const at = <Entry,>(list: readonly Entry[], index: number, patch: Partial<Entry>): Entry[] => list.map((entry, position) => (position === index ? { ...entry, ...patch } : entry));
  /** Rules point at pins and settings by their place: when one goes, those behind it move up. */
  const without = (key: 'pins' | 'settings', index: number): void => {
    const move = (value: number): number => (value > index ? value - 1 : value === index ? 99 : value);
    const rules = part.rules.map((rule) => (key === 'pins' ? { ...rule, a: move(rule.a), b: move(rule.b), control: move(rule.control) } : { ...rule, setting: move(rule.setting) }));
    change({ [key]: part[key].filter((_, position) => position !== index), rules });
  };
  const save = (bench: boolean): void => {
    const stored = saveOwnPart(part);
    setPart(stored);
    if (bench) void putOnBench(stored);
    setMessage(`${say('saved', { name: stored.name })}${stored.revision > 1 ? ` ${say('changed')}` : ''}`);
  };
  const pinOptions = part.pins.map((pin, index) => ({ value: String(index), label: pin.name || `#${index + 1}` }));
  const settingOptions = part.settings.map((setting, index) => ({ value: String(index), label: setting.name || `#${index + 1}` }));

  return (
    <div className="nl-own" data-testid="own-form" data-problems={problems.length} data-definition={known ? definitionIdOf(part) : ''}>
      <div className="nl-own__form">
        <section>
          <label>
            {say('name')}
            <input className="nl-input" value={part.name} maxLength={60} data-testid="own-name" onChange={(event) => change({ name: event.target.value })} />
          </label>
          <label>
            {say('description')}
            <input className="nl-input" value={part.description} maxLength={300} onChange={(event) => change({ description: event.target.value })} />
          </label>
          <div className="nl-own__line">
            <div className="nl-segmented" role="group" aria-label={say('shape')}>
              {HOUSINGS.map((housing: Housing) => (
                <button key={housing} type="button" className={part.housing === housing ? 'is-active' : ''} aria-pressed={part.housing === housing} data-testid={`own-shape-${housing}`} onClick={() => change({ housing })}>
                  {say(housing)}
                </button>
              ))}
            </div>
            <input type="color" value={part.color} aria-label={say('color')} data-testid="own-color" onChange={(event) => change({ color: event.target.value })} />
          </div>
        </section>

        <section>
          <h3>{say('pins')}</h3>
          <ol className="nl-own__pins">
            {part.pins.map((pin, index) => (
              <li key={index}>
                <i>{index + 1}</i>
                <input className="nl-input" value={pin.name} maxLength={12} spellCheck={false} aria-label={say('pinName')} data-testid={`own-pin-${index}`} onChange={(event) => change({ pins: at(part.pins, index, { name: event.target.value }) })} />
                <Select value={pin.role} ariaLabel={say('role')} testId={`own-role-${index}`} options={ROLES.map((role: Role) => ({ value: role, label: say(role) }))} onChange={(role) => change({ pins: at(part.pins, index, { role }) })} />
                <IconButton label={say('remove')} icon={<Trash2 {...ICON_SMALL} />} disabled={part.pins.length <= 2} data-testid={`own-pin-remove-${index}`} onClick={() => without('pins', index)} />
              </li>
            ))}
          </ol>
          <Button variant="ghost" icon={<Plus {...ICON_SMALL} />} disabled={part.pins.length >= MAX_PINS} data-testid="own-add-pin" onClick={() => change({ pins: [...part.pins, { name: `P${part.pins.length + 1}`, role: 'passive' }] })}>
            {say('addPin')}
          </Button>
        </section>

        <section>
          <h3>{say('settings')}</h3>
          <p className="nl-task__note">{say('settingsText')}</p>
          {part.settings.map((setting, index) => (
            <div key={index} className="nl-own__setting" data-testid={`own-setting-${index}`}>
              <input className="nl-input" value={setting.name} maxLength={40} aria-label={say('settingName')} placeholder={say('settingName')} data-testid={`own-setting-name-${index}`} onChange={(event) => change({ settings: at(part.settings, index, { name: event.target.value }) })} />
              <Select value={setting.kind} ariaLabel={say('kind')} testId={`own-setting-kind-${index}`} options={[{ value: 'number', label: say('number') }, { value: 'switch', label: say('switch') }]} onChange={(kind) => change({ settings: at(part.settings, index, { kind, value: kind === 'switch' ? 0 : setting.min }) })} />
              <IconButton label={say('remove')} icon={<Trash2 {...ICON_SMALL} />} onClick={() => without('settings', index)} />
              {setting.kind === 'number' ? (
                <div>
                  <label>
                    {say('min')}
                    <NumberField value={setting.min} label={say('min')} onChange={(min) => change({ settings: at(part.settings, index, { min }) })} />
                  </label>
                  <label>
                    {say('max')}
                    <NumberField value={setting.max} label={say('max')} testId={`own-setting-max-${index}`} onChange={(max) => change({ settings: at(part.settings, index, { max }) })} />
                  </label>
                  <label>
                    {say('begin')}
                    <NumberField value={setting.value} label={say('begin')} testId={`own-setting-value-${index}`} onChange={(value) => change({ settings: at(part.settings, index, { value }) })} />
                  </label>
                  <label>
                    {say('unit')}
                    <input className="nl-input" style={{ width: 58 }} value={setting.unit} maxLength={8} aria-label={say('unit')} onChange={(event) => change({ settings: at(part.settings, index, { unit: event.target.value }) })} />
                  </label>
                </div>
              ) : (
                <div>
                  <label>
                    {say('begin')}
                    <Select value={setting.value ? 'on' : 'off'} ariaLabel={say('begin')} options={[{ value: 'off', label: say('off') }, { value: 'on', label: say('on') }]} onChange={(value) => change({ settings: at(part.settings, index, { value: value === 'on' ? 1 : 0 }) })} />
                  </label>
                </div>
              )}
            </div>
          ))}
          <Button variant="ghost" icon={<Plus {...ICON_SMALL} />} disabled={part.settings.length >= MAX_SETTINGS} data-testid="own-add-setting" onClick={() => change({ settings: [...part.settings, { name: '', kind: 'number', unit: '', min: 0, max: 100, value: 0 }] })}>
            {say('addSetting')}
          </Button>
        </section>

        <section>
          <h3>{say('rules')}</h3>
          <ul className="nl-own__rules">
            {part.rules.map((rule, index) => (
              <li key={index} data-testid={`own-rule-${index}`} data-kind={rule.kind}>
                <strong>{names(rule.kind)}</strong>
                <IconButton label={say('remove')} icon={<Trash2 {...ICON_SMALL} />} data-testid={`own-rule-remove-${index}`} onClick={() => change({ rules: part.rules.filter((_, position) => position !== index) })} />
                <Sentence rule={rule} index={index} switched={part.settings[rule.setting]?.kind === 'switch'} pins={pinOptions} settings={settingOptions} onChange={(patch) => change({ rules: at(part.rules, index, patch) })} />
              </li>
            ))}
          </ul>
          <Select value={'' as RuleKind | ''} ariaLabel={say('addRule')} testId="own-add-rule" disabled={part.rules.length >= MAX_RULES} options={[{ value: '', label: say('addRule') }, ...Object.keys(RULE_NAMES).map((kind) => ({ value: kind as RuleKind, label: names(kind as RuleKind) }))]} onChange={(kind) => RULE_KINDS.includes(kind as RuleKind) && change({ rules: [...part.rules, newRule(kind as RuleKind, { a: firstPin(part, kind as RuleKind) })] })} />
        </section>
      </div>

      <aside className="nl-own__side">
        <MeshPreview bodies={bodies} label={say('preview')} />
        <p className="nl-own__name">{part.name || '—'}</p>
        {problems.length > 0 ? (
          <div className="nl-own__problems" data-testid="own-problems">
            <h4>
              <CircleAlert {...ICON_SMALL} />
              {say('fix')}
            </h4>
            <ul>
              {problems.slice(0, 5).map((problem, index) => (
                <li key={index}>{wrong(problem.code, { at: problem.at + 1, detail: problem.detail ?? '' })}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <Button variant="primary" icon={<ArrowRight {...ICON_SMALL} />} disabled={problems.length > 0 || !canAdd} data-testid="own-save-add" onClick={() => save(true)}>
          {say('saveAdd')}
        </Button>
        <Button variant="secondary" disabled={problems.length > 0} data-testid="own-save" onClick={() => save(false)}>
          {say('save')}
        </Button>
        <Button variant="ghost" icon={<ArrowLeft {...ICON_SMALL} />} data-testid="own-back" onClick={onDone}>
          {say('back')}
        </Button>
        {message && (
          <p className="nl-task__note" role="status" data-testid="own-message">
            {message}
          </p>
        )}
      </aside>
    </div>
  );
}

/** A new part is on the bench only once the library has taken it over. */
async function putOnBench(part: OwnPart): Promise<void> {
  const id = definitionIdOf(part);
  for (let waited = 0; waited < 100 && !libraryStore.getState().byId.has(id); waited += 1) await new Promise((done) => setTimeout(done, 50));
  // The part hangs at the pointer now: the bench is needed to put it down.
  uiStore.setState({ benchCard: null });
  addToProject(definitionFor(part));
}

const turned = (mesh: number[]): number[] => {
  const result: number[] = [];
  for (let at = 0; at < mesh.length; at += 3) result.push(mesh[at] as number, -(mesh[at + 2] as number), mesh[at + 1] as number);
  return result;
};

const firstPin = (part: OwnPart, kind: RuleKind): number => {
  const output = part.pins.findIndex((pin) => pin.role === 'output');
  return ['analog', 'digital', 'logic'].includes(kind) && output >= 0 ? output : 0;
};

function Sentence({ rule, index, switched, pins, settings, onChange }: { rule: OwnRule; index: number; switched: boolean; pins: { value: string; label: string }[]; settings: { value: string; label: string }[]; onChange(patch: Partial<OwnRule>): void }) {
  const say = useTexts(TEXT);
  const { language } = useT();
  const id = (name: string): string => `own-rule-${index}-${name}`;
  const pick = (name: 'a' | 'b' | 'control' | 'setting', options: { value: string; label: string }[]): ReactNode => (
    <Select value={options.some((option) => option.value === String(rule[name])) ? String(rule[name]) : ''} ariaLabel={name === 'setting' ? say('settingName') : say('pinName')} testId={id(name)} options={options.some((option) => option.value === String(rule[name])) ? options : [{ value: '', label: '—' }, ...options]} onChange={(value) => value !== '' && onChange({ [name]: Number(value) })} />
  );
  const count = (name: 'value' | 'ohms' | 'level' | 'low' | 'high'): ReactNode => <NumberField value={rule[name]} label={name} testId={id(name)} width={name === 'value' ? 82 : 58} onChange={(value) => onChange({ [name]: value })} />;
  const fields: Readonly<Record<string, () => ReactNode>> = {
    a: () => pick('a', pins),
    b: () => pick('b', pins),
    control: () => pick('control', pins),
    setting: () => pick('setting', settings),
    value: () => count('value'),
    ohms: () => count('ohms'),
    level: () => count('level'),
    low: () => count('low'),
    high: () => count('high'),
    above: () => <Select value={rule.above ? 'above' : 'below'} ariaLabel={say('above')} testId={id('above')} options={[{ value: 'above', label: say('above') }, { value: 'below', label: say('below') }]} onChange={(value) => onChange({ above: value === 'above' })} />,
    inverted: () => <Select value={rule.inverted ? 'low' : 'high'} ariaLabel="HIGH / LOW" testId={id('inverted')} options={[{ value: 'high', label: say('high') }, { value: 'low', label: say('low') }]} onChange={(value) => onChange({ inverted: value === 'low' })} />,
    formula: () => <input className="nl-input nl-own__formula" value={rule.formula} maxLength={200} spellCheck={false} aria-label={say('formula')} placeholder={language === 'en' ? 'A AND NOT B' : 'A VE DEĞİL B'} data-testid={id('formula')} onChange={(event) => onChange({ formula: event.target.value })} />,
  };
  const sentence = rule.kind === 'digital' && switched ? (['{a} çıkışı, {setting} açıkken {inverted} olur.', '{a} is {inverted} while {setting} is on.'] as const) : SENTENCES[rule.kind];
  return (
    <p className="nl-own__sentence">
      {sentence[language === 'en' ? 1 : 0].split(/(\{\w+\})/).map((piece, at) => {
        const field = /^\{(\w+)\}$/.exec(piece)?.[1];
        return field ? <span key={at}>{fields[field]?.()}</span> : piece;
      })}
    </p>
  );
}
