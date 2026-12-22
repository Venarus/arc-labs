/** Motor kitaplıkları: Servo, Stepper, AccelStepper ve 16 kanallı PWM sürücüsü. */

import { boardOf } from '../board.ts';
import type { SketchLibrary } from '../runtime.ts';

const SERVO: SketchLibrary = {
  headers: ['Servo.h', 'ESP32Servo.h'],
  source: `
void __servoPulse(int pin, int us, int hz);
void __servoStop(int pin);

class Servo {
public:
  int __pin;
  int __us;
  int __low;
  int __high;
  int __hz;
  Servo() { __pin = -1; __us = 1500; __low = 544; __high = 2400; __hz = 50; }
  uint8_t attach(int pin, int low = 544, int high = 2400) {
    __pin = pin;
    __low = low;
    __high = high;
    __servoPulse(pin, __us, __hz);
    return 1;
  }
  void detach() { if (__pin >= 0) __servoStop(__pin); __pin = -1; }
  void write(int value) {
    if (value < 200) writeMicroseconds(map(constrain(value, 0, 180), 0, 180, __low, __high));
    else writeMicroseconds(value);
  }
  void writeMicroseconds(int us) { __us = constrain(us, __low, __high); if (__pin >= 0) __servoPulse(__pin, __us, __hz); }
  int read() { return map(__us + 1, __low, __high, 0, 180); }
  int readMicroseconds() { return __us; }
  bool attached() { return __pin >= 0; }
  void setPeriodHertz(int hz) { __hz = hz; }
};

class ESP32PWM {
public:
  static void allocateTimer(int timer) {}
};
`,
  natives: {
    __servoPulse: (vm, [pin, us, hz]) => boardOf(vm).wave(boardOf(vm).pin(pin), Math.round(1e12 / hz), us * 1_000_000),
    __servoStop: (vm, [pin]) => boardOf(vm).stopWave(boardOf(vm).pin(pin)),
  },
};

const STEPPER: SketchLibrary = {
  headers: ['Stepper.h'],
  source: `
class Stepper {
public:
  int __steps;
  int __wires;
  int __pins[5];
  int __phase;
  unsigned long __gap;
  unsigned long __last;
  Stepper(int steps, int a, int b) { __prepare(steps, 2, a, b, -1, -1, -1); }
  Stepper(int steps, int a, int b, int c, int d) { __prepare(steps, 4, a, b, c, d, -1); }
  Stepper(int steps, int a, int b, int c, int d, int e) { __prepare(steps, 5, a, b, c, d, e); }
  void __prepare(int steps, int wires, int a, int b, int c, int d, int e) {
    __steps = steps;
    __wires = wires;
    __pins[0] = a; __pins[1] = b; __pins[2] = c; __pins[3] = d; __pins[4] = e;
    __phase = 0;
    __last = 0;
    __gap = 1000;
    for (int i = 0; i < wires; i++) pinMode(__pins[i], OUTPUT);
  }
  void setSpeed(long rpm) { __gap = 60L * 1000L * 1000L / __steps / rpm; }
  int version() { return 5; }
  void step(int count) {
    int left = abs(count);
    while (left > 0) {
      unsigned long passed = micros() - __last;
      if (passed < __gap) {
        unsigned long rest = __gap - passed;
        if (rest >= 1000) delay(rest / 1000);
        delayMicroseconds(rest % 1000);
      }
      __last = micros();
      __phase += count > 0 ? 1 : -1;
      if (__phase >= __steps) __phase = 0;
      if (__phase < 0) __phase = __steps - 1;
      left--;
      __energize(__wires == 5 ? __phase % 10 : __phase % 4);
    }
  }
  void __energize(int phase) {
    static const byte four[4] = { 0b1010, 0b0110, 0b0101, 0b1001 };
    static const byte two[4] = { 0b01, 0b11, 0b10, 0b00 };
    static const byte five[10] = { 0b01101, 0b01001, 0b01011, 0b01010, 0b11010, 0b10010, 0b10110, 0b10100, 0b10101, 0b00101 };
    byte pattern = __wires == 5 ? five[phase] : __wires == 4 ? four[phase] : two[phase];
    for (int i = 0; i < __wires; i++) digitalWrite(__pins[i], (pattern >> (__wires - 1 - i)) & 1);
  }
};
`,
};

