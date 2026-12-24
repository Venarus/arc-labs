/**
 * Puzzles: a circuit of the library with something missing. The player completes it with as few parts as
 * possible; whether it works is computed, so every way that works counts.
 */
import { applyCommand } from '@notreda/core/src/core/project/commands';
import type { ComponentDefinition, Project } from '@notreda/shared';
import type { Goal, Localized } from '../../../integration/simulation/goals';

export interface Puzzle {
  id: string;
  /** Circuit of the library the puzzle is made from. */
  circuitId: string;
  title: Localized;
  task: Localized;
  hint: Localized;
  /** Parts that are taken out. */
  remove: readonly string[];
  /** Wires between these two parts are taken out. */
  unplug?: readonly (readonly [string, string])[];
  goals: readonly Goal[];
  /** Parts the shortest known solution adds. */
  par: number;
  level: 1 | 2 | 3;
}

const pressed = (value: boolean) => ({ pressed: value });
const SAFE: Goal = { kind: 'safe', text: ['Hiçbir parça sınırını aşmıyor', 'No part is beyond its limits'] };

export const PUZZLES: readonly Puzzle[] = [
  {
    id: 'motoru-dondur',
    circuitId: 'dc-motor-anahtarla-calistirma',
    level: 1,
    title: ['Motor uyuyor', 'The motor sleeps'],
    task: ['Anahtar kapanınca motor dönsün, açılınca dursun.', 'The motor shall turn when the switch is closed and stop when it is open.'],
    hint: ['Akım nereden geliyor?', 'Where does the current come from?'],
    remove: ['BT1'],
    goals: [
      { kind: 'quantity', part: 'M1', quantity: 'motorSpeed', min: 50, magnitude: true, state: { SW1: { closed: true } }, text: ['Anahtar kapalıyken motor dönüyor', 'The motor turns with the switch closed'] },
      { kind: 'quantity', part: 'M1', quantity: 'motorSpeed', max: 1, magnitude: true, state: { SW1: { closed: false } }, text: ['Anahtar açıkken duruyor', 'It stands with the switch open'] },
    ],
    par: 1,
  },
  {
    id: 'ledi-koru',
    circuitId: 'led-on-direnci',
    level: 1,
    title: ['LED’i koru', 'Save the LED'],
    task: ['LED, 9 V pille yansın ama yanıp kül olmasın: akımı 5 ile 20 mA arasında kalsın.', 'The LED shall light from the 9 V battery without burning: 5 to 20 mA.'],
    hint: ['LED’in üzerinde yaklaşık 2 V kalır; geri kalan 7 V’u bir parça taşımalı.', 'About 2 V stay across the LED; something has to take the other 7 V.'],
    remove: ['R1'],
    goals: [{ kind: 'current', part: 'D1', min: 0.005, max: 0.02, text: ['LED akımı 5–20 mA', 'LED current 5–20 mA'] }, SAFE],
    par: 1,
  },
  {
    id: 'uc-volt',
    circuitId: 'seri-bagli-piller',
    level: 1,
    title: ['Üç volt gerek', 'Three volts wanted'],
    task: ['R1’in uçlarında 3 V olsun.', 'There shall be 3 V across R1.'],
    hint: ['Kalem pil 1,5 V’tur. Piller arka arkaya bağlanınca gerilimleri toplanır.', 'An AA cell has 1.5 V. In series the voltages add up.'],
    remove: ['BT2'],
    goals: [{ kind: 'voltage', plus: 'R1.1', minus: 'R1.2', min: 2.85, max: 3.15, text: ['R1 üzerinde 2,85–3,15 V', '2.85–3.15 V across R1'] }],
    par: 1,
  },
  {
    id: 'iki-anahtar-ve',
    circuitId: 'seri-butonlar-ve',
    level: 1,
    title: ['İkisi birden', 'Both of them'],
    task: ['LED yalnızca iki butona birden basılınca yansın.', 'The LED shall light only while both buttons are pressed.'],
    hint: ['Akımın her iki butondan da geçmesi gerekir. Yeni butonun adı SW2 olmalı.', 'The current has to pass through both buttons. The new button has to be SW2.'],
    remove: ['SW2'],
    goals: [
      { kind: 'lit', part: 'D1', state: { SW1: pressed(true), SW2: pressed(true) }, text: ['İkisi basılıyken yanıyor', 'It lights with both pressed'] },
      { kind: 'dark', part: 'D1', state: { SW1: pressed(true), SW2: pressed(false) }, text: ['Yalnız SW1 basılıyken sönük', 'Dark with SW1 alone'] },
      { kind: 'dark', part: 'D1', state: { SW1: pressed(false), SW2: pressed(true) }, text: ['Yalnız SW2 basılıyken sönük', 'Dark with SW2 alone'] },
    ],
    par: 1,
  },
  {
    id: 'iki-anahtar-veya',
    circuitId: 'paralel-butonlar-veya',
    level: 1,
    title: ['Hangisi olursa', 'Either will do'],
    task: ['Butonlardan herhangi birine basmak LED’i yaksın.', 'Pressing either button shall light the LED.'],
    hint: ['Akıma ikinci bir yol açın. Yeni butonun adı SW2 olmalı.', 'Give the current a second way. The new button has to be SW2.'],
    remove: ['SW2'],
    goals: [
      { kind: 'lit', part: 'D1', state: { SW1: pressed(true), SW2: pressed(false) }, text: ['SW1 yakıyor', 'SW1 lights it'] },
      { kind: 'lit', part: 'D1', state: { SW1: pressed(false), SW2: pressed(true) }, text: ['SW2 yakıyor', 'SW2 lights it'] },
      { kind: 'dark', part: 'D1', state: { SW1: pressed(false), SW2: pressed(false) }, text: ['Hiçbiri basılı değilken sönük', 'Dark with none pressed'] },
    ],
    par: 1,
  },
  {
    id: 'gerilimi-bol',
    circuitId: 'gerilim-bolucu',
    level: 2,
    title: ['Dokuzdan üç', 'Three out of nine'],
    task: ['R1’in alt ucunda 2,7 ile 3,3 V arası bir gerilim elde edin.', 'Get between 2.7 and 3.3 V at the lower end of R1.'],
    hint: ['İki direnç gerilimi değerleri oranında paylaşır. R1 10 kΩ; ötekine üçte bir düşmeli.', 'Two resistors share the voltage by their values. R1 is 10 kΩ; the other one shall get a third.'],
    remove: ['R2'],
    goals: [{ kind: 'voltage', plus: 'R1.2', minus: 'BT1.neg', min: 2.7, max: 3.3, text: ['Çıkışta 2,7–3,3 V', '2.7–3.3 V at the output'] }],
    par: 1,
  },
  {
    id: 'mavi-de-yansin',
    circuitId: 'paralel-ledler',
    level: 2,
    title: ['Mavi de yansın', 'Blue shall light too'],
    task: ['Kırmızı LED’in yanına, ondan etkilenmeyen ikinci bir LED (D2) ekleyin. İkisi de 5–20 mA çeksin.', 'Add a second LED (D2) that is not affected by the red one. Both shall carry 5–20 mA.'],
    hint: ['Paralel LED’lerin her birine ayrı bir ön direnç gerekir.', 'LEDs in parallel need a resistor each.'],
    remove: ['D2', 'R2'],
    goals: [
      { kind: 'current', part: 'D1', min: 0.005, max: 0.02, text: ['D1 akımı 5–20 mA', 'D1 carries 5–20 mA'] },
      { kind: 'current', part: 'D2', min: 0.005, max: 0.02, text: ['D2 akımı 5–20 mA', 'D2 carries 5–20 mA'] },
      SAFE,
    ],
    par: 2,
  },
  {
    id: 'merdiven-lambasi',
    circuitId: 'vaviyen-anahtar',
    level: 2,
    title: ['Merdiven lambası', 'Staircase light'],
    task: ['İki anahtar arasındaki kablolar kayıp. Lambayı her iki anahtar da açıp kapatabilsin; parça eklemeyin.', 'The wires between the switches are gone. Each switch shall turn the lamp on and off; add no part.'],
    hint: ['İki anahtarın karşılıklı uçlarını iki kabloyla bağlayın.', 'Join the outer contacts of both switches with two wires.'],
    remove: [],
    unplug: [['SW1', 'SW2']],
    goals: [
      { kind: 'lit', part: 'D1', state: { SW1: { position: '1' }, SW2: { position: '1' } }, text: ['İkisi de 1’de: yanıyor', 'Both at 1: on'] },
      { kind: 'dark', part: 'D1', state: { SW1: { position: '3' }, SW2: { position: '1' } }, text: ['Yalnız SW1 çevrilince sönüyor', 'Only SW1 turned: off'] },
      { kind: 'dark', part: 'D1', state: { SW1: { position: '1' }, SW2: { position: '3' } }, text: ['Yalnız SW2 çevrilince sönüyor', 'Only SW2 turned: off'] },
      { kind: 'lit', part: 'D1', state: { SW1: { position: '3' }, SW2: { position: '3' } }, text: ['İkisi de çevrilince yanıyor', 'Both turned: on'] },
    ],
    par: 0,
  },
  {
    id: 'ters-pil',
    circuitId: 'ters-kutup-korumasi',
    level: 2,
    title: ['Pil ters takılırsa', 'If the battery is the wrong way round'],
    task: ['Pil ters bağlandığında R1’den akım geçmesin, doğru bağlandığında geçsin.', 'No current shall flow through R1 with the battery reversed, and it shall flow with it right.'],
    hint: ['Akımı tek yönde geçiren bir parça arayın.', 'Look for a part that lets current pass one way only.'],
    remove: ['D1'],
    goals: [
      { kind: 'current', part: 'R1', min: 0.006, state: { SW1: { position: '1' }, SW2: { position: '1' } }, text: ['Doğru yönde en az 6 mA', 'At least 6 mA the right way'] },
      { kind: 'current', part: 'R1', max: 0.0001, state: { SW1: { position: '3' }, SW2: { position: '3' } }, text: ['Ters yönde akım yok', 'No current the wrong way'] },
    ],
    par: 1,
  },
  {
    id: 'sabit-bes-volt',
    circuitId: 'zener-regulatoru',
    level: 3,
    title: ['Pil bitse de beş volt', 'Five volts, whatever the battery does'],
    task: ['Pil 9 V’tan 8 V’a düşse de R2 üzerinde 4,8–5,4 V kalsın.', 'There shall be 4.8–5.4 V across R2 even when the battery drops from 9 to 8 V.'],
    hint: ['Bir diyot, ters yönde belirli bir gerilimde iletmeye başlar.', 'One kind of diode begins to conduct backwards at a certain voltage.'],
    remove: ['D1'],
    goals: [
      { kind: 'voltage', plus: 'R2.1', minus: 'R2.2', min: 4.8, max: 5.4, state: { BT1: { voltage: 9 } }, text: ['9 V pille 4,8–5,4 V', '4.8–5.4 V at 9 V'] },
      { kind: 'voltage', plus: 'R2.1', minus: 'R2.2', min: 4.8, max: 5.4, state: { BT1: { voltage: 8 } }, text: ['8 V pille 4,8–5,4 V', '4.8–5.4 V at 8 V'] },
      SAFE,
    ],
    par: 1,
  },
  {
    id: 'gece-lambasi',
    circuitId: 'karanlikta-yanan-led',
    level: 3,
    title: ['Karanlıkta yanan lamba', 'A light for the dark'],
    task: ['LED karanlıkta yansın, aydınlıkta sönsün. Eksik olan, zayıf bir akımla güçlü bir akımı yöneten parça.', 'The LED shall light in the dark and go out in the light. What is missing lets a small current command a large one.'],
    hint: ['NPN transistör: beyz gerilim bölücünün ortasına, kolektör LED’e, emiter eksiye.', 'An NPN transistor: base to the middle of the divider, collector to the LED, emitter to minus.'],
    remove: ['Q1'],
    goals: [
      { kind: 'lit', part: 'D1', min: 0.1, state: { R1: { illuminance: 1 } }, text: ['Karanlıkta yanıyor', 'On in the dark'] },
      { kind: 'dark', part: 'D1', state: { R1: { illuminance: 1000 } }, text: ['Aydınlıkta sönük', 'Off in the light'] },
      SAFE,
    ],
    par: 1,
  },
];

