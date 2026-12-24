/**
 * Hazır modüllerin yaygın kütüphaneleri: RC522 kart okuyucu, NEO-6M konum alıcısı, DFPlayer Mini,
 * PCF8574 ve MCP23017 kapı genişleticileri, L298N motor sürücüsü.
 *
 * Hepsi modülün gerçek hattını kullanır (SPI, seri kapı, I²C ya da sayısal uçlar); yanıt, çalışma
 * alanındaki parçanın kendisinden gelir.
 */

import type { SketchLibrary } from '../runtime.ts';

/** `miguelbalboa/rfid` kitaplığının MIFARE Classic 1K ile kullanılan bölümü. */
const MFRC522: SketchLibrary = {
  headers: ['MFRC522.h'],
  source: `
#include <SPI.h>

class MFRC522 {
public:
  enum PCD_Register {
    CommandReg = 0x02, ComIEnReg = 0x04, DivIEnReg = 0x06, ComIrqReg = 0x08, DivIrqReg = 0x0A, ErrorReg = 0x0C,
    Status1Reg = 0x0E, Status2Reg = 0x10, FIFODataReg = 0x12, FIFOLevelReg = 0x14, WaterLevelReg = 0x16,
    ControlReg = 0x18, BitFramingReg = 0x1A, CollReg = 0x1C, ModeReg = 0x22, TxModeReg = 0x24, RxModeReg = 0x26,
    TxControlReg = 0x28, TxASKReg = 0x2A, CRCResultRegH = 0x42, CRCResultRegL = 0x44, ModWidthReg = 0x48,
    RFCfgReg = 0x4C, TModeReg = 0x54, TPrescalerReg = 0x56, TReloadRegH = 0x58, TReloadRegL = 0x5A, VersionReg = 0x6E
  };
  enum PCD_Command {
    PCD_Idle = 0x00, PCD_Mem = 0x01, PCD_GenerateRandomID = 0x02, PCD_CalcCRC = 0x03, PCD_Transmit = 0x04,
    PCD_NoCmdChange = 0x07, PCD_Receive = 0x08, PCD_Transceive = 0x0C, PCD_MFAuthent = 0x0E, PCD_SoftReset = 0x0F
  };
  enum PCD_RxGain {
    RxGain_18dB = 0x00, RxGain_23dB = 0x10, RxGain_33dB = 0x40, RxGain_38dB = 0x50, RxGain_43dB = 0x60,
    RxGain_48dB = 0x70, RxGain_min = 0x00, RxGain_avg = 0x40, RxGain_max = 0x70
  };
  enum PICC_Command {
    PICC_CMD_REQA = 0x26, PICC_CMD_WUPA = 0x52, PICC_CMD_CT = 0x88, PICC_CMD_SEL_CL1 = 0x93, PICC_CMD_SEL_CL2 = 0x95,
    PICC_CMD_SEL_CL3 = 0x97, PICC_CMD_HLTA = 0x50, PICC_CMD_RATS = 0xE0, PICC_CMD_MF_AUTH_KEY_A = 0x60,
    PICC_CMD_MF_AUTH_KEY_B = 0x61, PICC_CMD_MF_READ = 0x30, PICC_CMD_MF_WRITE = 0xA0, PICC_CMD_MF_DECREMENT = 0xC0,
    PICC_CMD_MF_INCREMENT = 0xC1, PICC_CMD_MF_RESTORE = 0xC2, PICC_CMD_MF_TRANSFER = 0xB0, PICC_CMD_UL_WRITE = 0xA2
  };
  enum MIFARE_Misc { MF_ACK = 0xA, MF_KEY_SIZE = 6 };
  enum PICC_Type {
    PICC_TYPE_UNKNOWN, PICC_TYPE_ISO_14443_4, PICC_TYPE_ISO_18092, PICC_TYPE_MIFARE_MINI, PICC_TYPE_MIFARE_1K,
    PICC_TYPE_MIFARE_4K, PICC_TYPE_MIFARE_UL, PICC_TYPE_MIFARE_PLUS, PICC_TYPE_MIFARE_DESFIRE, PICC_TYPE_TNP3XXX,
    PICC_TYPE_NOT_COMPLETE = 0xFF
  };
  enum StatusCode {
    STATUS_OK, STATUS_ERROR, STATUS_COLLISION, STATUS_TIMEOUT, STATUS_NO_ROOM, STATUS_INTERNAL_ERROR, STATUS_INVALID,
    STATUS_CRC_WRONG, STATUS_MIFARE_NACK = 0xFF
  };
  struct Uid { byte size; byte uidByte[10]; byte sak; };
  struct MIFARE_Key { byte keyByte[6]; };

  Uid uid;

  MFRC522() { __select = 10; __reset = 255; __speed = 4000000; }
  MFRC522(byte resetPowerDownPin) { __select = 10; __reset = resetPowerDownPin; __speed = 4000000; }
  MFRC522(byte chipSelectPin, byte resetPowerDownPin) { __select = chipSelectPin; __reset = resetPowerDownPin; __speed = 4000000; }

  void PCD_WriteRegister(byte reg, byte value) {
    __open();
    SPI.transfer(reg);
    SPI.transfer(value);
    __close();
  }
  void PCD_WriteRegister(byte reg, byte count, byte* values) {
    __open();
    SPI.transfer(reg);
    for (byte i = 0; i < count; i++) SPI.transfer(values[i]);
    __close();
  }
  byte PCD_ReadRegister(byte reg) {
    __open();
    SPI.transfer(0x80 | reg);
    byte value = SPI.transfer(0);
    __close();
    return value;
  }
  void PCD_ReadRegister(byte reg, byte count, byte* values, byte rxAlign = 0) {
    if (count == 0) return;
    byte address = 0x80 | reg;
    __open();
    SPI.transfer(address);
    for (byte i = 0; i < count - 1; i++) values[i] = SPI.transfer(address);
    values[count - 1] = SPI.transfer(0);
    __close();
  }
  void PCD_SetRegisterBitMask(byte reg, byte mask) { PCD_WriteRegister(reg, PCD_ReadRegister(reg) | mask); }
  void PCD_ClearRegisterBitMask(byte reg, byte mask) { PCD_WriteRegister(reg, PCD_ReadRegister(reg) & (~mask)); }

  StatusCode PCD_CalculateCRC(byte* data, byte length, byte* result) {
    PCD_WriteRegister(CommandReg, PCD_Idle);
    PCD_WriteRegister(DivIrqReg, 0x04);
    PCD_WriteRegister(FIFOLevelReg, 0x80);
    PCD_WriteRegister(FIFODataReg, length, data);
    PCD_WriteRegister(CommandReg, PCD_CalcCRC);
    unsigned long start = millis();
    while (millis() - start < 89) {
      if (PCD_ReadRegister(DivIrqReg) & 0x04) {
        PCD_WriteRegister(CommandReg, PCD_Idle);
        result[0] = PCD_ReadRegister(CRCResultRegL);
        result[1] = PCD_ReadRegister(CRCResultRegH);
        return STATUS_OK;
      }
    }
    return STATUS_TIMEOUT;
  }

  void PCD_Init() {
    pinMode(__select, OUTPUT);
    digitalWrite(__select, HIGH);
    bool hard = false;
    if (__reset != 255) {
      pinMode(__reset, INPUT);
      if (digitalRead(__reset) == LOW) {
        pinMode(__reset, OUTPUT);
        digitalWrite(__reset, LOW);
        delayMicroseconds(2);
        digitalWrite(__reset, HIGH);
        delay(50);
        hard = true;
      }
    }
    if (!hard) PCD_Reset();
    PCD_WriteRegister(TxModeReg, 0x00);
    PCD_WriteRegister(RxModeReg, 0x00);
    PCD_WriteRegister(ModWidthReg, 0x26);
    PCD_WriteRegister(TModeReg, 0x80);
    PCD_WriteRegister(TPrescalerReg, 0xA9);
    PCD_WriteRegister(TReloadRegH, 0x03);
    PCD_WriteRegister(TReloadRegL, 0xE8);
    PCD_WriteRegister(TxASKReg, 0x40);
    PCD_WriteRegister(ModeReg, 0x3D);
    PCD_AntennaOn();
  }
  void PCD_Init(byte resetPowerDownPin) { __reset = resetPowerDownPin; PCD_Init(); }
  void PCD_Init(byte chipSelectPin, byte resetPowerDownPin) { __select = chipSelectPin; __reset = resetPowerDownPin; PCD_Init(); }
  void PCD_Reset() {
    PCD_WriteRegister(CommandReg, PCD_SoftReset);
    byte count = 0;
    do {
      delay(50);
    } while ((PCD_ReadRegister(CommandReg) & 0x10) && (++count) < 3);
  }
  void PCD_AntennaOn() {
    byte value = PCD_ReadRegister(TxControlReg);
    if ((value & 0x03) != 0x03) PCD_WriteRegister(TxControlReg, value | 0x03);
  }
  void PCD_AntennaOff() { PCD_ClearRegisterBitMask(TxControlReg, 0x03); }
  byte PCD_GetAntennaGain() { return PCD_ReadRegister(RFCfgReg) & 0x70; }
  void PCD_SetAntennaGain(byte mask) {
    PCD_ClearRegisterBitMask(RFCfgReg, 0x70);
    PCD_SetRegisterBitMask(RFCfgReg, mask & 0x70);
  }
  void PCD_SoftPowerDown() { PCD_SetRegisterBitMask(CommandReg, 0x10); }
  void PCD_SoftPowerUp() { PCD_ClearRegisterBitMask(CommandReg, 0x10); }

  StatusCode PCD_TransceiveData(byte* sendData, byte sendLen, byte* backData, byte* backLen, byte* validBits = NULL, byte rxAlign = 0, bool checkCRC = false) {
    return PCD_CommunicateWithPICC(PCD_Transceive, 0x30, sendData, sendLen, backData, backLen, validBits, rxAlign, checkCRC);
  }
  StatusCode PCD_CommunicateWithPICC(byte command, byte waitIRq, byte* sendData, byte sendLen, byte* backData = NULL, byte* backLen = NULL, byte* validBits = NULL, byte rxAlign = 0, bool checkCRC = false) {
    byte txLastBits = validBits ? *validBits : 0;
    PCD_WriteRegister(CommandReg, PCD_Idle);
    PCD_WriteRegister(ComIrqReg, 0x7F);
    PCD_WriteRegister(FIFOLevelReg, 0x80);
    PCD_WriteRegister(FIFODataReg, sendLen, sendData);
    PCD_WriteRegister(BitFramingReg, (rxAlign << 4) + txLastBits);
    PCD_WriteRegister(CommandReg, command);
    if (command == PCD_Transceive) PCD_SetRegisterBitMask(BitFramingReg, 0x80);
    unsigned long start = millis();
    bool done = false;
    while (!done && millis() - start < 36) {
      byte flags = PCD_ReadRegister(ComIrqReg);
      if (flags & waitIRq) done = true;
      else if (flags & 0x01) return STATUS_TIMEOUT;
      else delayMicroseconds(40);
    }
    if (!done) return STATUS_TIMEOUT;
    byte errors = PCD_ReadRegister(ErrorReg);
    if (errors & 0x13) return STATUS_ERROR;
    byte lastBits = 0;
    if (backData != NULL && backLen != NULL) {
      byte count = PCD_ReadRegister(FIFOLevelReg);
      if (count > *backLen) return STATUS_NO_ROOM;
      *backLen = count;
      PCD_ReadRegister(FIFODataReg, count, backData, rxAlign);
      lastBits = PCD_ReadRegister(ControlReg) & 0x07;
      if (validBits != NULL) *validBits = lastBits;
    }
    if (errors & 0x08) return STATUS_COLLISION;
    if (backData != NULL && backLen != NULL && checkCRC) {
      if (*backLen == 1 && lastBits == 4) return STATUS_MIFARE_NACK;
      if (*backLen < 2 || lastBits != 0) return STATUS_CRC_WRONG;
      byte control[2];
      StatusCode status = PCD_CalculateCRC(backData, *backLen - 2, control);
      if (status != STATUS_OK) return status;
      if (backData[*backLen - 2] != control[0] || backData[*backLen - 1] != control[1]) return STATUS_CRC_WRONG;
    }
    return STATUS_OK;
  }

  StatusCode PICC_RequestA(byte* bufferATQA, byte* bufferSize) { return PICC_REQA_or_WUPA(PICC_CMD_REQA, bufferATQA, bufferSize); }
  StatusCode PICC_WakeupA(byte* bufferATQA, byte* bufferSize) { return PICC_REQA_or_WUPA(PICC_CMD_WUPA, bufferATQA, bufferSize); }
  StatusCode PICC_REQA_or_WUPA(byte command, byte* bufferATQA, byte* bufferSize) {
    if (bufferATQA == NULL || *bufferSize < 2) return STATUS_NO_ROOM;
    PCD_ClearRegisterBitMask(CollReg, 0x80);
    byte validBits = 7;
    StatusCode status = PCD_TransceiveData(&command, 1, bufferATQA, bufferSize, &validBits);
    if (status != STATUS_OK) return status;
    if (*bufferSize != 2 || validBits != 0) return STATUS_ERROR;
    return STATUS_OK;
  }
  StatusCode PICC_Select(Uid* target, byte validBits = 0) {
    byte buffer[9];
    buffer[0] = PICC_CMD_SEL_CL1;
    buffer[1] = 0x20;
    PCD_ClearRegisterBitMask(CollReg, 0x80);
    byte answer[5];
    byte count = 5;
    StatusCode status = PCD_TransceiveData(buffer, 2, answer, &count);
    if (status != STATUS_OK) return status;
    if (count != 5) return STATUS_ERROR;
    if ((answer[0] ^ answer[1] ^ answer[2] ^ answer[3]) != answer[4]) return STATUS_ERROR;
    buffer[1] = 0x70;
    for (byte i = 0; i < 5; i++) buffer[2 + i] = answer[i];
    status = PCD_CalculateCRC(buffer, 7, &buffer[7]);
    if (status != STATUS_OK) return status;
    byte select[3];
    count = 3;
    status = PCD_TransceiveData(buffer, 9, select, &count, NULL, 0, true);
    if (status != STATUS_OK) return status;
    target->size = 4;
    for (byte i = 0; i < 4; i++) target->uidByte[i] = answer[i];
    target->sak = select[0];
    return STATUS_OK;
  }
  StatusCode PICC_HaltA() {
    byte buffer[4];
    buffer[0] = PICC_CMD_HLTA;
    buffer[1] = 0;
    StatusCode result = PCD_CalculateCRC(buffer, 2, &buffer[2]);
    if (result != STATUS_OK) return result;
    result = PCD_TransceiveData(buffer, 4, NULL, NULL);
    if (result == STATUS_TIMEOUT) return STATUS_OK;
    if (result == STATUS_OK) return STATUS_ERROR;
    return result;
  }

  StatusCode PCD_Authenticate(byte command, byte blockAddr, MIFARE_Key* key, Uid* target) {
    byte sendData[12];
    sendData[0] = command;
    sendData[1] = blockAddr;
    for (byte i = 0; i < 6; i++) sendData[2 + i] = key->keyByte[i];
    for (byte i = 0; i < 4; i++) sendData[8 + i] = target->uidByte[i + target->size - 4];
    StatusCode status = PCD_CommunicateWithPICC(PCD_MFAuthent, 0x10, sendData, 12);
    if (status != STATUS_OK) return status;
    return (PCD_ReadRegister(Status2Reg) & 0x08) ? STATUS_OK : STATUS_TIMEOUT;
  }
  void PCD_StopCrypto1() { PCD_ClearRegisterBitMask(Status2Reg, 0x08); }
  StatusCode MIFARE_Read(byte blockAddr, byte* buffer, byte* bufferSize) {
    if (buffer == NULL || *bufferSize < 18) return STATUS_NO_ROOM;
    buffer[0] = PICC_CMD_MF_READ;
    buffer[1] = blockAddr;
    StatusCode result = PCD_CalculateCRC(buffer, 2, &buffer[2]);
    if (result != STATUS_OK) return result;
    return PCD_TransceiveData(buffer, 4, buffer, bufferSize, NULL, 0, true);
  }
  StatusCode MIFARE_Write(byte blockAddr, byte* buffer, byte bufferSize) {
    if (buffer == NULL || bufferSize < 16) return STATUS_INVALID;
    byte command[2];
    command[0] = PICC_CMD_MF_WRITE;
    command[1] = blockAddr;
    StatusCode result = PCD_MIFARE_Transceive(command, 2);
    if (result != STATUS_OK) return result;
    return PCD_MIFARE_Transceive(buffer, bufferSize);
  }
  StatusCode PCD_MIFARE_Transceive(byte* sendData, byte sendLen, bool acceptTimeout = false) {
    if (sendData == NULL || sendLen > 16) return STATUS_INVALID;
    byte frame[18];
    for (byte i = 0; i < sendLen; i++) frame[i] = sendData[i];
    StatusCode result = PCD_CalculateCRC(frame, sendLen, &frame[sendLen]);
    if (result != STATUS_OK) return result;
    byte count = 18;
    byte validBits = 0;
    result = PCD_CommunicateWithPICC(PCD_Transceive, 0x30, frame, sendLen + 2, frame, &count, &validBits);
    if (acceptTimeout && result == STATUS_TIMEOUT) return STATUS_OK;
    if (result != STATUS_OK) return result;
    if (count != 1 || validBits != 4) return STATUS_ERROR;
    if (frame[0] != MF_ACK) return STATUS_MIFARE_NACK;
    return STATUS_OK;
  }

  static const __FlashStringHelper* GetStatusCodeName(StatusCode code) {
    switch (code) {
      case STATUS_OK: return F("Success.");
      case STATUS_ERROR: return F("Error in communication.");
      case STATUS_COLLISION: return F("Collission detected.");
      case STATUS_TIMEOUT: return F("Timeout in communication.");
      case STATUS_NO_ROOM: return F("A buffer is not big enough.");
      case STATUS_INTERNAL_ERROR: return F("Internal error in the code. Should not happen.");
      case STATUS_INVALID: return F("Invalid argument.");
      case STATUS_CRC_WRONG: return F("The CRC_A does not match.");
      case STATUS_MIFARE_NACK: return F("A MIFARE PICC responded with NAK.");
      default: return F("Unknown error");
    }
  }
  static PICC_Type PICC_GetType(byte sak) {
    switch (sak & 0x7F) {
      case 0x04: return PICC_TYPE_NOT_COMPLETE;
      case 0x09: return PICC_TYPE_MIFARE_MINI;
      case 0x08: return PICC_TYPE_MIFARE_1K;
      case 0x18: return PICC_TYPE_MIFARE_4K;
      case 0x00: return PICC_TYPE_MIFARE_UL;
      case 0x10: return PICC_TYPE_MIFARE_PLUS;
      case 0x11: return PICC_TYPE_MIFARE_PLUS;
      case 0x01: return PICC_TYPE_TNP3XXX;
      case 0x20: return PICC_TYPE_ISO_14443_4;
      case 0x40: return PICC_TYPE_ISO_18092;
      default: return PICC_TYPE_UNKNOWN;
    }
  }
  static const __FlashStringHelper* PICC_GetTypeName(PICC_Type type) {
    switch (type) {
      case PICC_TYPE_ISO_14443_4: return F("PICC compliant with ISO/IEC 14443-4");
      case PICC_TYPE_ISO_18092: return F("PICC compliant with ISO/IEC 18092 (NFC)");
      case PICC_TYPE_MIFARE_MINI: return F("MIFARE Mini, 320 bytes");
      case PICC_TYPE_MIFARE_1K: return F("MIFARE 1KB");
      case PICC_TYPE_MIFARE_4K: return F("MIFARE 4KB");
      case PICC_TYPE_MIFARE_UL: return F("MIFARE Ultralight or Ultralight C");
      case PICC_TYPE_MIFARE_PLUS: return F("MIFARE Plus");
      case PICC_TYPE_MIFARE_DESFIRE: return F("MIFARE DESFire");
      case PICC_TYPE_TNP3XXX: return F("MIFARE TNP3XXX");
      case PICC_TYPE_NOT_COMPLETE: return F("SAK indicates UID is not complete.");
      default: return F("Unknown type");
    }
  }

  void PCD_DumpVersionToSerial() {
    byte version = PCD_ReadRegister(VersionReg);
    Serial.print(F("Firmware Version: 0x"));
    Serial.print(version, HEX);
    switch (version) {
      case 0x88: Serial.println(F(" = (clone)")); break;
      case 0x90: Serial.println(F(" = v0.0")); break;
      case 0x91: Serial.println(F(" = v1.0")); break;
      case 0x92: Serial.println(F(" = v2.0")); break;
      default: Serial.println(F(" = (unknown)"));
    }
    if (version == 0x00 || version == 0xFF) Serial.println(F("WARNING: Communication failure, is the MFRC522 properly connected?"));
  }
  void PICC_DumpDetailsToSerial(Uid* target) {
    Serial.print(F("Card UID:"));
    for (byte i = 0; i < target->size; i++) __printByte(target->uidByte[i]);
    Serial.println();
    Serial.print(F("Card SAK: "));
    if (target->sak < 0x10) Serial.print(F("0"));
    Serial.println(target->sak, HEX);
    Serial.print(F("PICC type: "));
    Serial.println(PICC_GetTypeName(PICC_GetType(target->sak)));
  }
  void PICC_DumpToSerial(Uid* target) {
    PICC_DumpDetailsToSerial(target);
    MIFARE_Key key;
    for (byte i = 0; i < 6; i++) key.keyByte[i] = 0xFF;
    if (PICC_GetType(target->sak) == PICC_TYPE_MIFARE_1K) {
      Serial.println(F("Sector Block   0  1  2  3   4  5  6  7   8  9 10 11  12 13 14 15  AccessBits"));
      for (int sector = 15; sector >= 0; sector--) PICC_DumpMifareClassicSectorToSerial(target, &key, sector);
    }
    Serial.println();
    PICC_HaltA();
    PCD_StopCrypto1();
  }
  void PICC_DumpMifareClassicSectorToSerial(Uid* target, MIFARE_Key* key, byte sector) {
    byte first = sector * 4;
    StatusCode status = PCD_Authenticate(PICC_CMD_MF_AUTH_KEY_A, first, key, target);
    if (status != STATUS_OK) {
      Serial.print(F("PCD_Authenticate() failed: "));
      Serial.println(GetStatusCodeName(status));
      return;
    }
    for (int offset = 3; offset >= 0; offset--) {
      byte block = first + offset;
      if (offset == 3) {
        Serial.print(sector < 10 ? F("   ") : F("  "));
        Serial.print(sector);
        Serial.print(F("   "));
      } else {
        Serial.print(F("       "));
      }
      Serial.print(block < 10 ? F("   ") : F("  "));
      Serial.print(block);
      Serial.print(F("  "));
      byte buffer[18];
      byte count = 18;
      status = MIFARE_Read(block, buffer, &count);
      if (status != STATUS_OK) {
        Serial.print(F("MIFARE_Read() failed: "));
        Serial.println(GetStatusCodeName(status));
        continue;
      }
      for (byte i = 0; i < 16; i++) {
        __printByte(buffer[i]);
        if ((i % 4) == 3) Serial.print(F(" "));
      }
      Serial.println();
    }
  }

  bool PICC_IsNewCardPresent() {
    byte answer[2];
    byte count = 2;
    PCD_WriteRegister(TxModeReg, 0x00);
    PCD_WriteRegister(RxModeReg, 0x00);
    PCD_WriteRegister(ModWidthReg, 0x26);
    StatusCode result = PICC_RequestA(answer, &count);
    return result == STATUS_OK || result == STATUS_COLLISION;
  }
  bool PICC_ReadCardSerial() { return PICC_Select(&uid) == STATUS_OK; }

private:
  byte __select;
  byte __reset;
  uint32_t __speed;
  void __open() {
    SPI.beginTransaction(SPISettings(__speed, MSBFIRST, SPI_MODE0));
    digitalWrite(__select, LOW);
  }
  void __close() {
    digitalWrite(__select, HIGH);
    SPI.endTransaction();
  }
  void __printByte(byte value) {
    Serial.print(value < 0x10 ? F(" 0") : F(" "));
    Serial.print(value, HEX);
  }
};
`,
};