const ACCEL_STEPPER: SketchLibrary = {
  headers: ['AccelStepper.h'],
  source: `
class AccelStepper {
public:
  enum { FUNCTION = 0, DRIVER = 1, FULL2WIRE = 2, FULL3WIRE = 3, FULL4WIRE = 4, HALF3WIRE = 6, HALF4WIRE = 8 };
  int __kind;
  int __pins[4];
  bool __inverted[4];
  long __position;
  long __target;
  float __speed;
  float __maxSpeed;
  float __acceleration;
  long __n;
  float __c0;
  float __cn;
  float __cmin;
  bool __clockwise;
  unsigned long __gap;
  unsigned long __last;
  int __enable;
  bool __enableInverted;
  AccelStepper(int kind = 4, int a = 2, int b = 3, int c = 4, int d = 5, bool enable = true) {
    __kind = kind;
    __pins[0] = a; __pins[1] = b; __pins[2] = c; __pins[3] = d;
    for (int i = 0; i < 4; i++) __inverted[i] = false;
    __position = 0; __target = 0; __speed = 0; __maxSpeed = 1; __acceleration = 0; __n = 0;
    __c0 = 0; __cn = 0; __cmin = 1000000; __clockwise = false; __gap = 0; __last = 0; __enable = -1; __enableInverted = false;
    if (enable) enableOutputs();
    setAcceleration(1);
  }
  int __count() { return __kind == DRIVER || __kind == FULL2WIRE ? 2 : __kind == FULL3WIRE || __kind == HALF3WIRE ? 3 : 4; }
  void enableOutputs() {
    for (int i = 0; i < __count(); i++) pinMode(__pins[i], OUTPUT);
    if (__enable >= 0) { pinMode(__enable, OUTPUT); digitalWrite(__enable, !__enableInverted); }
  }
  void disableOutputs() { __out(0); if (__enable >= 0) digitalWrite(__enable, __enableInverted); }
  void setEnablePin(int pin = 255) { __enable = pin == 255 ? -1 : pin; if (__enable >= 0) enableOutputs(); }
  void setPinsInverted(bool direction = false, bool step = false, bool enable = false) { __inverted[0] = step; __inverted[1] = direction; __enableInverted = enable; }
  void setMinPulseWidth(unsigned int us) {}
  long distanceToGo() { return __target - __position; }
  long targetPosition() { return __target; }
  long currentPosition() { return __position; }
  void setCurrentPosition(long position) { __position = position; __target = position; __n = 0; __gap = 0; __speed = 0; }
  void moveTo(long target) { if (__target != target) { __target = target; __plan(); } }
  void move(long relative) { moveTo(__position + relative); }
  bool isRunning() { return !(__speed == 0 && __target == __position); }
  float speed() { return __speed; }
  float maxSpeed() { return __maxSpeed; }
  void setMaxSpeed(float speed) {
    if (speed < 0) speed = -speed;
    if (__maxSpeed != speed) {
      __maxSpeed = speed;
      __cmin = 1000000.0 / speed;
      if (__n > 0) { __n = (long)((__speed * __speed) / (2.0 * __acceleration)); __plan(); }
    }
  }
  void setAcceleration(float value) {
    if (value == 0) return;
    if (value < 0) value = -value;
    if (__acceleration != value) {
      if (__acceleration > 0) __n = __n * (__acceleration / value);
      __c0 = 0.676 * sqrt(2.0 / value) * 1000000.0;
      __acceleration = value;
      __plan();
    }
  }
  void setSpeed(float speed) {
    if (speed == __speed) return;
    speed = constrain(speed, -__maxSpeed, __maxSpeed);
    if (speed == 0) __gap = 0;
    else { __gap = fabs(1000000.0 / speed); __clockwise = speed > 0; }
    __speed = speed;
  }
  void __plan() {
    long distance = distanceToGo();
    long toStop = (long)((__speed * __speed) / (2.0 * __acceleration));
    if (distance == 0 && toStop <= 1) { __gap = 0; __speed = 0; __n = 0; return; }
    if (distance > 0) {
      if (__n > 0) { if (toStop >= distance || !__clockwise) __n = -toStop; }
      else if (__n < 0) { if (toStop < distance && __clockwise) __n = -__n; }
    } else if (distance < 0) {
      if (__n > 0) { if (toStop >= -distance || __clockwise) __n = -toStop; }
      else if (__n < 0) { if (toStop < -distance && !__clockwise) __n = -__n; }
    }
    if (__n == 0) { __cn = __c0; __clockwise = distance > 0; }
    else { __cn = __cn - ((2.0 * __cn) / ((4.0 * __n) + 1)); if (__cn < __cmin) __cn = __cmin; }
    __n++;
    __gap = __cn;
    __speed = 1000000.0 / __cn;
    if (!__clockwise) __speed = -__speed;
  }
  bool runSpeed() {
    if (__gap == 0) return false;
    unsigned long now = micros();
    if (now - __last < __gap) return false;
    __position += __clockwise ? 1 : -1;
    __step(__position);
    __last = now;
    return true;
  }
  bool run() { if (runSpeed()) __plan(); return __speed != 0 || distanceToGo() != 0; }
  void runToPosition() { while (run()) {} }
  void runToNewPosition(long position) { moveTo(position); runToPosition(); }
  bool runSpeedToPosition() {
    if (__target == __position) return false;
    __clockwise = __target > __position;
    return runSpeed();
  }
  void stop() {
    if (__speed == 0) return;
    long toStop = (long)((__speed * __speed) / (2.0 * __acceleration)) + 1;
    move(__speed > 0 ? toStop : -toStop);
  }
  void __out(int mask) { for (int i = 0; i < __count(); i++) digitalWrite(__pins[i], ((mask >> i) & 1) != __inverted[i]); }
  void __step(long step) {
    static const byte full2[4] = { 0b10, 0b11, 0b01, 0b00 };
    static const byte full3[3] = { 0b001, 0b010, 0b100 };
    static const byte half3[6] = { 0b001, 0b011, 0b010, 0b110, 0b100, 0b101 };
    static const byte full4[4] = { 0b0101, 0b0110, 0b1010, 0b1001 };
    static const byte half4[8] = { 0b0001, 0b0101, 0b0100, 0b0110, 0b0010, 0b1010, 0b1000, 0b1001 };
    if (__kind == DRIVER) {
      int direction = __clockwise ? 2 : 0;
      __out(direction);
      __out(direction | 1);
      delayMicroseconds(1);
      __out(direction);
    } else if (__kind == FULL2WIRE) __out(full2[step & 3]);
    else if (__kind == FULL3WIRE) __out(full3[((step % 3) + 3) % 3]);
    else if (__kind == HALF3WIRE) __out(half3[((step % 6) + 6) % 6]);
    else if (__kind == HALF4WIRE) __out(half4[step & 7]);
    else __out(full4[step & 3]);
  }
};
`,
};

