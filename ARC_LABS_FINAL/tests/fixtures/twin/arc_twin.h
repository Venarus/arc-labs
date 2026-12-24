// Arc Labs digital twin: tells the levels of the wired pins over USB while the program runs unchanged.
#pragma once
#include <Arduino.h>
#include <Servo.h>
static const uint8_t arcDigital[] = {2, 6, 9, 13};
static const uint8_t arcAnalog[] = {A0};
static const uint8_t ARC_DIGITAL = 4;
static const uint8_t ARC_ANALOG = 1;
static char arcKind[4];
static int arcValue[4];
static bool arcDrives[4];
static char arcSaidKind[4];
static int arcSaid[4];
static int arcSaidAnalog[1];
static unsigned long arcTime = 0;
static unsigned long arcFull = 0;

// What a pin was told last: PWM, tone and servo pulses cannot be read back from the pin.
static void arcNote(int pin, char kind, int value) {
  for (uint8_t i = 0; i < ARC_DIGITAL; i++) {
    if (arcDigital[i] == pin) {
      arcKind[i] = kind;
      arcValue[i] = value;
    }
  }
}
static void arcPinMode(int pin, int mode) {
  for (uint8_t i = 0; i < ARC_DIGITAL; i++) if (arcDigital[i] == pin) arcDrives[i] = mode == OUTPUT;
  pinMode(pin, mode);
}
// digitalRead() would switch the PWM of a pin off, so the port is read itself.
static int arcLevel(uint8_t pin) {
#if defined(__AVR__)
  return (*portInputRegister(digitalPinToPort(pin)) & digitalPinToBitMask(pin)) ? 1 : 0;
#else
  return digitalRead(pin);
#endif
}
static void arcTell(bool &open, char kind, int pin, int value) {
  Serial.write(open ? ';' : '\x02');
  open = true;
  Serial.write(kind);
  Serial.print(pin);
  Serial.write('=');
  Serial.print(value);
}
static void arcTick() {
  unsigned long now = millis();
  if (now - arcTime < 60) return;
  arcTime = now;
  bool all = arcFull == 0 || now - arcFull >= 2000;
  if (all) arcFull = now;
  bool open = false;
  for (uint8_t i = 0; i < ARC_DIGITAL; i++) {
    char kind = arcKind[i] ? arcKind[i] : arcDrives[i] ? 'D' : 'I';
    int value = arcKind[i] ? arcValue[i] : arcLevel(arcDigital[i]);
    if (all || kind != arcSaidKind[i] || value != arcSaid[i]) {
      arcSaidKind[i] = kind;
      arcSaid[i] = value;
      arcTell(open, kind, arcDigital[i], value);
    }
  }
  for (uint8_t i = 0; i < ARC_ANALOG; i++) {
    int value = analogRead(arcAnalog[i]);
    if (all || abs(value - arcSaidAnalog[i]) >= 4) {
      arcSaidAnalog[i] = value;
      arcTell(open, 'A', arcAnalog[i], value);
    }
  }
  if (open) Serial.write('\x03');
}
static void arcDelay(unsigned long ms) {
  unsigned long begin = millis();
  do {
    arcTick();
    yield();
  } while (millis() - begin < ms);
}
static void arcDigitalWrite(int pin, int level) {
  arcNote(pin, 0, 0);
  digitalWrite(pin, level);
}
static void arcAnalogWrite(int pin, int value) {
  arcNote(pin, 'P', value);
  analogWrite(pin, value);
}
static void arcTone(int pin, unsigned int hz, unsigned long ms = 0) {
  arcNote(pin, 'T', hz);
  if (ms) tone(pin, hz, ms);
  else tone(pin, hz);
}
static void arcNoTone(int pin) {
  arcNote(pin, 0, 0);
  noTone(pin);
}
class ArcServo : public Servo {
  int arcPin = -1;

 public:
  int attach(int pin) {
    arcPin = pin;
    return Servo::attach(pin);
  }
  int attach(int pin, int low, int high) {
    arcPin = pin;
    return Servo::attach(pin, low, high);
  }
  void write(int angle) {
    Servo::write(angle);
    arcNote(arcPin, 'S', constrain(angle, 0, 180));
  }
};
#define Servo ArcServo
#define delay(ms) arcDelay(ms)
#define pinMode(pin, mode) arcPinMode(pin, mode)
#define digitalWrite(pin, level) arcDigitalWrite(pin, level)
#define analogWrite(pin, value) arcAnalogWrite(pin, value)
#define tone(...) arcTone(__VA_ARGS__)
#define noTone(pin) arcNoTone(pin)
