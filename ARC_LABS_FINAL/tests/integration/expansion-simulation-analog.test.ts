/**
 * Analog integrated circuits and electromechanical parts of the expansion packages in the reference
 * circuit of their family: every part bound to a family model is built into the circuit with the
 * core's commands, solved by the real engine and compared with the closed-form solution for the
 * values its binding carries.
 */
import { ANALOG_RECIPES } from '../support/family-circuits/analog';
import { describeFamilies } from '../support/family-runner';

describeFamilies('expansion-simulation-analog', 'Genişleme paketi – analog tümdevrelerin ve elektromekanik parçaların aile devreleri', ANALOG_RECIPES, {
  opamp: 35,
  lm358: 53,
  lm324: 31,
  comparator: 1,
  lm393: 5,
  lm339: 4,
  ne555: 9,
  ne556: 3,
  'instrumentation-amplifier': 12,
  'linear-regulator': 35,
  'adjustable-regulator': 10,
  'negative-linear-regulator': 2,
  'negative-adjustable-regulator': 1,
  l293d: 1,
  l298: 1,
  uln2003a: 1,
  uln2803a: 2,
  'analog-switch-quad': 5,
  'analog-mux-8': 4,
  'analog-mux-dual-4': 4,
  'analog-mux-triple-2': 4,
  'dc-motor': 16,
  'servo-motor': 6,
  'clock-source': 6,
  'push-button-4pin': 2,
  'switch-spdt': 1,
  'switch-dpdt': 2,
  'switch-dpst': 1,
  'dip-switch-12': 4,
  'seven-segment': 1,
});
