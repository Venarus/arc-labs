/** Two cars that are ready to drive: one follows a line, one keeps away from walls. */
import type { CircuitPlan } from '../build/assemble';

type Language = 'tr' | 'en';
const pick = (language: Language, turkish: string, english: string): string => (language === 'en' ? english : turkish);

/**
 * Pins of the motor driver at the Arduino, the same for both cars. ENA and ENB carry their jumpers, as the
 * module is sold: the motors run at full speed or stand. (With PWM on them the speed can be set, but the
 * circuit is then computed several times slower than real time.)
 */
const DRIVE_NETS = {
  PIL: ['BT1.ppos', 'U1.p5'],
  ORTA: ['BT1.pneg', 'BT2.ppos'],
  GND: ['BT2.pneg', 'U1.p6', 'A1.gnd'],
  IN1: ['A1.d7', 'U1.p9'],
  IN2: ['A1.d8', 'U1.p10'],
  IN3: ['A1.d9', 'U1.p11'],
  IN4: ['A1.d10', 'U1.p12'],
  SOL1: ['U1.p1', 'M1.p1'],
  SOL2: ['U1.p2', 'M1.p2'],
  SAG1: ['U1.p3', 'M2.p1'],
  SAG2: ['U1.p4', 'M2.p2'],
} as const;

const DRIVE_PARTS = [
  { reference: 'A1', definitionId: 'board-arduino-uno-r3' },
  { reference: 'U1', definitionId: 'ntc.sen.l298n-module' },
  { reference: 'M1', definitionId: 'ntc.dmr.tt-gear-motor' },
  { reference: 'M2', definitionId: 'ntc.dmr.tt-gear-motor' },
  { reference: 'BT1', definitionId: 'ntc.pwr.bat-18650' },
  { reference: 'BT2', definitionId: 'ntc.pwr.bat-18650' },
];

/** The names a sketch uses, in the language of the learner. */
const words = (language: Language) => ({
  drive: pick(language, 'sur', 'drive'),
  left: pick(language, 'sol', 'left'),
  right: pick(language, 'sag', 'right'),
  FORWARD: pick(language, 'ILERI', 'FORWARD'),
  STOP: pick(language, 'DUR', 'STOP'),
  BACK: pick(language, 'GERI', 'BACK'),
});

const driveCode = (language: Language): string => {
  const w = words(language);
  return `const int IN1 = 7, IN2 = 8;    // ${pick(language, 'sol motor', 'left motor')}
const int IN3 = 9, IN4 = 10;   // ${pick(language, 'sağ motor', 'right motor')}
const int ${w.FORWARD} = 1, ${w.STOP} = 0, ${w.BACK} = -1;

// ${pick(language, 'İki tekerleğin yönü. ENA ve ENB köprüleri takılı: motorlar tam güçle döner.', 'Direction of both wheels. The jumpers of ENA and ENB are on: full power.')}
void ${w.drive}(int ${w.left}, int ${w.right}) {
  digitalWrite(IN1, ${w.left} > 0);
  digitalWrite(IN2, ${w.left} < 0);
  digitalWrite(IN3, ${w.right} > 0);
  digitalWrite(IN4, ${w.right} < 0);
}
`;
};

const OUTPUTS = '  for (int pin = IN1; pin <= IN4; pin++) pinMode(pin, OUTPUT);\n';

const lineSketch = (language: Language): string => {
  const w = words(language);
  const [seesLeft, seesRight] = [pick(language, 'solSiyah', 'blackLeft'), pick(language, 'sagSiyah', 'blackRight')];
  return `// ${pick(language, 'Çizgi izleyen robot: iki algılayıcı siyah bandın iki yanına bakar.', 'Line follower: two sensors look at both sides of the black tape.')}
const int S1 = 2, S2 = 4;      // ${pick(language, 'algılayıcı siyahta HIGH verir', 'a sensor gives HIGH over black')}
${driveCode(language)}
void setup() {
${OUTPUTS}}

void loop() {
  bool ${seesLeft} = digitalRead(S1);
  bool ${seesRight} = digitalRead(S2);
  if (${seesLeft} && !${seesRight}) ${w.drive}(${w.STOP}, ${w.FORWARD});       // ${pick(language, 'çizgi solda: sola dön', 'the line is at the left: turn left')}
  else if (${seesRight} && !${seesLeft}) ${w.drive}(${w.FORWARD}, ${w.STOP});  // ${pick(language, 'çizgi sağda: sağa dön', 'the line is at the right: turn right')}
  else ${w.drive}(${w.FORWARD}, ${w.FORWARD});
}
`;
};

