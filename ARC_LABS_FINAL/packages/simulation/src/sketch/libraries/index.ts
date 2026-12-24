/**
 * Defterin (sketch) kullanabildiği kütüphaneler.
 *
 * Yeni bir kütüphane eklemek için bu klasörde bir `SketchLibrary` tanımlayın ve aşağıdaki listeye
 * ekleyin; başlık adları, kaynak metni ve yerel (JavaScript) işlevler tek yerde durur. Yazmaçlı bir
 * I²C yongası için `registers.ts` içindeki `__I2cDevice` tabanından türetin. Adı `notreda_` ile
 * başlayan başlıklar yalnız kitaplıkların kendi kullanımı içindir; kullanıcıya listelenmez.
 */

import type { SketchLibrary } from '../runtime.ts';
import type { BoardProfile } from '../profiles.ts';
import { ACTUATOR_LIBRARIES } from './actuators.ts';
import { busLibraries } from './buses.ts';
import { CHARACTER_LIBRARIES } from './characters.ts';
import { CLIMATE_LIBRARIES } from './climate.ts';
import { CLOCK_LIBRARIES } from './clocks.ts';
import { GRAPHICS_LIBRARIES } from './graphics.ts';
import { MEASUREMENT_LIBRARIES } from './measurement.ts';
import { MODULE_LIBRARIES } from './modules.ts';
import { MOTION_LIBRARIES } from './motion.ts';
import { networkLibraries } from './network.ts';
import { REGISTER_LIBRARIES } from './registers.ts';
import { SENSOR_LIBRARIES } from './sensors.ts';

export function librariesFor(profile: BoardProfile): SketchLibrary[] {
  return [
    ...busLibraries(profile),
    ...ACTUATOR_LIBRARIES,
    ...CHARACTER_LIBRARIES,
    ...SENSOR_LIBRARIES,
    ...GRAPHICS_LIBRARIES,
    ...REGISTER_LIBRARIES,
    ...CLIMATE_LIBRARIES,
    ...MOTION_LIBRARIES,
    ...MEASUREMENT_LIBRARIES,
    ...CLOCK_LIBRARIES,
    ...MODULE_LIBRARIES,
    ...networkLibraries(profile),
  ];
}