/** Mikal Hart'ın TinyGPS++ kitaplığı: RMC ve GGA cümleleri, özel alanlar ve uzaklık hesabı. */
const TINY_GPS: SketchLibrary = {
  headers: ['TinyGPS++.h', 'TinyGPSPlus.h'],
  source: `
#define _GPS_VERSION "1.0.3"
#define _GPS_MPH_PER_KNOT 1.15077945
#define _GPS_MPS_PER_KNOT 0.51444444
#define _GPS_KMPH_PER_KNOT 1.852
#define _GPS_MILES_PER_METER 0.00062137112
#define _GPS_KM_PER_METER 0.001
#define _GPS_FEET_PER_METER 3.2808399

struct RawDegrees {
  uint16_t deg;
  uint32_t billionths;
  bool negative;
};

int32_t __gpsDecimal(const char* term) {
  bool negative = *term == '-';
  if (negative) ++term;
  int32_t value = 100 * (int32_t)atol(term);
  while (isdigit(*term)) ++term;
  if (*term == '.' && isdigit(term[1])) {
    value += 10 * (term[1] - '0');
    if (isdigit(term[2])) value += term[2] - '0';
  }
  return negative ? -value : value;
}

void __gpsDegrees(const char* term, RawDegrees& out) {
  uint32_t whole = (uint32_t)atol(term);
  uint16_t minutes = (uint16_t)(whole % 100);
  uint32_t scale = 10000000UL;
  uint32_t fraction = minutes * scale;
  out.deg = (uint16_t)(whole / 100);
  while (isdigit(*term)) ++term;
  if (*term == '.') {
    ++term;
    while (isdigit(*term)) {
      scale /= 10;
      fraction += (*term - '0') * scale;
      ++term;
    }
  }
  out.billionths = (5 * fraction + 1) / 3;
  out.negative = false;
}

struct TinyGPSLocation {
  bool valid = false;
  bool updated = false;
  uint32_t lastCommitTime = 0;
  RawDegrees __lat;
  RawDegrees __lng;
  RawDegrees __newLat;
  RawDegrees __newLng;
  bool isValid() { return valid; }
  bool isUpdated() { return updated; }
  uint32_t age() { return valid ? millis() - lastCommitTime : 0xFFFFFFFFUL; }
  RawDegrees rawLat() { updated = false; return __lat; }
  RawDegrees rawLng() { updated = false; return __lng; }
  double lat() {
    updated = false;
    double value = __lat.deg + __lat.billionths / 1000000000.0;
    return __lat.negative ? -value : value;
  }
  double lng() {
    updated = false;
    double value = __lng.deg + __lng.billionths / 1000000000.0;
    return __lng.negative ? -value : value;
  }
  void __commit() {
    __lat = __newLat;
    __lng = __newLng;
    lastCommitTime = millis();
    valid = true;
    updated = true;
  }
};

struct TinyGPSDate {
  bool valid = false;
  bool updated = false;
  uint32_t date = 0;
  uint32_t __new = 0;
  uint32_t lastCommitTime = 0;
  bool isValid() { return valid; }
  bool isUpdated() { return updated; }
  uint32_t age() { return valid ? millis() - lastCommitTime : 0xFFFFFFFFUL; }
  uint32_t value() { updated = false; return date; }
  uint16_t year() { updated = false; return (uint16_t)(date % 100) + 2000; }
  uint8_t month() { updated = false; return (date / 100) % 100; }
  uint8_t day() { updated = false; return date / 10000; }
  void __set(const char* term) { __new = atol(term); }
  void __commit() {
    date = __new;
    lastCommitTime = millis();
    valid = true;
    updated = true;
  }
};

struct TinyGPSTime {
  bool valid = false;
  bool updated = false;
  uint32_t time = 0;
  uint32_t __new = 0;
  uint32_t lastCommitTime = 0;
  bool isValid() { return valid; }
  bool isUpdated() { return updated; }
  uint32_t age() { return valid ? millis() - lastCommitTime : 0xFFFFFFFFUL; }
  uint32_t value() { updated = false; return time; }
  uint8_t hour() { updated = false; return time / 1000000; }
  uint8_t minute() { updated = false; return (time / 10000) % 100; }
  uint8_t second() { updated = false; return (time / 100) % 100; }
  uint8_t centisecond() { updated = false; return time % 100; }
  void __set(const char* term) { __new = (uint32_t)__gpsDecimal(term); }
  void __commit() {
    time = __new;
    lastCommitTime = millis();
    valid = true;
    updated = true;
  }
};

struct TinyGPSDecimal {
  bool valid = false;
  bool updated = false;
  uint32_t lastCommitTime = 0;
  int32_t val = 0;
  int32_t __new = 0;
  bool isValid() { return valid; }
  bool isUpdated() { return updated; }
  uint32_t age() { return valid ? millis() - lastCommitTime : 0xFFFFFFFFUL; }
  int32_t value() { updated = false; return val; }
  void __set(const char* term) { __new = __gpsDecimal(term); }
  void __commit() {
    val = __new;
    lastCommitTime = millis();
    valid = true;
    updated = true;
  }
};

struct TinyGPSInteger {
  bool valid = false;
  bool updated = false;
  uint32_t lastCommitTime = 0;
  uint32_t val = 0;
  uint32_t __new = 0;
  bool isValid() { return valid; }
  bool isUpdated() { return updated; }
  uint32_t age() { return valid ? millis() - lastCommitTime : 0xFFFFFFFFUL; }
  uint32_t value() { updated = false; return val; }
  void __set(const char* term) { __new = atol(term); }
  void __commit() {
    val = __new;
    lastCommitTime = millis();
    valid = true;
    updated = true;
  }
};

struct TinyGPSSpeed : TinyGPSDecimal {
  double knots() { return value() / 100.0; }
  double mph() { return _GPS_MPH_PER_KNOT * value() / 100.0; }
  double mps() { return _GPS_MPS_PER_KNOT * value() / 100.0; }
  double kmph() { return _GPS_KMPH_PER_KNOT * value() / 100.0; }
};
struct TinyGPSCourse : TinyGPSDecimal {
  double deg() { return value() / 100.0; }
};
struct TinyGPSAltitude : TinyGPSDecimal {
  double meters() { return value() / 100.0; }
  double miles() { return _GPS_MILES_PER_METER * value() / 100.0; }
  double kilometers() { return _GPS_KM_PER_METER * value() / 100.0; }
  double feet() { return _GPS_FEET_PER_METER * value() / 100.0; }
};
struct TinyGPSHDOP : TinyGPSDecimal {
  double hdop() { return value() / 100.0; }
};

class TinyGPSPlus;

class TinyGPSCustom {
public:
  char __staged[16];
  char __buffer[16];
  unsigned long lastCommitTime = 0;
  bool valid = false;
  bool updated = false;
  const char* __sentence = NULL;
  int __term = 0;
  TinyGPSCustom* __next = NULL;
  TinyGPSCustom() { __staged[0] = 0; __buffer[0] = 0; }
  TinyGPSCustom(TinyGPSPlus& gps, const char* sentenceName, int termNumber) {
    __staged[0] = 0;
    __buffer[0] = 0;
    begin(gps, sentenceName, termNumber);
  }
  void begin(TinyGPSPlus& gps, const char* sentenceName, int termNumber);
  bool isUpdated() { return updated; }
  bool isValid() { return valid; }
  uint32_t age() { return valid ? millis() - lastCommitTime : 0xFFFFFFFFUL; }
  const char* value() { updated = false; return __buffer; }
  void __set(const char* term) { strncpy(__staged, term, 15); __staged[15] = 0; }
  void __commit() {
    strcpy(__buffer, __staged);
    lastCommitTime = millis();
    valid = true;
    updated = true;
  }
};

class TinyGPSPlus {
public:
  TinyGPSLocation location;
  TinyGPSDate date;
  TinyGPSTime time;
  TinyGPSSpeed speed;
  TinyGPSCourse course;
  TinyGPSAltitude altitude;
  TinyGPSInteger satellites;
  TinyGPSHDOP hdop;

  TinyGPSPlus() {
    __parity = 0;
    __checksumTerm = false;
    __type = 0;
    __termNumber = 0;
    __offset = 0;
    __hasFix = false;
    __customs = NULL;
    __candidate = false;
    __chars = 0;
    __fixes = 0;
    __failed = 0;
    __passed = 0;
    __word[0] = 0;
    __name[0] = 0;
  }

  bool encode(char c) {
    ++__chars;
    if (c == '$') {
      __termNumber = 0;
      __offset = 0;
      __parity = 0;
      __type = 0;
      __checksumTerm = false;
      __hasFix = false;
      return false;
    }
    if (c == ',' || c == '*' || c == '\\r' || c == '\\n') {
      if (c == ',') __parity ^= (uint8_t)c;
      bool complete = false;
      if (__offset < 16) {
        __word[__offset] = 0;
        complete = __endOfTerm();
      }
      ++__termNumber;
      __offset = 0;
      __checksumTerm = c == '*';
      return complete;
    }
    if (__offset < 15) __word[__offset++] = c;
    if (!__checksumTerm) __parity ^= (uint8_t)c;
    return false;
  }
  TinyGPSPlus& operator<<(char c) { encode(c); return *this; }

  static const char* libraryVersion() { return _GPS_VERSION; }
  static double distanceBetween(double lat1, double long1, double lat2, double long2) {
    double delta = radians(long1 - long2);
    double sinDelta = sin(delta);
    double cosDelta = cos(delta);
    lat1 = radians(lat1);
    lat2 = radians(lat2);
    double sin1 = sin(lat1);
    double cos1 = cos(lat1);
    double sin2 = sin(lat2);
    double cos2 = cos(lat2);
    delta = (cos1 * sin2) - (sin1 * cos2 * cosDelta);
    delta = delta * delta + (cos2 * sinDelta) * (cos2 * sinDelta);
    delta = sqrt(delta);
    double denominator = (sin1 * sin2) + (cos1 * cos2 * cosDelta);
    return atan2(delta, denominator) * 6372795;
  }
  static double courseTo(double lat1, double long1, double lat2, double long2) {
    double delta = radians(long2 - long1);
    lat1 = radians(lat1);
    lat2 = radians(lat2);
    double a1 = sin(delta) * cos(lat2);
    double a2 = cos(lat1) * sin(lat2) - sin(lat1) * cos(lat2) * cos(delta);
    a2 = atan2(a1, a2);
    if (a2 < 0.0) a2 += TWO_PI;
    return degrees(a2);
  }
  static const char* cardinal(double course) {
    static const char* names[] = { "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW" };
    int direction = (int)((course + 11.25) / 22.5);
    return names[direction % 16];
  }
  uint32_t charsProcessed() { return __chars; }
  uint32_t sentencesWithFix() { return __fixes; }
  uint32_t failedChecksum() { return __failed; }
  uint32_t passedChecksum() { return __passed; }

  void __insert(TinyGPSCustom* element) {
    element->__next = __customs;
    __customs = element;
  }

private:
  uint8_t __parity;
  bool __checksumTerm;
  uint8_t __type;
  uint8_t __termNumber;
  uint8_t __offset;
  bool __hasFix;
  bool __candidate;
  char __word[17];
  char __name[17];
  TinyGPSCustom* __customs;
  uint32_t __chars;
  uint32_t __fixes;
  uint32_t __failed;
  uint32_t __passed;

  int __hex(char a) {
    if (a >= 'A' && a <= 'F') return a - 'A' + 10;
    if (a >= 'a' && a <= 'f') return a - 'a' + 10;
    return a - '0';
  }
  bool __endOfTerm() {
    if (__checksumTerm) {
      byte sum = 16 * __hex(__word[0]) + __hex(__word[1]);
      if (sum != __parity) {
        ++__failed;
        return false;
      }
      __passed++;
      if (__hasFix) ++__fixes;
      if (__type == 1) {
        date.__commit();
        time.__commit();
        if (__hasFix) {
          location.__commit();
          speed.__commit();
          course.__commit();
        }
      } else if (__type == 2) {
        time.__commit();
        if (__hasFix) {
          location.__commit();
          altitude.__commit();
        }
        satellites.__commit();
        hdop.__commit();
      }
      if (__candidate) {
        for (TinyGPSCustom* p = __customs; p != NULL; p = p->__next) {
          if (strcmp(p->__sentence, __name) == 0) p->__commit();
        }
      }
      return true;
    }
    if (__termNumber == 0) {
      if (strcmp(__word, "GPRMC") == 0 || strcmp(__word, "GNRMC") == 0) __type = 1;
      else if (strcmp(__word, "GPGGA") == 0 || strcmp(__word, "GNGGA") == 0) __type = 2;
      else __type = 3;
      __candidate = false;
      for (TinyGPSCustom* p = __customs; p != NULL; p = p->__next) {
        if (strcmp(p->__sentence, __word) == 0) __candidate = true;
      }
      if (__candidate) strcpy(__name, __word);
      return false;
    }
    if (__type == 1 && __word[0]) {
      switch (__termNumber) {
        case 1: time.__set(__word); break;
        case 2: __hasFix = __word[0] == 'A'; break;
        case 3: __gpsDegrees(__word, location.__newLat); break;
        case 4: location.__newLat.negative = __word[0] == 'S'; break;
        case 5: __gpsDegrees(__word, location.__newLng); break;
        case 6: location.__newLng.negative = __word[0] == 'W'; break;
        case 7: speed.__set(__word); break;
        case 8: course.__set(__word); break;
        case 9: date.__set(__word); break;
      }
    } else if (__type == 2 && __word[0]) {
      switch (__termNumber) {
        case 1: time.__set(__word); break;
        case 2: __gpsDegrees(__word, location.__newLat); break;
        case 3: location.__newLat.negative = __word[0] == 'S'; break;
        case 4: __gpsDegrees(__word, location.__newLng); break;
        case 5: location.__newLng.negative = __word[0] == 'W'; break;
        case 6: __hasFix = __word[0] > '0'; break;
        case 7: satellites.__set(__word); break;
        case 8: hdop.__set(__word); break;
        case 9: altitude.__set(__word); break;
      }
    }
    if (__candidate) {
      for (TinyGPSCustom* p = __customs; p != NULL; p = p->__next) {
        if (p->__term == __termNumber && strcmp(p->__sentence, __name) == 0) p->__set(__word);
      }
    }
    return false;
  }
};

void TinyGPSCustom::begin(TinyGPSPlus& gps, const char* sentenceName, int termNumber) {
  lastCommitTime = 0;
  updated = false;
  valid = false;
  __sentence = sentenceName;
  __term = termNumber;
  gps.__insert(this);
}
`,
};