type Resolver = { resolve(definitionId: string): ComponentDefinition | undefined };

/** The circuit of a puzzle as the player gets it. */
export function preparePuzzle(project: Project, puzzle: Puzzle, resolver: Resolver['resolve']): Project {
  let next = project;
  const idOf = (reference: string): string | undefined => next.components.find((component) => component.reference === reference)?.id;
  for (const [one, other] of puzzle.unplug ?? []) {
    const pair = [idOf(one), idOf(other)];
    for (const wire of next.wires.filter((candidate) => pair.includes(candidate.from.componentId) && pair.includes(candidate.to.componentId) && candidate.from.componentId !== candidate.to.componentId)) {
      next = applyCommand(next, { type: 'connectivity/remove-wire', wireId: wire.id }, { resolver });
    }
  }
  for (const reference of puzzle.remove) {
    const componentId = idOf(reference);
    if (componentId) next = applyCommand(next, { type: 'component/remove', componentId }, { resolver });
  }
  return { ...next, name: puzzle.title[0] };
}

/** Parts that count: a breadboard and wires are free. */
export function countParts(project: Project, resolve: Resolver['resolve']): number {
  return project.components.filter((component) => {
    const category = resolve(component.definitionId)?.category;
    return category !== 'breadboards' && category !== 'wires';
  }).length;
}

/** Stars of a solved puzzle: three for the shortest solution, one star less for every part more, at least one. */
export const starsFor = (puzzle: Puzzle, added: number): number => Math.min(3, Math.max(1, 3 - Math.max(0, added - puzzle.par)));
