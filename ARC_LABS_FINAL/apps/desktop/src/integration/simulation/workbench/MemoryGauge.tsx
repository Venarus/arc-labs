/** How much of the memory of the real board the program would take. */
import { MemoryStick } from 'lucide-react';
import { useMemo } from 'react';
import { sketchMemory } from '@notreda/simulation';
import { useTexts as useWords } from '../../../renderer/tools/texts';
import { ICON_SMALL } from '../../../renderer/ui/icons';
import { useTexts } from './environment';

const TEXT = {
  flash: ['Program', 'Program'],
  ram: ['Değişkenler', 'Variables'],
  tip: ['Gerçek kartta kaplayacağı yerin tahmini. Program: {flash} / {flashLimit} bayt, değişkenler: {ram} / {ramLimit} bayt.', 'Estimate of what it takes on the real board. Program: {flash} of {flashLimit} bytes, variables: {ram} of {ramLimit} bytes.'],
  full: ['Program bu karta sığmaz', 'The program does not fit this board'],
  tight: ['Değişkenlere az yer kaldı: yığın taşabilir', 'Little room is left for variables: the stack may overflow'],
  texts: ['Metinler {bytes} bayt RAM tutuyor; F("…") ile yazarsanız boşalır', 'Texts take {bytes} bytes of RAM; written as F("…") they do not'],
} as const;

export function MemoryGauge({ modelId, source }: { modelId: string; source: string }) {
  const { locale } = useTexts();
  const say = useWords(TEXT);
  const memory = useMemo(() => sketchMemory(modelId, source), [modelId, source]);
  if (!memory) return null;
  const number = (value: number): string => value.toLocaleString(locale === 'en' ? 'en-US' : 'tr-TR');
  const flash = memory.flash.used / memory.flash.limit;
  const ram = memory.ram.used / memory.ram.limit;
  const percent = (share: number): string => `%${Math.max(1, Math.round(share * 100))}`;
  const shown = (share: number): string => (locale === 'en' ? `${percent(share).slice(1)}%` : percent(share));
  const advice = flash > 1 || ram > 1 ? say('full') : ram > 0.75 ? say('tight') : ram > 0.5 && memory.texts > 100 ? say('texts', { bytes: number(memory.texts) }) : null;
  return (
    <span
      className="nl-memory"
      data-testid="sim-code-memory"
      data-flash={memory.flash.used}
      data-ram={memory.ram.used}
      data-tone={flash > 1 || ram > 1 ? 'error' : advice ? 'warning' : 'ok'}
      title={say('tip', { flash: number(memory.flash.used), flashLimit: number(memory.flash.limit), ram: number(memory.ram.used), ramLimit: number(memory.ram.limit) })}
    >
      <MemoryStick {...ICON_SMALL} />
      {say('flash')} ≈ {shown(flash)}
      <meter min={0} max={1} value={Math.min(1, flash)} />
      {say('ram')} ≈ {shown(ram)}
      <meter min={0} max={1} value={Math.min(1, ram)} />
      {advice && <em>{advice}</em>}
    </span>
  );
}