/** DFRobot'un DFPlayer Mini kitaplığı: 10 baytlık çerçeveler, onay ve bildirimler. */
const DFPLAYER: SketchLibrary = {
  headers: ['DFRobotDFPlayerMini.h'],
  source: `
#define DFPLAYER_EQ_NORMAL 0
#define DFPLAYER_EQ_POP 1
#define DFPLAYER_EQ_ROCK 2
#define DFPLAYER_EQ_JAZZ 3
#define DFPLAYER_EQ_CLASSIC 4
#define DFPLAYER_EQ_BASS 5
#define DFPLAYER_DEVICE_U_DISK 1
#define DFPLAYER_DEVICE_SD 2
#define DFPLAYER_DEVICE_AUX 3
#define DFPLAYER_DEVICE_SLEEP 4
#define DFPLAYER_DEVICE_FLASH 5

#define TimeOut 0
#define WrongStack 1
#define DFPlayerCardInserted 2
#define DFPlayerCardRemoved 3
#define DFPlayerCardOnline 4
#define DFPlayerPlayFinished 5
#define DFPlayerError 6
#define DFPlayerUSBInserted 7
#define DFPlayerUSBRemoved 8
#define DFPlayerUSBOnline 9
#define DFPlayerCardUSBOnline 10
#define DFPlayerFeedBack 11

#define Busy 1
#define Sleeping 2
#define SerialWrongStack 3
#define CheckSumNotMatch 4
#define FileIndexOut 5
#define FileMismatch 6
#define Advertise 7

class DFRobotDFPlayerMini {
public:
  Stream* _serial;
  DFRobotDFPlayerMini() {
    _serial = NULL;
    __timeout = 500;
    __index = 0;
    __available = false;
    __sending = false;
    __ack = true;
    __type = TimeOut;
    __parameter = 0;
    __command = 0;
    __sentAt = 0;
  }
  bool begin(Stream& stream, bool isACK = true, bool doReset = true) {
    _serial = &stream;
    __ack = isACK;
    if (doReset) {
      reset();
      waitAvailable(2000);
      delay(200);
    } else {
      __type = DFPlayerCardOnline;
    }
    return readType() == DFPlayerCardOnline || readType() == DFPlayerUSBOnline || !isACK;
  }
  void setTimeOut(unsigned long timeOutDuration) { __timeout = timeOutDuration; }
  bool waitAvailable(unsigned long duration = 0) {
    unsigned long start = millis();
    if (!duration) duration = __timeout;
    while (!available()) {
      if (millis() - start > duration) return __report(TimeOut, 0);
      delay(1);
    }
    return true;
  }
  bool available() {
    while (_serial->available()) {
      delay(0);
      uint8_t value = _serial->read();
      if (__index == 0) {
        if (value == 0x7E) __received[__index++] = value;
        continue;
      }
      __received[__index] = value;
      if (__index == 1 && value != 0xFF) {
        __index = 0;
        return __report(WrongStack, 0);
      }
      if (__index == 2 && value != 0x06) {
        __index = 0;
        return __report(WrongStack, 0);
      }
      if (__index == 9) {
        __index = 0;
        if (value != 0xEF) return __report(WrongStack, 0);
        if (!__valid()) return __report(WrongStack, 0);
        __parse();
        return __available;
      }
      __index++;
    }
    if (__sending && millis() - __sentAt >= __timeout) return __report(TimeOut, 0);
    return __available;
  }
  uint8_t readType() { __available = false; return __type; }
  uint16_t read() { __available = false; return __parameter; }
  uint8_t readCommand() { __available = false; return __command; }

  void next() { __send(0x01); }
  void previous() { __send(0x02); }
  void play(int fileNumber = 1) { __send(0x03, fileNumber); }
  void volumeUp() { __send(0x04); }
  void volumeDown() { __send(0x05); }
  void volume(uint8_t level) { __send(0x06, level); }
  void EQ(uint8_t eq) { __send(0x07, eq); }
  void loop(int fileNumber) { __send(0x08, fileNumber); }
  void outputDevice(uint8_t device) { __send(0x09, device); delay(200); }
  void sleep() { __send(0x0A); }
  void reset() { __send(0x0C); }
  void start() { __send(0x0D); }
  void pause() { __send(0x0E); }
  void playFolder(uint8_t folderNumber, uint8_t fileNumber) { __send(0x0F, ((uint16_t)folderNumber << 8) | fileNumber); }
  void outputSetting(bool enable, uint8_t gain) { __send(0x10, ((uint16_t)enable << 8) | gain); }
  void enableLoopAll() { __send(0x11, 0x01); }
  void disableLoopAll() { __send(0x11, 0x00); }
  void playMp3Folder(int fileNumber) { __send(0x12, fileNumber); }
  void advertise(int fileNumber) { __send(0x13, fileNumber); }
  void playLargeFolder(uint8_t folderNumber, uint16_t fileNumber) { __send(0x14, (((uint16_t)folderNumber) << 12) | fileNumber); }
  void stopAdvertise() { __send(0x15); }
  void stop() { __send(0x16); }
  void loopFolder(int folderNumber) { __send(0x17, folderNumber); }
  void randomAll() { __send(0x18); }
  void enableLoop() { __send(0x19, 0x00); }
  void disableLoop() { __send(0x19, 0x01); }
  void enableDAC() { __send(0x1A, 0x00); }
  void disableDAC() { __send(0x1A, 0x01); }
  int readState() { __send(0x42); return __answer(); }
  int readVolume() { __send(0x43); return __answer(); }
  uint8_t readEQ() { __send(0x44); return __answer(); }
  int readFileCounts(uint8_t device = DFPLAYER_DEVICE_SD) {
    __send(device == DFPLAYER_DEVICE_U_DISK ? 0x47 : device == DFPLAYER_DEVICE_FLASH ? 0x49 : 0x48);
    return __answer();
  }
  int readCurrentFileNumber(uint8_t device = DFPLAYER_DEVICE_SD) {
    __send(device == DFPLAYER_DEVICE_U_DISK ? 0x4B : device == DFPLAYER_DEVICE_FLASH ? 0x4D : 0x4C);
    return __answer();
  }
  int readFileCountsInFolder(int folderNumber) { __send(0x4E, folderNumber); return __answer(); }
  int readFolderCounts() { __send(0x4F); return __answer(); }

private:
  unsigned long __timeout;
  unsigned long __sentAt;
  uint8_t __received[10];
  uint8_t __index;
  uint8_t __type;
  uint8_t __command;
  uint16_t __parameter;
  bool __available;
  bool __sending;
  bool __ack;

  int __answer() {
    if (!waitAvailable()) return -1;
    return readType() == DFPlayerFeedBack ? (int)read() : -1;
  }
  uint16_t __sum(uint8_t* frame) {
    uint16_t sum = 0;
    for (int i = 1; i < 7; i++) sum += frame[i];
    return -sum;
  }
  void __send(uint8_t command, uint16_t argument = 0) {
    if (__ack) {
      while (__sending) {
        delay(0);
        available();
      }
    }
    uint8_t frame[10];
    frame[0] = 0x7E;
    frame[1] = 0xFF;
    frame[2] = 0x06;
    frame[3] = command;
    frame[4] = __ack ? 1 : 0;
    frame[5] = argument >> 8;
    frame[6] = argument & 0xFF;
    uint16_t sum = __sum(frame);
    frame[7] = sum >> 8;
    frame[8] = sum & 0xFF;
    frame[9] = 0xEF;
    _serial->write(frame, 10);
    __sentAt = millis();
    __sending = __ack;
    if (!__ack) delay(10);
  }
  bool __valid() { return __sum(__received) == (((uint16_t)__received[7] << 8) | __received[8]); }
  bool __report(uint8_t type, uint16_t parameter) {
    __type = type;
    __parameter = parameter;
    __available = true;
    __sending = false;
    return type != TimeOut && type != WrongStack;
  }
  void __parse() {
    uint8_t command = __received[3];
    uint16_t value = ((uint16_t)__received[5] << 8) | __received[6];
    if (command == 0x41) {
      __sending = false;
      return;
    }
    __command = command;
    switch (command) {
      case 0x3D: __report(DFPlayerPlayFinished, value); break;
      case 0x3F:
        if ((value & 0x03) == 0x03) __report(DFPlayerCardUSBOnline, value);
        else if (value & 0x01) __report(DFPlayerUSBOnline, value);
        else if (value & 0x02) __report(DFPlayerCardOnline, value);
        break;
      case 0x3A: __report((value & 0x01) ? DFPlayerUSBInserted : DFPlayerCardInserted, value); break;
      case 0x3B: __report((value & 0x01) ? DFPlayerUSBRemoved : DFPlayerCardRemoved, value); break;
      case 0x40: __report(DFPlayerError, value); break;
      default:
        if (command == 0x3C || command == 0x3E || (command >= 0x42 && command <= 0x4F)) __report(DFPlayerFeedBack, value);
        else __report(WrongStack, 0);
    }
  }
};
`,
};

