/**
 * Semiconductors of the expansion packages in the reference circuit of their family: every part
 * bound to a family model is built into the circuit with the core's commands, solved by the real
 * engine and compared with the device law for the values its binding carries.
 */
import { describeFamilies } from '../support/family-runner';
import { SEMICONDUCTOR_RECIPES } from '../support/family-circuits/semiconductor';

describeFamilies('expansion-simulation-semiconductor', 'Genişleme paketi – yarı iletkenlerin aile devreleri', SEMICONDUCTOR_RECIPES, {
  'diode-rectifier': 25,
  'diode-small-signal': 13,
  'diode-schottky': 19,
  'diode-zener': 20,
  led: 14,
  'rgb-led': 1,
  'diode-dual': 9,
  'bridge-rectifier': 7,
  'clamp-bidirectional': 5,
  'bjt-npn': 70,
  'bjt-pnp': 55,
  'darlington-npn': 11,
  'darlington-pnp': 9,
  'mosfet-n': 70,
  'mosfet-p': 24,
  'jfet-n': 10,
  igbt: 7,
  scr: 9,
  triac: 15,
  optocoupler: 5,
});
