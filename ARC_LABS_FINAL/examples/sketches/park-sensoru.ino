// Park sensörü: uzaklığı ölçer, santimetre olarak gösterir; yaklaştıkça renk değişir ve buzzer sıklaşır.
// Denemek için: çalışırken "Kontroller" sekmesinden algılayıcının uzaklığını kaydırın.
#include <TM1637Display.h>

const int SAAT = 2;     // Gösterge CLK
const int VERI = 3;     // Gösterge DIO
const int YESIL = 4;
const int SARI = 5;
const int KIRMIZI = 6;
const int BUZZER = 8;
const int TRIG = 9;
const int ECHO = 10;

const int UZAK = 60;    // cm: bundan uzakta yeşil
const int YAKIN = 25;   // cm: bundan yakında kırmızı

TM1637Display gosterge(SAAT, VERI);
unsigned long sonBip = 0;

void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  pinMode(YESIL, OUTPUT);
  pinMode(SARI, OUTPUT);
  pinMode(KIRMIZI, OUTPUT);
  pinMode(BUZZER, OUTPUT);
  gosterge.setBrightness(7);
}

void loop() {
  int uzaklik = olc();
  gosterge.showNumberDec(uzaklik);
  digitalWrite(YESIL, uzaklik > UZAK);
  digitalWrite(SARI, uzaklik <= UZAK && uzaklik > YAKIN);
  digitalWrite(KIRMIZI, uzaklik <= YAKIN);

  // Uzaklık azaldıkça iki bip arası kısalır; yeşilde susar.
  if (uzaklik <= UZAK && millis() - sonBip >= (unsigned long)uzaklik * 15) {
    sonBip = millis();
    tone(BUZZER, 2000, 60);
    Serial.print("Uzaklik: ");
    Serial.print(uzaklik);
    Serial.println(" cm");
  }
  delay(50);
}

// Ses gidip dönerken 1 cm yaklaşık 58 mikrosaniye sürer.
int olc() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  unsigned long sure = pulseIn(ECHO, HIGH, 30000);
  return sure == 0 ? 400 : sure / 58;
}