/** PCF8574: Rob Tillaart ve Renzo Mischianti kitaplıklarının yöntemleri tek sınıfta; ayrıca Adafruit sürümü. */
const PCF8574: SketchLibrary = {
  headers: ['PCF8574.h', 'Adafruit_PCF8574.h'],
  source: `
#include <notreda_registers.h>
#define P0 0
#define P1 1
#define P2 2
#define P3 3
#define P4 4
#define P5 5
#define P6 6
#define P7 7
#define PCF8574_OK 0x00
#define PCF8574_PIN_ERROR 0x81
#define PCF8574_I2C_ERROR 0x82
#define PCF8574_INITIAL_VALUE 0xFF
#define PCF8574_I2CADDR_DEFAULT 0x20

class PCF8574 : public __I2cDevice {
public:
  struct DigitalInput { uint8_t p0; uint8_t p1; uint8_t p2; uint8_t p3; uint8_t p4; uint8_t p5; uint8_t p6; uint8_t p7; };
  PCF8574(uint8_t address = 0x20, TwoWire* wire = &Wire) { __setup(wire, address); }
  PCF8574(TwoWire* wire, uint8_t address) { __setup(wire, address); }

  bool begin(uint8_t value = 0xFF) {
    if (value != 0xFF) __output = value;
    __port->begin();
    return __send();
  }
  bool isConnected() { return __ping(); }
  bool setAddress(uint8_t address) { __address = address; return isConnected(); }
  uint8_t getAddress() { return __address; }
  int lastError() { int code = __error; __error = PCF8574_OK; return code; }

  uint8_t read8() {
    if (!__take(1)) {
      __error = PCF8574_I2C_ERROR;
      return __input;
    }
    __input = __next();
    return __input;
  }
  uint8_t read(uint8_t pin) {
    if (pin > 7) { __error = PCF8574_PIN_ERROR; return 0; }
    return (read8() >> pin) & 1;
  }
  uint8_t value() { return __input; }
  void write8(uint8_t value) { __output = value; __send(); }
  void write(uint8_t pin, uint8_t value) {
    if (pin > 7) { __error = PCF8574_PIN_ERROR; return; }
    if (value == LOW) __output &= ~(1 << pin);
    else __output |= (1 << pin);
    __send();
  }
  uint8_t valueOut() { return __output; }
  uint8_t readButton8(uint8_t mask = 0xFF) {
    uint8_t kept = __output;
    write8(mask | kept);
    uint8_t value = read8();
    write8(kept);
    return value;
  }
  uint8_t readButton(uint8_t pin) {
    uint8_t kept = __output;
    write(pin, HIGH);
    uint8_t value = read(pin);
    write8(kept);
    return value;
  }
  void toggle(uint8_t pin) { toggleMask(1 << pin); }
  void toggleMask(uint8_t mask = 0xFF) { __output ^= mask; __send(); }
  void shiftRight(uint8_t n = 1) { __output >>= n; __send(); }
  void shiftLeft(uint8_t n = 1) { __output <<= n; __send(); }
  void rotateRight(uint8_t n = 1) { n &= 7; __output = (__output >> n) | (__output << (8 - n)); __send(); }
  void rotateLeft(uint8_t n = 1) { rotateRight(8 - (n & 7)); }
  void select(uint8_t pin) { __output = pin > 7 ? 0 : 1 << pin; __send(); }

  void pinMode(uint8_t pin, uint8_t mode, uint8_t value = 0xFF) {
    if (mode == OUTPUT) {
      if (value == LOW) __output &= ~(1 << pin);
      else if (value == HIGH) __output |= (1 << pin);
    } else {
      __output |= (1 << pin);
    }
  }
  uint8_t digitalRead(uint8_t pin, bool forceReadNow = false) { return read(pin); }
  bool digitalWrite(uint8_t pin, uint8_t value) { write(pin, value); return __error == PCF8574_OK; }
  DigitalInput digitalReadAll() {
    uint8_t all = read8();
    DigitalInput out;
    out.p0 = all & 1;
    out.p1 = (all >> 1) & 1;
    out.p2 = (all >> 2) & 1;
    out.p3 = (all >> 3) & 1;
    out.p4 = (all >> 4) & 1;
    out.p5 = (all >> 5) & 1;
    out.p6 = (all >> 6) & 1;
    out.p7 = (all >> 7) & 1;
    return out;
  }
  bool digitalWriteAll(DigitalInput v) {
    write8(v.p0 | (v.p1 << 1) | (v.p2 << 2) | (v.p3 << 3) | (v.p4 << 4) | (v.p5 << 5) | (v.p6 << 6) | (v.p7 << 7));
    return __error == PCF8574_OK;
  }

protected:
  uint8_t __output;
  uint8_t __input;
  int __error;
  void __setup(TwoWire* wire, uint8_t address) {
    __port = wire;
    __address = address;
    __output = 0xFF;
    __input = 0xFF;
    __error = PCF8574_OK;
  }
  bool __send() {
    bool ok = __command(__output);
    if (!ok) __error = PCF8574_I2C_ERROR;
    return ok;
  }
};

class PCF8574A : public PCF8574 {
public:
  PCF8574A(uint8_t address = 0x38, TwoWire* wire = &Wire) { __setup(wire, address); }
};

class Adafruit_PCF8574 : public __I2cDevice {
public:
  Adafruit_PCF8574() { __output = 0xFF; }
  bool begin(uint8_t address = 0x20, TwoWire* wire = &Wire) { __output = 0xFF; return __start(wire, address); }
  bool digitalWriteByte(uint8_t value) { __output = value; return __command(value); }
  bool digitalWrite(uint8_t pin, bool value) {
    if (value) __output |= (1 << pin);
    else __output &= ~(1 << pin);
    return __command(__output);
  }
  bool pinMode(uint8_t pin, uint8_t mode) { return digitalWrite(pin, mode != OUTPUT); }
  uint8_t digitalReadByte() { return __take(1) ? __next() : 0; }
  bool digitalRead(uint8_t pin) { return (digitalReadByte() >> pin) & 1; }
private:
  uint8_t __output;
};
`,
};

