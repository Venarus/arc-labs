/**
 * Programs of the Arduino circuits. They are ordinary sketches: the learner reads them in the code tab,
 * changes them and runs them again.
 */
export const SKETCHES = {
  blink: `// LED'i saniyede bir yakıp söndürür.
const int LED = 13;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  digitalWrite(LED, HIGH);
  delay(500);
  digitalWrite(LED, LOW);
  delay(500);
}
`,

  button: `// Buton bırakılmışken LED yanar, basılınca söner.
const int BUTON = 4;
const int LED = 13;

void setup() {
  pinMode(BUTON, INPUT_PULLUP);  // İç çekme direnci: bırakılmış buton HIGH okunur.
  pinMode(LED, OUTPUT);
}

void loop() {
  int durum = digitalRead(BUTON);
  digitalWrite(LED, durum);
}
`,

  square: `// D13'te yaklaşık 1 kHz'lik kare dalga üretir.
const int CIKIS = 13;
const int YARIM_PERIYOT = 500;  // mikrosaniye

void setup() {
  pinMode(CIKIS, OUTPUT);
}

void loop() {
  digitalWrite(CIKIS, HIGH);
  delayMicroseconds(YARIM_PERIYOT);
  digitalWrite(CIKIS, LOW);
  delayMicroseconds(YARIM_PERIYOT);
}
`,

  pwm: `// D6'dan sabit görev oranlı PWM verir.
const int CIKIS = 6;
const int GOREV = 64;  // 0 (hep kapalı) - 255 (hep açık)

void setup() {
  pinMode(CIKIS, OUTPUT);
  analogWrite(CIKIS, GOREV);
}

void loop() {
  // Darbeleri zamanlayıcı üretir; programın yapacak işi kalmaz.
}
`,

  threshold: `// A0'daki gerilim 2,5 V'u geçince D13'ü yükseltir.
const int GIRIS = A0;
const int CIKIS = 13;
const int ESIK = 512;  // 1024 basamağın yarısı: 2,5 V

void setup() {
  pinMode(CIKIS, OUTPUT);
}

void loop() {
  int olcum = analogRead(GIRIS);
  if (olcum >= ESIK) {
    digitalWrite(CIKIS, HIGH);
  } else {
    digitalWrite(CIKIS, LOW);
  }
}
`,

  traffic: `// Trafik ışığı: kırmızı, kırmızı + sarı, yeşil, sarı.
const int KIRMIZI = 8;
const int SARI = 9;
const int YESIL = 10;

// Üç ışığı birlikte ayarlar ve verilen süre bekler.
void isiklar(int kirmizi, int sari, int yesil, int sure) {
  digitalWrite(KIRMIZI, kirmizi);
  digitalWrite(SARI, sari);
  digitalWrite(YESIL, yesil);
  delay(sure);
}

void setup() {
  pinMode(KIRMIZI, OUTPUT);
  pinMode(SARI, OUTPUT);
  pinMode(YESIL, OUTPUT);
}

void loop() {
  isiklar(HIGH, LOW, LOW, 1000);
  isiklar(HIGH, HIGH, LOW, 250);
  isiklar(LOW, LOW, HIGH, 1000);
  isiklar(LOW, HIGH, LOW, 250);
}
`,

  counter: `// Dört LED 0'dan 15'e ikili olarak sayar.
const int ILK_BACAK = 8;   // D8: 1'ler, D9: 2'ler, D10: 4'ler, D11: 8'ler
const int BIT_SAYISI = 4;

int sayi = 0;

void setup() {
  for (int bit = 0; bit < BIT_SAYISI; bit++) {
    pinMode(ILK_BACAK + bit, OUTPUT);
  }
}

void loop() {
  for (int bit = 0; bit < BIT_SAYISI; bit++) {
    digitalWrite(ILK_BACAK + bit, bitRead(sayi, bit));
  }
  delay(100);
  sayi++;
  if (sayi == 16) sayi = 0;
}
`,

  running: `// Altı LED'de gidip gelen ışık.
const int ILK = 2;
const int SON = 7;
const int ADIM = 100;  // milisaniye

void yak(int bacak) {
  digitalWrite(bacak, HIGH);
  delay(ADIM);
  digitalWrite(bacak, LOW);
}

void setup() {
  for (int bacak = ILK; bacak <= SON; bacak++) {
    pinMode(bacak, OUTPUT);
  }
}

void loop() {
  for (int bacak = ILK; bacak < SON; bacak++) yak(bacak);
  for (int bacak = SON; bacak > ILK; bacak--) yak(bacak);
}
`,

  tone: `// Buzzer'da orta oktavın la notasını çalar.
const int BUZZER = 6;
const int NOTA = 440;  // hertz

void setup() {
  tone(BUZZER, NOTA);
}

void loop() {
  // Sesi zamanlayıcı üretir; program başka iş yapabilir.
}
`,

  servo: `// Servo buton bırakılmışken bir konumda, basılıyken öteki konumda durur.
#include <Servo.h>

const int BUTON = 4;
const int ISARET = 9;

Servo motor;

void setup() {
  pinMode(BUTON, INPUT_PULLUP);
  motor.attach(ISARET);
}

void loop() {
  if (digitalRead(BUTON) == LOW) {
    motor.writeMicroseconds(2000);
  } else {
    motor.writeMicroseconds(1000);
  }
}
`,

  dimmer: `// Potansiyometre LED'in parlaklığını ayarlar.
const int AYAR = A0;
const int LED = 6;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  int olcum = analogRead(AYAR);      // 0 - 1023
  int parlaklik = olcum / 4;         // 0 - 255
  analogWrite(LED, parlaklik);
}
`,
} as const;
