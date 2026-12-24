import { Box as BoxIcon, FileDown } from 'lucide-react';
import { useMemo, useState } from 'react';
import { currentBoard } from '../../../integration/eda/boardInfo';
import { useSession, useT } from '../../app/hooks';
import { bridge, setWorkspace } from '../../app/services';
import { Button, Switch } from '../../ui/controls';
import { ICON_SMALL } from '../../ui/icons';
import { BenchCard } from '../BenchCard';
import { useTexts } from '../texts';
import { buildEnclosure, DEFAULT_ENCLOSURE, volumeOf, writeStl, type EnclosureOptions, type Mesh } from './enclosure';
import { MeshPreview, type PreviewBody } from './MeshPreview';

const TEXT = {
  title: ['Kutu tasarımı', 'Enclosure'],
  none: ['Kutu, tasarladığınız karta göre yapılır. Önce PCB Tasarımı’nda parçaları yerleştirin.', 'The box is made for your board. Place the parts in PCB design first.'],
  toPcb: ['PCB Tasarımı’nı aç', 'Open PCB design'],
  wall: ['Duvar kalınlığı', 'Wall'],
  gap: ['Kart çevresinde boşluk', 'Room around the board'],
  lift: ['Kart altı yüksekliği', 'Height under the board'],
  headroom: ['Parçaların üstünde boşluk', 'Room above the parts'],
  light: ['Kapakta LED ve düğme delikleri', 'Holes in the lid for LEDs and buttons'],
  side: ['Kenardaki bağlantılar için açıklık', 'Openings for connectors at the edge'],
  size: ['Dış ölçü {size} mm · yaklaşık {mass} g PLA', 'Outside {size} mm · about {mass} g of PLA'],
  found: ['{openings} yan açıklık, {holes} kapak deliği, {spacers} ayak', '{openings} side openings, {holes} holes in the lid, {spacers} spacers'],
  base: ['Gövdeyi kaydet (STL)', 'Save the base (STL)'],
  lid: ['Kapağı kaydet (STL)', 'Save the lid (STL)'],
  saved: ['Kaydedildi: {path}', 'Saved: {path}'],
  failed: ['Kaydedilemedi: {reason}', 'Not saved: {reason}'],
  preview: ['Kutunun önizlemesi', 'Preview of the box'],
  note: ['Kapak dış yüzü tablaya gelecek biçimde kaydedilir; destek gerekmez. Basmadan önce konnektör ölçülerini gerçek parçayla karşılaştırın.', 'The lid is saved lying on its outer face; it needs no support. Compare the connectors with the real parts before printing.'],
} as const;

/** Density of PLA (g/cm³) and the share of a wall a printer fills. */
const PLA = 1.24;
const FILL = 0.75;

export function EnclosureCard() {
  const { locale } = useT();
  const say = useTexts(TEXT);
  const pcb = useSession((state) => state.document?.pcb);
  const name = useSession((state) => state.document?.name ?? '');
  const [options, setOptions] = useState<EnclosureOptions>(DEFAULT_ENCLOSURE);
  const [message, setMessage] = useState<string | null>(null);
  // The board is described by the PCB module; it changes with the PCB of the project.
  const board = useMemo(() => currentBoard(), [pcb]);
  const box = useMemo(() => (board ? buildEnclosure(board, options) : null), [board, options]);
  const bodies = useMemo<PreviewBody[]>(
    () => (box ? [{ mesh: box.base, color: '#b98a58', offset: [0, 0, 0] }, { mesh: box.lid, color: '#d8d6d0', offset: [0, box.size.length, box.size.height + 18], flipped: true }] : []),
    [box],
  );
  if (!board || !box) {
    return (
      <BenchCard id="enclosure" icon={<BoxIcon size={18} strokeWidth={1.6} />} title={say('title')}>
        <p>{say('none')}</p>
        <Button variant="primary" data-testid="enclosure-pcb" onClick={() => setWorkspace('pcb')}>
          {say('toPcb')}
        </Button>
      </BenchCard>
    );
  }
  const number = (value: number, digits = 1): string => value.toLocaleString(locale, { maximumFractionDigits: digits });
  const mass = ((volumeOf(box.base) + volumeOf(box.lid)) / 1000) * PLA * FILL;
  const save = async (mesh: Mesh, part: 'base' | 'lid'): Promise<void> => {
    const title = `${name} ${part === 'base' ? (locale.startsWith('en') ? 'base' : 'govde') : locale.startsWith('en') ? 'lid' : 'kapak'}`;
    const outcome = await bridge.project.exportFile({ suggestedName: title, extension: 'stl', formatLabel: say(part), content: writeStl(mesh, title) });
    if (!outcome.ok) setMessage(say('failed', { reason: outcome.error.message }));
    else if (outcome.value) setMessage(say('saved', { path: outcome.value.filePath }));
  };
  const field = (key: 'wall' | 'gap' | 'lift' | 'headroom', min: number, max: number, step: number) => (
    <label>
      <span>
        {say(key)}
        <b>{number(options[key])} mm</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={options[key]} data-testid={`enclosure-${key}`} onChange={(event) => setOptions({ ...options, [key]: Number(event.currentTarget.value) })} />
    </label>
  );
  return (
    <BenchCard id="enclosure" icon={<BoxIcon size={18} strokeWidth={1.6} />} title={say('title')} note={say('note')}>
      <div className="nl-enclosure" data-testid="enclosure" data-size={`${box.size.width.toFixed(1)}x${box.size.length.toFixed(1)}x${box.size.height.toFixed(1)}`}>
        <MeshPreview bodies={bodies} label={say('preview')} />
        <p className="nl-task__note">
          {say('size', { size: `${number(box.size.width)} × ${number(box.size.length)} × ${number(box.size.height)}`, mass: number(mass, 0) })}
          <br />
          {say('found', { openings: box.openings, holes: box.lidHoles, spacers: box.spacers })}
        </p>
        {field('wall', 1.2, 4, 0.2)}
        {field('gap', 0.5, 5, 0.5)}
        {field('lift', 2, 12, 0.5)}
        {field('headroom', 0, 30, 1)}
        <Switch checked={options.lightHoles} label={say('light')} testId="enclosure-light" onChange={(lightHoles) => setOptions({ ...options, lightHoles })} />
        <Switch checked={options.sideOpenings} label={say('side')} testId="enclosure-side" onChange={(sideOpenings) => setOptions({ ...options, sideOpenings })} />
        <div className="nl-card__actions">
          <Button variant="primary" icon={<FileDown {...ICON_SMALL} />} data-testid="enclosure-save-base" onClick={() => void save(box.base, 'base')}>
            {say('base')}
          </Button>
          <Button variant="primary" icon={<FileDown {...ICON_SMALL} />} data-testid="enclosure-save-lid" onClick={() => void save(box.lid, 'lid')}>
            {say('lid')}
          </Button>
        </div>
        {message && (
          <p className="nl-task__note" data-testid="enclosure-message">
            {message}
          </p>
        )}
      </div>
    </BenchCard>
  );
}
