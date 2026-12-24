// Akıllı istasyon: sıcaklık ve nemi ekrana yazar, sıcaklığı LED halkasında gösterir.
// Potansiyometre servoyu çevirir, butona basınca buzzer öter, 30 dereceyi geçince LED yanar.
// Denemek için: çalışırken "Kontroller" sekmesinden sıcaklığı ve potansiyometreyi kaydırın.
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_NeoPixel.h>
#include <Servo.h>
#include <DHT.h>

const int DHT_PINI = 2;
const int BUTON = 3;
const int HALKA = 6;
const int BUZZER = 8;
const int SERVO = 9;
const int UYARI = 13;
const int POT = A0;
const float SINIR = 30.0;

Adafruit_SSD1306 ekran(128, 64, &Wire, -1);
Adafruit_NeoPixel halka(12, HALKA, NEO_GRB + NEO_KHZ800);
DHT dht(DHT_PINI, DHT22);
Servo servo;

float sicaklik = 0;
float nem = 0;
int aci = 0;
unsigned long sonOlcum = 0;
unsigned long sonEkran = 0;

void setup() {
  Serial.begin(9600);
  pinMode(BUTON, INPUT_PULLUP);
  pinMode(BUZZER, OUTPUT);
  pinMode(UYARI, OUTPUT);
  servo.attach(SERVO);
  halka.begin();
  dht.begin();
  if (!ekran.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println("Ekran bulunamadi");
  }
  ekran.setTextColor(SSD1306_WHITE);
  olc();
}

void loop() {
  // Potansiyometre servonun açısını belirler.
  aci = map(analogRead(POT), 0, 1023, 0, 180);
  servo.write(aci);

  // Butona basılıyken buzzer öter.
  if (digitalRead(BUTON) == LOW) {
    tone(BUZZER, 1000);
  } else {
    noTone(BUZZER);
  }

  if (millis() - sonOlcum >= 2000) {
    sonOlcum = millis();
    olc();
  }

  if (millis() - sonEkran >= 250) {
    sonEkran = millis();
    ekraniCiz();
    halkayiCiz();
  }
  delay(10);
}

void olc() {
  sicaklik = dht.readTemperature();
  nem = dht.readHumidity();
  digitalWrite(UYARI, sicaklik > SINIR ? HIGH : LOW);
  Serial.print("Sicaklik: ");
  Serial.print(sicaklik, 1);
  Serial.print(" C  Nem: %");
  Serial.println(nem, 0);
}

void ekraniCiz() {
  ekran.clearDisplay();
  ekran.setTextSize(1);
  ekran.setCursor(0, 0);
  ekran.print("Akilli istasyon");
  ekran.drawLine(0, 10, 127, 10, SSD1306_WHITE);
  ekran.setTextSize(2);
  ekran.setCursor(0, 17);
  ekran.print(sicaklik, 1);
  ekran.print(" C");
  ekran.setTextSize(1);
  ekran.setCursor(0, 40);
  ekran.print("Nem %");
  ekran.print(nem, 0);
  ekran.print("  Servo ");
  ekran.print(aci);
  ekran.drawRect(0, 54, 128, 9, SSD1306_WHITE);
  ekran.fillRect(2, 56, map(aci, 0, 180, 0, 124), 5, SSD1306_WHITE);
  ekran.display();
}

// Halkadaki her LED 3 derecedir: soğukta mavi, sıcakta kırmızı.
void halkayiCiz() {
  int yanan = constrain((int)(sicaklik / 3), 0, 12);
  halka.clear();
  for (int i = 0; i < yanan; i++) {
    halka.setPixelColor(i, halka.Color(i * 20, 60 - i * 5, 200 - i * 16));
  }
  halka.show();
}