/** MCP23017 / MCP23008: Adafruit kitaplığının yeni (`begin_I2C`) ve eski (`begin(0)`) arayüzleri. */
const MCP230XX: SketchLibrary = {
  headers: ['Adafruit_MCP23X17.h', 'Adafruit_MCP23017.h', 'Adafruit_MCP23X08.h', 'Adafruit_MCP23008.h'],
  source: `
#include <notreda_registers.h>
#define MCP23XXX_ADDR 0x20
#define MCP23017_ADDRESS 0x20
#define MCP23008_ADDRESS 0x20
#define MCP23XXX_INT_ERR 255

class Adafruit_MCP23XXX : public __I2cDevice {
public:
  bool begin_I2C(uint8_t i2c_addr = MCP23XXX_ADDR, TwoWire* wire = &Wire) { return __start(wire, i2c_addr); }
  void pinMode(uint8_t pin, uint8_t mode) {
    __change(0x00, pin, mode != OUTPUT);
    __change(0x06, pin, mode == INPUT_PULLUP);
  }
  uint8_t digitalRead(uint8_t pin) { return (__read8(__at(0x09, pin)) >> (pin & 7)) & 1; }
  void digitalWrite(uint8_t pin, uint8_t value) { __change(0x0A, pin, value != LOW); }
  void pullUp(uint8_t pin, uint8_t value) { __change(0x06, pin, value != LOW); }
  void setupInterrupts(bool mirroring, bool openDrain, uint8_t polarity) {
    uint8_t control = __read8(__at(0x05, 0));
    control = (control & 0xB9) | (mirroring ? 0x40 : 0) | (openDrain ? 0x04 : 0) | (polarity == HIGH ? 0x02 : 0);
    __write8(__at(0x05, 0), control);
  }
  void setupInterruptPin(uint8_t pin, uint8_t mode = CHANGE) {
    __change(0x04, pin, mode != CHANGE);
    __change(0x03, pin, mode == LOW || mode == FALLING);
    __change(0x02, pin, true);
  }
  void disableInterruptPin(uint8_t pin) { __change(0x02, pin, false); }

protected:
  uint8_t __ports;
  uint8_t __at(uint8_t reg, uint8_t pin) { return __ports == 1 ? reg : reg * 2 + (pin > 7 ? 1 : 0); }
  void __change(uint8_t reg, uint8_t pin, bool set) {
    if (pin >= __ports * 8) return;
    uint8_t address = __at(reg, pin);
    uint8_t value = __read8(address);
    uint8_t mask = 1 << (pin & 7);
    __write8(address, set ? value | mask : value & ~mask);
  }
};

class Adafruit_MCP23X17 : public Adafruit_MCP23XXX {
public:
  Adafruit_MCP23X17() { __ports = 2; }
  uint8_t readGPIOA() { return __read8(0x12); }
  void writeGPIOA(uint8_t value) { __write8(0x12, value); }
  uint8_t readGPIOB() { return __read8(0x13); }
  void writeGPIOB(uint8_t value) { __write8(0x13, value); }
  uint8_t readGPIO(uint8_t port = 0) { return __read8(0x12 + (port ? 1 : 0)); }
  void writeGPIO(uint8_t value, uint8_t port = 0) { __write8(0x12 + (port ? 1 : 0), value); }
  uint16_t readGPIOAB() {
    uint16_t raw = __read16(0x12);
    return (raw >> 8) | (raw << 8);
  }
  void writeGPIOAB(uint16_t value) { __write16(0x12, (value << 8) | (value >> 8)); }
  uint8_t getLastInterruptPin() {
    uint16_t flags = __read8(0x0E) | ((uint16_t)__read8(0x0F) << 8);
    for (uint8_t i = 0; i < 16; i++) {
      if (flags & (1 << i)) return i;
    }
    return MCP23XXX_INT_ERR;
  }
  uint16_t getCapturedInterrupt() { return __read8(0x10) | ((uint16_t)__read8(0x11) << 8); }
  void clearInterrupts() { getCapturedInterrupt(); }
};

class Adafruit_MCP23017 : public Adafruit_MCP23X17 {
public:
  void begin(uint8_t address, TwoWire* wire = &Wire) { __start(wire, 0x20 | (address & 7)); }
  void begin(TwoWire* wire = &Wire) { __start(wire, 0x20); }
  void pinMode(uint8_t pin, uint8_t mode) { __change(0x00, pin, mode != OUTPUT); }
  uint8_t getLastInterruptPinValue() {
    uint8_t pin = getLastInterruptPin();
    return pin == MCP23XXX_INT_ERR ? pin : (getCapturedInterrupt() >> pin) & 1;
  }
};

class Adafruit_MCP23X08 : public Adafruit_MCP23XXX {
public:
  Adafruit_MCP23X08() { __ports = 1; }
  uint8_t readGPIO() { return __read8(0x09); }
  void writeGPIO(uint8_t value) { __write8(0x09, value); }
};

class Adafruit_MCP23008 : public Adafruit_MCP23X08 {
public:
  bool begin(uint8_t address, TwoWire* wire = &Wire) { return __start(wire, 0x20 | (address & 7)); }
  bool begin(TwoWire* wire = &Wire) { return __start(wire, 0x20); }
  void pinMode(uint8_t pin, uint8_t mode) { __change(0x00, pin, mode != OUTPUT); }
};
`,
};

