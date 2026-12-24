/**
 * Gerçek zaman saatleri: RTClib (DS1307, DS3231, PCF8563 ve yazılım saati), virtuabotixRTC ve Ds1302.
 *
 * Tarih hesapları 1 Ocak 2000'den sayılan saniyelerle yapılır; saat yongaları BCD yazmaçlarıyla ve
 * gerçek veri yolu üzerinden ayarlanıp okunur.
 */

import type { SketchLibrary } from '../runtime.ts';

const RTCLIB: SketchLibrary = {
  headers: ['RTClib.h'],
  source: `
#include <notreda_registers.h>

#define SECONDS_PER_DAY 86400L
#define SECONDS_FROM_1970_TO_2000 946684800UL
#define DS1307_ADDRESS 0x68
#define DS3231_ADDRESS 0x68
#define PCF8563_ADDRESS 0x51

uint8_t __monthDays(int year, int month) {
  if (month == 2) return year % 4 == 0 ? 29 : 28;
  return month == 4 || month == 6 || month == 9 || month == 11 ? 30 : 31;
}
uint8_t __toBcd(uint8_t value) { return value + 6 * (value / 10); }
uint8_t __fromBcd(uint8_t value) { return value - 6 * (value >> 4); }
int __twoDigits(const char* text) { return (text[0] >= '0' && text[0] <= '9' ? text[0] - '0' : 0) * 10 + text[1] - '0'; }

class TimeSpan {
public:
  int32_t __seconds;
  TimeSpan(int32_t seconds = 0) { __seconds = seconds; }
  TimeSpan(int16_t days, int8_t hours, int8_t minutes, int8_t seconds) { __seconds = (int32_t)days * SECONDS_PER_DAY + (int32_t)hours * 3600 + (int32_t)minutes * 60 + seconds; }
  int16_t days() const { return __seconds / SECONDS_PER_DAY; }
  int8_t hours() const { return __seconds / 3600 % 24; }
  int8_t minutes() const { return __seconds / 60 % 60; }
  int8_t seconds() const { return __seconds % 60; }
  int32_t totalseconds() const { return __seconds; }
  TimeSpan operator+(const TimeSpan& other) const { return TimeSpan(__seconds + other.__seconds); }
  TimeSpan operator-(const TimeSpan& other) const { return TimeSpan(__seconds - other.__seconds); }
};

class DateTime {
public:
  enum timestampOpt { TIMESTAMP_FULL, TIMESTAMP_TIME, TIMESTAMP_DATE };
  uint8_t __year;
  uint8_t __month;
  uint8_t __day;
  uint8_t __hour;
  uint8_t __minute;
  uint8_t __second;
  void __set(int year, int month, int day, int hour, int minute, int second) {
    __year = year >= 2000 ? year - 2000 : year;
    __month = month;
    __day = day;
    __hour = hour;
    __minute = minute;
    __second = second;
  }
  DateTime(uint32_t unixSeconds = SECONDS_FROM_1970_TO_2000) {
    uint32_t left = unixSeconds - SECONDS_FROM_1970_TO_2000;
    __second = left % 60;
    left /= 60;
    __minute = left % 60;
    left /= 60;
    __hour = left % 24;
    int days = left / 24;
    __year = 0;
    while (days >= (__year % 4 == 0 ? 366 : 365)) {
      days -= __year % 4 == 0 ? 366 : 365;
      __year++;
    }
    __month = 1;
    while (days >= __monthDays(__year, __month)) {
      days -= __monthDays(__year, __month);
      __month++;
    }
    __day = days + 1;
  }
  DateTime(uint16_t year, uint8_t month, uint8_t day, uint8_t hour = 0, uint8_t minute = 0, uint8_t second = 0) { __set(year, month, day, hour, minute, second); }
  /** Derleyicinin __DATE__ ("Dec 23 2026") ve __TIME__ ("08:50:00") metinleri. */
  DateTime(const char* date, const char* time) {
    const char* names = "JanFebMarAprMayJunJulAugSepOctNovDec";
    int month = 1;
    for (int i = 0; i < 12; i++) {
      if (date[0] == names[i * 3] && date[1] == names[i * 3 + 1] && date[2] == names[i * 3 + 2]) month = i + 1;
    }
    __set(2000 + __twoDigits(date + 9), month, __twoDigits(date + 4), __twoDigits(time), __twoDigits(time + 3), __twoDigits(time + 6));
  }
  /** ISO 8601: "2026-12-23T08:50:00". */
  DateTime(const char* iso) { __set(2000 + __twoDigits(iso + 2), __twoDigits(iso + 5), __twoDigits(iso + 8), __twoDigits(iso + 11), __twoDigits(iso + 14), __twoDigits(iso + 17)); }
  DateTime(const DateTime& other) { __set(other.__year, other.__month, other.__day, other.__hour, other.__minute, other.__second); }
  bool isValid() const {
    return __year < 100 && __month >= 1 && __month <= 12 && __day >= 1 && __day <= __monthDays(__year, __month) && __hour < 24 && __minute < 60 && __second < 60;
  }
  uint16_t year() const { return 2000 + __year; }
  uint8_t month() const { return __month; }
  uint8_t day() const { return __day; }
  uint8_t hour() const { return __hour; }
  uint8_t twelveHour() const { return __hour == 0 || __hour == 12 ? 12 : __hour % 12; }
  uint8_t isPM() const { return __hour >= 12; }
  uint8_t minute() const { return __minute; }
  uint8_t second() const { return __second; }
  uint32_t __days() const {
    uint32_t days = __year * 365UL + (__year + 3) / 4 + __day - 1;
    for (int month = 1; month < __month; month++) days += __monthDays(__year, month);
    return days;
  }
  /** 0: pazar … 6: cumartesi. */
  uint8_t dayOfTheWeek() const { return (__days() + 6) % 7; }
  uint32_t secondstime() const { return ((__days() * 24UL + __hour) * 60 + __minute) * 60 + __second; }
  uint32_t unixtime() const { return secondstime() + SECONDS_FROM_1970_TO_2000; }
  /** Metindeki YYYY, YY, MMM, MM, DDD, DD, AP, hh, mm, ss kalıplarını değerleriyle değiştirir. */
  char* toString(char* text) const {
    const char* months = "JanFebMarAprMayJunJulAugSepOctNovDec";
    const char* days = "SunMonTueWedThuFriSat";
    bool half = strstr(text, "AP") != NULL || strstr(text, "ap") != NULL;
    int size = strlen(text);
    for (int i = 0; i < size - 1; i++) {
      if (text[i] == 'h' && text[i + 1] == 'h') __digits(text + i, half ? twelveHour() : __hour);
      else if (text[i] == 'm' && text[i + 1] == 'm') __digits(text + i, __minute);
      else if (text[i] == 's' && text[i + 1] == 's') __digits(text + i, __second);
      else if (text[i] == 'D' && text[i + 1] == 'D' && text[i + 2] == 'D') { for (int j = 0; j < 3; j++) text[i + j] = days[dayOfTheWeek() * 3 + j]; i += 2; }
      else if (text[i] == 'D' && text[i + 1] == 'D') __digits(text + i, __day);
      else if (text[i] == 'M' && text[i + 1] == 'M' && text[i + 2] == 'M') { for (int j = 0; j < 3; j++) text[i + j] = months[(__month - 1) * 3 + j]; i += 2; }
      else if (text[i] == 'M' && text[i + 1] == 'M') __digits(text + i, __month);
      else if (text[i] == 'Y' && text[i + 1] == 'Y' && text[i + 2] == 'Y' && text[i + 3] == 'Y') { __digits(text + i, 20); __digits(text + i + 2, __year); i += 3; }
      else if (text[i] == 'Y' && text[i + 1] == 'Y') __digits(text + i, __year);
      else if (text[i] == 'A' && text[i + 1] == 'P') { text[i] = isPM() ? 'P' : 'A'; text[i + 1] = 'M'; }
      else if (text[i] == 'a' && text[i + 1] == 'p') { text[i] = isPM() ? 'p' : 'a'; text[i + 1] = 'm'; }
    }
    return text;
  }
  void __digits(char* text, int value) const { text[0] = '0' + value / 10; text[1] = '0' + value % 10; }
  String timestamp(int form = TIMESTAMP_FULL) const {
    char buffer[25];
    if (form == TIMESTAMP_TIME) sprintf(buffer, "%02d:%02d:%02d", __hour, __minute, __second);
    else if (form == TIMESTAMP_DATE) sprintf(buffer, "%d-%02d-%02d", 2000 + __year, __month, __day);
    else sprintf(buffer, "%d-%02d-%02dT%02d:%02d:%02d", 2000 + __year, __month, __day, __hour, __minute, __second);
    return String(buffer);
  }
  DateTime operator+(const TimeSpan& span) const { return DateTime(unixtime() + span.totalseconds()); }
  DateTime operator-(const TimeSpan& span) const { return DateTime(unixtime() - span.totalseconds()); }
  TimeSpan operator-(const DateTime& right) const { return TimeSpan((int32_t)(unixtime() - right.unixtime())); }
  bool operator<(const DateTime& right) const { return unixtime() < right.unixtime(); }
  bool operator>(const DateTime& right) const { return unixtime() > right.unixtime(); }
  bool operator<=(const DateTime& right) const { return unixtime() <= right.unixtime(); }
  bool operator>=(const DateTime& right) const { return unixtime() >= right.unixtime(); }
  bool operator==(const DateTime& right) const { return unixtime() == right.unixtime(); }
  bool operator!=(const DateTime& right) const { return unixtime() != right.unixtime(); }
};

class __BcdClock : public __I2cDevice {
public:
  /** Saniyeden başlayan yedi yazmacı yazar: saniye, dakika, saat, haftanın günü, gün, ay, yıl. */
  void __adjust(uint8_t reg, const DateTime& time, uint8_t weekday) {
    __port->beginTransmission(__address);
    __port->write(reg);
    __port->write(__toBcd(time.second()));
    __port->write(__toBcd(time.minute()));
    __port->write(__toBcd(time.hour()));
    __port->write(weekday);
    __port->write(__toBcd(time.day()));
    __port->write(__toBcd(time.month()));
    __port->write(__toBcd(time.year() - 2000));
    __port->endTransmission();
  }
  DateTime __now(uint8_t reg) {
    if (!__read(reg, 7)) return DateTime(2000, 0, 0);
    uint8_t second = __fromBcd(__next() & 0x7F);
    uint8_t minute = __fromBcd(__next() & 0x7F);
    uint8_t hour = __fromBcd(__next() & 0x3F);
    __next();
    uint8_t day = __fromBcd(__next() & 0x3F);
    uint8_t month = __fromBcd(__next() & 0x1F);
    return DateTime((uint16_t)(2000 + __fromBcd(__next())), month, day, hour, minute, second);
  }
};

typedef enum { DS1307_OFF = 0x00, DS1307_ON = 0x80, DS1307_SquareWave1HZ = 0x10, DS1307_SquareWave4kHz = 0x11, DS1307_SquareWave8kHz = 0x12, DS1307_SquareWave32kHz = 0x13 } Ds1307SqwPinMode;
typedef enum { DS3231_OFF = 0x1C, DS3231_SquareWave1Hz = 0x00, DS3231_SquareWave1kHz = 0x08, DS3231_SquareWave4kHz = 0x10, DS3231_SquareWave8kHz = 0x18 } Ds3231SqwPinMode;
typedef enum { DS3231_A1_PerSecond = 0x0F, DS3231_A1_Second = 0x0E, DS3231_A1_Minute = 0x0C, DS3231_A1_Hour = 0x08, DS3231_A1_Date = 0x00, DS3231_A1_Day = 0x10 } Ds3231Alarm1Mode;
typedef enum { DS3231_A2_PerMinute = 0x7, DS3231_A2_Minute = 0x6, DS3231_A2_Hour = 0x4, DS3231_A2_Date = 0x0, DS3231_A2_Day = 0x8 } Ds3231Alarm2Mode;

class RTC_DS1307 : public __BcdClock {
public:
  bool begin(TwoWire* wire = &Wire) { return __start(wire, DS1307_ADDRESS); }
  void adjust(const DateTime& time) { __adjust(0x00, time, 0); }
  uint8_t isrunning() { return !(__read8(0x00) >> 7); }
  DateTime now() { return __now(0x00); }
  int readSqwPinMode() { return __read8(0x07) & 0x93; }
  void writeSqwPinMode(int mode) { __write8(0x07, mode); }
  uint8_t readnvram(uint8_t address) { return __read8(0x08 + address); }
  void writenvram(uint8_t address, uint8_t value) { __write8(0x08 + address, value); }
};

class RTC_DS3231 : public __BcdClock {
public:
  bool begin(TwoWire* wire = &Wire) { return __start(wire, DS3231_ADDRESS); }
  void adjust(const DateTime& time) {
    uint8_t weekday = time.dayOfTheWeek();
    __adjust(0x00, time, weekday == 0 ? 7 : weekday);
    __write8(0x0F, __read8(0x0F) & ~0x80);
  }
  bool lostPower() { return __read8(0x0F) >> 7; }
  DateTime now() { return __now(0x00); }
  float getTemperature() {
    if (!__read(0x11, 2)) return NAN;
    int8_t whole = __next();
    return whole + (__next() >> 6) * 0.25;
  }
  int readSqwPinMode() { return __read8(0x0E) & 0x1C; }
  void writeSqwPinMode(int mode) { __write8(0x0E, (__read8(0x0E) & ~0x1C) | mode); }
  void enable32K() { __write8(0x0F, __read8(0x0F) | 0x08); }
  void disable32K() { __write8(0x0F, __read8(0x0F) & ~0x08); }
  bool isEnabled32K() { return (__read8(0x0F) >> 3) & 1; }
  bool setAlarm1(const DateTime& time, int mode) {
    uint8_t control = __read8(0x0E);
    if (!(control & 0x04)) return false;
    uint8_t weekday = time.dayOfTheWeek() == 0 ? 7 : time.dayOfTheWeek();
    __port->beginTransmission(__address);
    __port->write(0x07);
    __port->write(__toBcd(time.second()) | ((mode & 0x01) << 7));
    __port->write(__toBcd(time.minute()) | ((mode & 0x02) << 6));
    __port->write(__toBcd(time.hour()) | ((mode & 0x04) << 5));
    __port->write((mode & 0x10 ? 0x40 | weekday : __toBcd(time.day())) | ((mode & 0x08) << 4));
    __port->endTransmission();
    return __write8(0x0E, control | 0x01);
  }
  bool setAlarm2(const DateTime& time, int mode) {
    uint8_t control = __read8(0x0E);
    if (!(control & 0x04)) return false;
    uint8_t weekday = time.dayOfTheWeek() == 0 ? 7 : time.dayOfTheWeek();
    __port->beginTransmission(__address);
    __port->write(0x0B);
    __port->write(__toBcd(time.minute()) | ((mode & 0x01) << 7));
    __port->write(__toBcd(time.hour()) | ((mode & 0x02) << 6));
    __port->write((mode & 0x08 ? 0x40 | weekday : __toBcd(time.day())) | ((mode & 0x04) << 5));
    __port->endTransmission();
    return __write8(0x0E, control | 0x02);
  }
  void disableAlarm(uint8_t number) { __write8(0x0E, __read8(0x0E) & ~(1 << (number - 1))); }
  void clearAlarm(uint8_t number) { __write8(0x0F, __read8(0x0F) & ~(1 << (number - 1))); }
  bool alarmFired(uint8_t number) { return (__read8(0x0F) >> (number - 1)) & 1; }
};

class RTC_PCF8563 : public __BcdClock {
public:
  bool begin(TwoWire* wire = &Wire) { return __start(wire, PCF8563_ADDRESS); }
  bool lostPower() { return __read8(0x02) >> 7; }
  uint8_t isrunning() { return !((__read8(0x00) >> 5) & 1); }
  void start() { __write8(0x00, __read8(0x00) & ~0x20); }
  void stop() { __write8(0x00, __read8(0x00) | 0x20); }
  /** Bu yongada gün, haftanın gününden önce gelir. */
  void adjust(const DateTime& time) {
    __port->beginTransmission(__address);
    __port->write(0x02);
    __port->write(__toBcd(time.second()));
    __port->write(__toBcd(time.minute()));
    __port->write(__toBcd(time.hour()));
    __port->write(__toBcd(time.day()));
    __port->write(time.dayOfTheWeek());
    __port->write(__toBcd(time.month()));
    __port->write(__toBcd(time.year() - 2000));
    __port->endTransmission();
  }
  DateTime now() {
    if (!__read(0x02, 7)) return DateTime(2000, 0, 0);
    uint8_t second = __fromBcd(__next() & 0x7F);
    uint8_t minute = __fromBcd(__next() & 0x7F);
    uint8_t hour = __fromBcd(__next() & 0x3F);
    uint8_t day = __fromBcd(__next() & 0x3F);
    __next();
    uint8_t month = __fromBcd(__next() & 0x1F);
    return DateTime((uint16_t)(2000 + __fromBcd(__next())), month, day, hour, minute, second);
  }
};

class RTC_Millis {
public:
  uint32_t __start;
  unsigned long __since;
  RTC_Millis() { __start = SECONDS_FROM_1970_TO_2000; __since = 0; }
  void begin(const DateTime& time) { adjust(time); }
  void adjust(const DateTime& time) { __start = time.unixtime(); __since = millis(); }
  DateTime now() { return DateTime((uint32_t)(__start + (millis() - __since) / 1000)); }
};

class RTC_Micros : public RTC_Millis {
public:
  void adjustDrift(int ppm) {}
};
`,
};

