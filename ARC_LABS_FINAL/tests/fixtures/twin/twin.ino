#include "arc_twin.h"

Servo kol;
const int LED = 9;
void salla(Servo &hangi, int aci) {
  hangi.write(aci);
}
void arcUser_setup() {
  pinMode(LED, OUTPUT);
  pinMode(13, OUTPUT);
  pinMode(2, INPUT_PULLUP);
  kol.attach(6);
  Serial.begin(9600);
}
void arcUser_loop() {
  int v = analogRead(A0);
  analogWrite(LED, v / 4);
  digitalWrite(13, !digitalRead(2));
  salla(kol, map(v, 0, 1023, 0, 180));
  Serial.println(v);
  delay(200);
}

#undef delay
void setup() {
  arcUser_setup();
}
void loop() {
  arcUser_loop();
  arcTick();
}
