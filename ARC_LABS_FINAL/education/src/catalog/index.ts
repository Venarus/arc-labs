import type { CategoryInfo, CircuitRecipe } from '../builder/types';
import { AC_FILTRE } from './ac-filtre';
import { ARDUINO } from './arduino';
import { DIYOT } from './diyot';
import { GUC } from './guc';
import { KONDANSATOR_BOBIN } from './kondansator-bobin';
import { LED_ANAHTAR } from './led-anahtar';
import { MOTOR_ROLE } from './motor-role';
import { OLCME } from './olcme';
import { OPAMP } from './opamp';
import { PILOT } from './pilot';
import { SAYISAL } from './sayisal';
import { SENSOR } from './sensor';
import { TEMEL_DC } from './temel-dc';
import { TRANSISTOR_CIRCUITS } from './transistor';
import { ZAMANLAYICI } from './zamanlayici';

export const CATEGORIES: CategoryInfo[] = [
  { id: 'temel-dc', name: 'Temel DC Devreleri', description: 'Ohm kanunu, seri ve paralel bağlantı, gerilim ve akım bölücüler, Kirchhoff kanunları.' },
  { id: 'olcme', name: 'Ölçme ve Laboratuvar Aletleri', description: 'Multimetre, osiloskop, fonksiyon üreteci ve ayarlı güç kaynağı ile ölçme.' },
  { id: 'led-anahtar', name: 'LED, Buton ve Anahtarlar', description: 'LED sürme, ön direnç hesabı, buton ve anahtar bağlantıları.' },
  { id: 'kondansator-bobin', name: 'Kondansatör, Bobin ve Zaman Sabitleri', description: 'RC ve RL devrelerinde dolma, boşalma ve zaman sabiti.' },
  { id: 'ac-filtre', name: 'AC Devreler ve Süzgeçler', description: 'Alçak, yüksek ve bant geçiren süzgeçler, rezonans, frekans tepkisi.' },
  { id: 'diyot', name: 'Diyot Uygulamaları', description: 'Doğrultucular, zener regülatörü, kırpıcı ve kenetleyici devreler.' },
  { id: 'transistor', name: 'Transistörlü Devreler', description: 'Anahtarlama, kutuplama, yükselteç katları, MOSFET ve JFET uygulamaları.' },
  { id: 'opamp', name: 'İşlemsel Yükselteçler', description: 'Eviren, evirmeyen, toplayıcı ve fark yükselteçleri, karşılaştırıcılar, aktif süzgeçler.' },
  { id: 'zamanlayici', name: '555 Zamanlayıcı ve Osilatörler', description: 'Kararsız ve tek kararlı çalışma, darbe genişlik modülasyonu.' },
  { id: 'guc', name: 'Güç Kaynakları ve Regülasyon', description: 'Doğrultma, süzme ve doğrusal regülatörler.' },
  { id: 'sayisal', name: 'Sayısal Elektronik', description: 'Lojik kapılar, birleşik devreler, flip-floplar, sayıcılar ve kaydediciler.' },
  { id: 'sensor', name: 'Sensör Devreleri', description: 'Işık, sıcaklık, manyetik alan ve hareket algılayıcıları.' },
  { id: 'motor-role', name: 'Motor, Röle ve Güç Elemanları', description: 'DC motor ve röle sürme, tristör, triyak ve optokuplör.' },
  { id: 'arduino', name: 'Arduino Uygulamaları', description: 'Arduino Uno ve Nano ile giriş, çıkış ve analog ölçme.' },
];

const SUBJECTS: CircuitRecipe[] = [...TEMEL_DC, ...LED_ANAHTAR, ...KONDANSATOR_BOBIN, ...AC_FILTRE, ...DIYOT, ...TRANSISTOR_CIRCUITS, ...OPAMP, ...ZAMANLAYICI, ...GUC, ...SAYISAL, ...SENSOR, ...MOTOR_ROLE, ...ARDUINO, ...OLCME];

export const RECIPES: CircuitRecipe[] = [...SUBJECTS, ...PILOT.filter((recipe) => !SUBJECTS.some((other) => other.id === recipe.id))];