const DS1302_BASE: SketchLibrary = {
  headers: ['notreda_ds1302.h'],
  source: `
class __Ds1302 {
public:
  int __select;
  int __clock;
  int __data;
  void __pins(int select, int clock, int data) {
    __select = select;
    __clock = clock;
    __data = data;
  }
  void __prepare() {
    pinMode(__select, OUTPUT);
    pinMode(__clock, OUTPUT);
    pinMode(__data, INPUT);
    digitalWrite(__select, LOW);
    digitalWrite(__clock, LOW);
  }
  uint8_t __toBcd(uint8_t value) { return value + 6 * (value / 10); }
  uint8_t __fromBcd(uint8_t value) { return value - 6 * (value >> 4); }
  void __put(uint8_t value) {
    pinMode(__data, OUTPUT);
    for (int bit = 0; bit < 8; bit++) {
      digitalWrite(__data, (value >> bit) & 1);
      delayMicroseconds(1);
      digitalWrite(__clock, HIGH);
      delayMicroseconds(1);
      digitalWrite(__clock, LOW);
      delayMicroseconds(1);
    }
  }
  uint8_t __get() {
    uint8_t value = 0;
    pinMode(__data, INPUT);
    for (int bit = 0; bit < 8; bit++) {
      delayMicroseconds(1);
      if (digitalRead(__data)) value |= 1 << bit;
      digitalWrite(__clock, HIGH);
      delayMicroseconds(1);
      digitalWrite(__clock, LOW);
    }
    return value;
  }
  void __open(uint8_t command) {
    digitalWrite(__clock, LOW);
    digitalWrite(__select, HIGH);
    delayMicroseconds(4);
    __put(command);
  }
  void __close() { digitalWrite(__select, LOW); delayMicroseconds(4); }
  void __store(uint8_t reg, uint8_t value) { __open(0x80 | (reg << 1)); __put(value); __close(); }
  uint8_t __fetch(uint8_t reg) { __open(0x81 | (reg << 1)); uint8_t value = __get(); __close(); return value; }
  /** Saniye, dakika, saat, gün, ay, haftanın günü, yıl (ikişer basamak). */
  void __writeAll(uint8_t* values) {
    __store(7, 0x00);
    __open(0xBE);
    for (int i = 0; i < 7; i++) __put(__toBcd(values[i]));
    __put(0x80);
    __close();
  }
  void __readAll(uint8_t* values) {
    const uint8_t masks[7] = { 0x7F, 0x7F, 0x3F, 0x3F, 0x1F, 0x07, 0xFF };
    __open(0xBF);
    for (int i = 0; i < 7; i++) values[i] = __fromBcd(__get() & masks[i]);
    __close();
  }
};
`,
};

