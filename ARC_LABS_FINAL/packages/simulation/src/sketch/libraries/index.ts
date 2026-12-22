/**
 * Defterin (sketch) kullanabildiği kütüphaneler.
 *
 * Yeni bir kütüphane eklemek için bu klasörde bir `SketchLibrary` tanımlayın ve aşağıdaki listeye
 * ekleyin; başlık adları, kaynak metni ve yerel (JavaScript) işlevler tek yerde durur.
 */

import type { SketchLibrary } from '../runtime.ts';
import type { BoardProfile } from '../profiles.ts';
import { ACTUATOR_LIBRARIES } from './actuators.ts';
import { busLibraries } from './buses.ts';
import { CHARACTER_LIBRARIES } from './characters.ts';

export function librariesFor(profile: BoardProfile): SketchLibrary[] {
  return [...busLibraries(profile), ...ACTUATOR_LIBRARIES, ...CHARACTER_LIBRARIES];
}