/** Andrea Lombardo'nun L298N kitaplığı: hız PWM ucundan, yön iki sayısal uçtan verilir. */
const L298N: SketchLibrary = {
  headers: ['L298N.h', 'L298NX2.h'],
  source: `
class L298N {
public:
  enum Direction { FORWARD = 0, BACKWARD = 1, STOP = -1 };
  typedef void (*CallBackFunction)();
  L298N(uint8_t pinEnable, uint8_t pinIN1, uint8_t pinIN2) { __setup(pinEnable, pinIN1, pinIN2); }
  L298N(uint8_t pinIN1, uint8_t pinIN2) { __setup(255, pinIN1, pinIN2); }
  void setSpeed(unsigned short pwm) { __speed = pwm > 255 ? 255 : pwm; }
  unsigned short getSpeed() { return __moving ? __speed : 0; }
  void forward() { __drive(HIGH, LOW, FORWARD); }
  void backward() { __drive(LOW, HIGH, BACKWARD); }
  void run(Direction direction) {
    if (direction == FORWARD) forward();
    else if (direction == BACKWARD) backward();
    else stop();
  }
  void stop() {
    digitalWrite(__in1, LOW);
    digitalWrite(__in2, LOW);
    if (__enable != 255) analogWrite(__enable, 255);
    __direction = STOP;
    __moving = false;
  }
  void forwardFor(unsigned long time) { __runFor(time, FORWARD, NULL); }
  void forwardFor(unsigned long time, CallBackFunction callback) { __runFor(time, FORWARD, callback); }
  void backwardFor(unsigned long time) { __runFor(time, BACKWARD, NULL); }
  void backwardFor(unsigned long time, CallBackFunction callback) { __runFor(time, BACKWARD, callback); }
  void runFor(unsigned long time, Direction direction) { __runFor(time, direction, NULL); }
  void runFor(unsigned long time, Direction direction, CallBackFunction callback) { __runFor(time, direction, callback); }
  void reset() { __canMove = true; }
  bool isMoving() { return __moving; }
  Direction getDirection() { return __direction; }

private:
  uint8_t __enable;
  uint8_t __in1;
  uint8_t __in2;
  unsigned short __speed;
  bool __moving;
  bool __canMove;
  unsigned long __since;
  Direction __direction;
  void __setup(uint8_t enable, uint8_t in1, uint8_t in2) {
    __enable = enable;
    __in1 = in1;
    __in2 = in2;
    __speed = 255;
    __moving = false;
    __canMove = true;
    __since = 0;
    __direction = STOP;
    if (enable != 255) pinMode(enable, OUTPUT);
    pinMode(in1, OUTPUT);
    pinMode(in2, OUTPUT);
  }
  void __drive(uint8_t first, uint8_t second, Direction direction) {
    digitalWrite(__in1, first);
    digitalWrite(__in2, second);
    if (__enable != 255) analogWrite(__enable, __speed);
    __moving = true;
    __direction = direction;
  }
  void __runFor(unsigned long time, Direction direction, CallBackFunction callback) {
    if (!__canMove) return;
    if (!__moving) {
      __since = millis();
      run(direction);
    } else if (millis() - __since >= time) {
      stop();
      __canMove = false;
      if (callback != NULL) callback();
    }
  }
};

class L298NX2 {
public:
  L298NX2(uint8_t enableA, uint8_t in1A, uint8_t in2A, uint8_t enableB, uint8_t in1B, uint8_t in2B)
    : __a(enableA, in1A, in2A), __b(enableB, in1B, in2B) {}
  L298NX2(uint8_t in1A, uint8_t in2A, uint8_t in1B, uint8_t in2B) : __a(in1A, in2A), __b(in1B, in2B) {}
  void setSpeedA(unsigned short pwm) { __a.setSpeed(pwm); }
  void setSpeedB(unsigned short pwm) { __b.setSpeed(pwm); }
  void setSpeed(unsigned short pwm) { __a.setSpeed(pwm); __b.setSpeed(pwm); }
  unsigned short getSpeedA() { return __a.getSpeed(); }
  unsigned short getSpeedB() { return __b.getSpeed(); }
  void forwardA() { __a.forward(); }
  void forwardB() { __b.forward(); }
  void forward() { __a.forward(); __b.forward(); }
  void backwardA() { __a.backward(); }
  void backwardB() { __b.backward(); }
  void backward() { __a.backward(); __b.backward(); }
  void runA(L298N::Direction direction) { __a.run(direction); }
  void runB(L298N::Direction direction) { __b.run(direction); }
  void run(L298N::Direction direction) { __a.run(direction); __b.run(direction); }
  void stopA() { __a.stop(); }
  void stopB() { __b.stop(); }
  void stop() { __a.stop(); __b.stop(); }
  bool isMovingA() { return __a.isMoving(); }
  bool isMovingB() { return __b.isMoving(); }
  L298N::Direction getDirectionA() { return __a.getDirection(); }
  L298N::Direction getDirectionB() { return __b.getDirection(); }
private:
  L298N __a;
  L298N __b;
};
`,
};

export const MODULE_LIBRARIES: readonly SketchLibrary[] = [MFRC522, TINY_GPS, DFPLAYER, PCF8574, MCP230XX, L298N];