const VIRTUABOTIX: SketchLibrary = {
  headers: ['virtuabotixRTC.h'],
  source: `
#include <notreda_ds1302.h>

class virtuabotixRTC : public __Ds1302 {
public:
  uint8_t seconds;
  uint8_t minutes;
  uint8_t hours;
  uint8_t dayofweek;
  uint8_t dayofmonth;
  uint8_t month;
  int year;
  virtuabotixRTC(int clock, int data, int select) { __pins(select, clock, data); __prepare(); }
  void setDS1302Time(uint8_t second, uint8_t minute, uint8_t hour, uint8_t weekday, uint8_t day, uint8_t monthNumber, int fullYear) {
    uint8_t values[7] = { second, minute, hour, day, monthNumber, weekday, (uint8_t)(fullYear % 100) };
    __writeAll(values);
  }
  void updateTime() {
    uint8_t values[7];
    __readAll(values);
    seconds = values[0];
    minutes = values[1];
    hours = values[2];
    dayofmonth = values[3];
    month = values[4];
    dayofweek = values[5];
    year = 2000 + values[6];
  }
};
`,
};

const DS1302: SketchLibrary = {
  headers: ['Ds1302.h'],
  source: `
#include <notreda_ds1302.h>

class Ds1302 : public __Ds1302 {
public:
  struct DateTime { uint8_t year; uint8_t month; uint8_t day; uint8_t hour; uint8_t minute; uint8_t second; uint8_t dow; };
  enum MONTH { MONTH_SET_NONE, MONTH_JAN, MONTH_FEB, MONTH_MAR, MONTH_APR, MONTH_MAY, MONTH_JUN, MONTH_JUL, MONTH_AUG, MONTH_SEP, MONTH_OCT, MONTH_NOV, MONTH_DEC };
  enum DOW { DOW_SET_NONE, DOW_MON, DOW_TUE, DOW_WED, DOW_THU, DOW_FRI, DOW_SAT, DOW_SUN };
  Ds1302(int select, int clock, int data) { __pins(select, clock, data); }
  void init() { __prepare(); }
  bool isHalted() { return (__fetch(0) & 0x80) != 0; }
  void halt() { __store(7, 0x00); __store(0, 0x80); __store(7, 0x80); }
  void setDateTime(DateTime* time) {
    uint8_t values[7] = { time->second, time->minute, time->hour, time->day, time->month, time->dow, time->year };
    __writeAll(values);
  }
  void getDateTime(DateTime* time) {
    uint8_t values[7];
    __readAll(values);
    time->second = values[0];
    time->minute = values[1];
    time->hour = values[2];
    time->day = values[3];
    time->month = values[4];
    time->dow = values[5];
    time->year = values[6];
  }
};
`,
};

export const CLOCK_LIBRARIES: readonly SketchLibrary[] = [RTCLIB, DS1302_BASE, VIRTUABOTIX, DS1302];
