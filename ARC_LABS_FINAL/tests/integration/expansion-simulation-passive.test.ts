/**
 * Passive parts of the expansion packages in the reference circuit of their family: every part
 * bound to a family model is built into the circuit with the core's commands, solved by the real
 * engine and compared with the closed-form solution for the values its binding carries.
 */
import { PASSIVE_RECIPES } from '../support/family-circuits/passive';
import { describeFamilies } from '../support/family-runner';

describeFamilies('expansion-simulation-passive', 'Genişleme paketi – pasif parçaların aile devreleri', PASSIVE_RECIPES, {
  resistor: 23,
  capacitor: 55,
  inductor: 34,
  potentiometer: 9,
  thermistor: 4,
  fuse: 11,
  'fuse-resettable': 4,
  'resistor-network-sip': 4,
  'resistor-network-isolated': 3,
  crystal: 14,
  battery: 13,
  speaker: 3,
  'buzzer-passive': 1,
});