const avoidSketch = (language: Language): string => {
  const w = words(language);
  const [distance, near, turnLeft, echo] = [pick(language, 'mesafe', 'distance'), pick(language, 'YAKIN', 'NEAR'), pick(language, 'solaDon', 'turnLeft'), pick(language, 'yanki', 'echo')];
  return `// ${pick(language, 'Engelden kaçan robot: önü kapanınca dönüp boş yöne gider.', 'Obstacle avoider: turns to the free side when something is ahead.')}
const int TRIG = 12, ECHO = 11;
const int ${near} = 25;          // cm
bool ${turnLeft} = true;

${driveCode(language)}
long ${distance}() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long ${echo} = pulseIn(ECHO, HIGH, 25000);
  return ${echo} == 0 ? 400 : ${echo} / 58;  // ${pick(language, 'mikrosaniye → cm', 'microseconds → cm')}
}

void setup() {
${OUTPUTS}  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
}

void loop() {
  if (${distance}() > ${near}) {
    ${w.drive}(${w.FORWARD}, ${w.FORWARD});
  } else {
    // ${pick(language, 'Önü açılana kadar yerinde döner; bir dahaki engelde öbür yana.', 'Turns on the spot until the way is free; next time to the other side.')}
    while (${distance}() < 50) {
      if (${turnLeft}) ${w.drive}(${w.BACK}, ${w.FORWARD});
      else ${w.drive}(${w.FORWARD}, ${w.BACK});
    }
    ${turnLeft} = !${turnLeft};
  }
}
`;
};

export type RobotKind = 'line' | 'avoid';

export const robotPlan = (kind: RobotKind, language: Language): CircuitPlan =>
  kind === 'line'
    ? {
        name: pick(language, 'Çizgi İzleyen Robot', 'Line Follower'),
        description: pick(language, 'İki TCRT5000 algılayıcı siyah bandı görür, Arduino iki motoru L298N ile sürer.', 'Two TCRT5000 sensors see the black tape, the Arduino drives two motors through an L298N.'),
        parts: [...DRIVE_PARTS, { reference: 'S1', definitionId: 'ntc.sen.tcrt5000-module' }, { reference: 'S2', definitionId: 'ntc.sen.tcrt5000-module' }],
        nets: { ...DRIVE_NETS, GND: [...DRIVE_NETS.GND, 'S1.p2', 'S2.p2'], '5V': ['A1.5v', 'S1.p1', 'S2.p1'], CIZGI_SOL: ['S1.p3', 'A1.d2'], CIZGI_SAG: ['S2.p3', 'A1.d4'] },
        rails: { plus: '5V', minus: 'GND' },
        sketches: { A1: lineSketch(language) },
        analysis: 'interactive',
      }
    : {
        name: pick(language, 'Engelden Kaçan Robot', 'Obstacle Avoider'),
        description: pick(language, 'HC-SR04 önündeki uzaklığı ölçer, Arduino engele yaklaşınca döner.', 'An HC-SR04 measures the way ahead, the Arduino turns before an obstacle.'),
        parts: [...DRIVE_PARTS, { reference: 'S1', definitionId: 'sensor-hc-sr04' }],
        nets: { ...DRIVE_NETS, GND: [...DRIVE_NETS.GND, 'S1.gnd'], '5V': ['A1.5v', 'S1.vcc'], TRIG: ['A1.d12', 'S1.trig'], ECHO: ['A1.d11', 'S1.echo'] },
        rails: { plus: '5V', minus: 'GND' },
        sketches: { A1: avoidSketch(language) },
        analysis: 'interactive',
      };

/** The track a car is made for. */
export const TRACK_FOR: Readonly<Record<RobotKind, string>> = { line: 'oval', avoid: 'arena' };