const PWM_DRIVER: SketchLibrary = {
  headers: ['Adafruit_PWMServoDriver.h'],
  source: `
#include <Wire.h>
class Adafruit_PWMServoDriver {
public:
  int __address;
  unsigned long __oscillator;
  float __hz;
  Adafruit_PWMServoDriver(uint8_t address = 0x40) { __address = address; __oscillator = 27000000; __hz = 1000; }
  void __write(uint8_t reg, uint8_t value) { Wire.beginTransmission(__address); Wire.write(reg); Wire.write(value); Wire.endTransmission(); }
  uint8_t __read(uint8_t reg) { Wire.beginTransmission(__address); Wire.write(reg); Wire.endTransmission(); Wire.requestFrom(__address, 1); return Wire.read(); }
  bool begin(uint8_t prescale = 0) { Wire.begin(); reset(); setPWMFreq(1000); return true; }
  void reset() { __write(0x00, 0x80); delay(10); }
  void sleep() { __write(0x00, __read(0x00) | 0x10); delay(5); }
  void wakeup() { __write(0x00, __read(0x00) & ~0x10); }
  void setOscillatorFrequency(unsigned long hz) { __oscillator = hz; }
  void setPWMFreq(float hz) {
    __hz = constrain(hz, 1, 3500);
    float value = __oscillator / (__hz * 4096.0) + 0.5 - 1;
    uint8_t prescale = (uint8_t)constrain(value, 3, 255);
    uint8_t mode = __read(0x00);
    __write(0x00, (mode & ~0x80) | 0x10);
    __write(0xFE, prescale);
    __write(0x00, mode & ~0x10);
    delay(5);
    __write(0x00, (mode & ~0x10) | 0xA0);
  }
  uint8_t setPWM(uint8_t channel, uint16_t on, uint16_t off) {
    Wire.beginTransmission(__address);
    Wire.write(0x06 + 4 * channel);
    Wire.write(on & 0xFF); Wire.write(on >> 8);
    Wire.write(off & 0xFF); Wire.write(off >> 8);
    return Wire.endTransmission();
  }
  void setPin(uint8_t channel, uint16_t value, bool invert = false) {
    value = min(value, 4095);
    if (invert) value = 4095 - value;
    if (value == 4095) setPWM(channel, 4096, 0);
    else if (value == 0) setPWM(channel, 0, 4096);
    else setPWM(channel, 0, value);
  }
  void writeMicroseconds(uint8_t channel, uint16_t us) {
    float tick = 1000000.0 * (__read(0xFE) + 1) / __oscillator;
    setPWM(channel, 0, us / tick);
  }
};
`,
};

export const ACTUATOR_LIBRARIES: readonly SketchLibrary[] = [SERVO, STEPPER, ACCEL_STEPPER, PWM_DRIVER];
