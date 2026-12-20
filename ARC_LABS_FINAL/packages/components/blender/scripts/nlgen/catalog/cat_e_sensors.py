"""Category E - sensors (15 component types).

Parameters with ``kind="configurable"`` such as temperature or illuminance are *environment inputs*:
the simulation engine (PC 4) feeds them into the referenced behavioural model.
"""
from __future__ import annotations

from nlgen.materials import M

from ..spec import EP, FP, GND_TR, P, REF, VCC_TR, component, mount, p_char, p_rating, two_pins

READ = "datasheet-read"
CROSS = "web-crosscheck"
KNOWLEDGE = "engineering-knowledge"
TO92_NOTE = ("Bacaklar breadboard için 2,54 mm aralığa açılmış olarak modellenmiştir. Pin 1, düz (yazılı) yüz "
             "size bakarken soldadır.")
MODULE_NOTE = "Modül, pin sırası ardışık şeritlere gelecek şekilde breadboard'a dik veya yatay takılır."


def _env(param_id, tr, en, unit, default, low, high):
    return EP(param_id, f"{tr} (ortam girdisi)", f"{en} (environment input)", unit, default, low, high)


def _supply(low, high, default):
    return [EP("supplyVoltage", "Besleme gerilimi", "Supply voltage", "V", default, low, high),
            p_rating("supplyVoltageMin", "En düşük besleme gerilimi", "Minimum supply voltage", "V", low),
            p_rating("supplyVoltageMax", "En yüksek besleme gerilimi", "Maximum supply voltage", "V", high)]


def _to92_sensor(n, comp_id, tr, en, desc, pins, pin_ids, marking, part, publisher, url, params, sim,
                 pin_verification, style="to92", keywords=(), title=None, dim_verification=CROSS, notes=(), body=None):
    return component(
        n, comp_id, "sensor", "U", tr, en, desc,
        build=("leaded.to92", dict(pins=pin_ids, marking=marking, style=style)), pins=pins,
        variant=dict(manufacturer=publisher, partNumber=part, package="TO-92" if style == "to92" else "3-pin SIP (UA)"),
        mounting=mount("tht", breadboard=True, pitch=2.54, notes_tr="Üç bacak ardışık üç ayrı şeride takılır."),
        params=params, keywords=["sensör", "sensor"] + list(keywords), sim=sim, sym=sim.split(".")[-1],
        footprint=FP("TO-92_Inline_Wide", "Package_TO_SOT_THT"),
        refs=[REF(title or f"{part} datasheet", publisher, url, used_for=("pinout", "ratings", "package"),
                  verification=pin_verification if pin_verification in (CROSS, READ) else KNOWLEDGE)],
        dim_source="standard-outline", dim_verification=dim_verification, pin_verification=pin_verification,
        body=body, notes_tr=[TO92_NOTE] + list(notes), sim_hint=part,
    )


COMPONENTS = [
    component(
        56, "photoresistor-gl5528", "sensor", "R", "Fotodirenç (LDR, GL5528)", "Photoresistor (LDR, GL5528)",
        "Işık şiddeti arttıkça direnci azalan CdS fotodirenç. 5 mm baş; bacak çıkışı 3,4 mm, modelde 2,54 mm'ye "
        "biçimlendirilmiştir.",
        build=("leaded.ldr", dict()), pins=two_pins(),
        variant=dict(manufacturer="generic (GL55 serisi)", partNumber="GL5528", package="LDR D5.1mm"),
        mounting=mount("tht", breadboard=True, pitch=2.54, notes_tr="Kutupsuzdur; iki bacak farklı şeritlere takılır."),
        params=[_env("illuminance", "Aydınlık şiddeti", "Illuminance", "lux", 100.0, 0.0, 100000.0),
                EP("resistanceAt10Lux", "10 lüksteki direnç", "Resistance at 10 lux", "ohm", 15000.0, 8000.0, 20000.0),
                EP("gamma", "Gama değeri (100/10 lx)", "Gamma (100/10 lx)", "ratio", 0.7, 0.5, 0.9),
                p_char("darkResistance", "Karanlık direnci (en az)", "Dark resistance (minimum)", "ohm", 1.0e6),
                p_rating("maxVoltage", "Azami gerilim", "Maximum voltage", "V", 150.0),
                p_rating("powerRating", "Güç sınırı", "Power dissipation", "W", 0.1)],
        keywords=["ldr", "fotodirenç", "ışık", "photoresistor", "cds"],
        sim="photoresistor", sym="photoresistor", footprint=FP("R_LDR_5.1x4.3mm_P3.4mm_Vertical", "OptoDevice"),
        refs=[REF("GL55 series CdS photoresistor datasheet", "generic", used_for=("ratings", "dimensions"))],
        dim_source="manufacturer-datasheet", dim_verification=KNOWLEDGE, pin_verification="by-construction",
        body=dict(headDiameter=5.1, acrossFlats=4.3, leadExitPitch=3.4),
    ),
    component(
        57, "thermistor-ntc-10k", "sensor", "RT", "NTC Termistör (10 kΩ)", "NTC Thermistor (10 kΩ)",
        "Sıcaklık arttıkça direnci azalan boncuk tip NTC termistör. 25 °C'de 10 kΩ, B değeri 3977 K; boncuk "
        "çapı en fazla 3,3 mm, bacak aralığı 2,54 mm.",
        build=("leaded.thermistor_bead", dict(dia=3.3, pitch=2.54, lead_dia=0.6, mat=M.THERMISTOR)), pins=two_pins(),
        variant=dict(manufacturer="Vishay", partNumber="NTCLE100E3103JB0", package="NTC bead D3.3mm P2.54mm"),
        mounting=mount("tht", breadboard=True, pitch=2.54, notes_tr="Kutupsuzdur; iki bacak farklı şeritlere takılır."),
        params=[_env("temperature", "Sıcaklık", "Temperature", "degC", 25.0, -40.0, 125.0),
                EP("resistanceAt25C", "25 °C direnci (R25)", "Resistance at 25 °C (R25)", "ohm", 10000.0, 100.0, 1.0e6),
                EP("beta", "B değeri (B25/85)", "B value (B25/85)", "K", 3977.0, 2000.0, 5000.0),
                p_rating("powerRating", "Güç sınırı", "Maximum power", "W", 0.5)],
        keywords=["ntc", "termistör", "sıcaklık", "thermistor"],
        sim="thermistor-ntc", sym="thermistor", footprint=FP("R_NTC_D3.3mm_P2.54mm", None),
        refs=[REF("NTCLE100E3 NTC thermistors, radial leaded, standard precision", "Vishay", "https://www.vishay.com",
                  used_for=("dimensions", "ratings"), verification=CROSS)],
        dim_source="manufacturer-datasheet", dim_verification=CROSS, pin_verification="by-construction",
        body=dict(beadDiameterMax=3.3, leadPitch=2.54, leadDiameter=0.6),
    ),
    component(
        58, "thermistor-ptc", "sensor", "RT", "PTC Termistör", "PTC Thermistor",
        "Sıcaklık arttıkça direnci yükselen disk tip seramik PTC termistör. Anahtarlama sıcaklığının üzerinde "
        "direnç hızla artar; sıcaklık algılama ve aşırı akım koruması için kullanılır.",
        build=("leaded.cap_disc", dict(dia=8.0, thick=3.6, pitch=5.08, lead_dia=0.6, marking="PTC", mat=M.PTC_COAT)),
        pins=two_pins(),
        variant=dict(manufacturer="generic", partNumber="Disk PTC, R25 = 100 Ω, 80 °C", package="PTC disc D8mm P5.08mm"),
        mounting=mount("tht", breadboard=True, pitch=5.08, notes_tr="Kutupsuzdur; iki bacak farklı şeritlere takılır."),
        params=[_env("temperature", "Sıcaklık", "Temperature", "degC", 25.0, -40.0, 150.0),
                EP("resistanceAt25C", "25 °C direnci (R25)", "Resistance at 25 °C (R25)", "ohm", 100.0, 1.0, 10000.0),
                EP("switchingTemperature", "Anahtarlama sıcaklığı", "Switching temperature", "degC", 80.0, 40.0, 140.0),
                p_rating("maxVoltage", "Azami gerilim", "Maximum voltage", "V", 30.0, source="generic-default")],
        keywords=["ptc", "termistör", "sıcaklık", "posistor"],
        sim="thermistor-ptc", sym="thermistor", footprint=FP("R_PTC_D8.0mm_P5.08mm", None),
        refs=[REF("Ceramic disc PTC thermistor - generic outline", "generic", used_for=("dimensions",))],
        pin_verification="by-construction", body=dict(diameter=8.0, thickness=3.6, leadPitch=5.08),
        notes_tr=["Genel bir disk PTC modelidir; elektriksel değerler ayarlanabilir varsayılanlardır."],
    ),
    _to92_sensor(
        59, "sensor-tmp36", "TMP36 Sıcaklık Sensörü", "TMP36 Temperature Sensor",
        "Düşük gerilimli analog sıcaklık sensörü. Çıkış 10 mV/°C ölçekli ve 0 °C'de 500 mV'tur. "
        "Bacak sırası (düz yüz önde): +Vs, Vout, GND.",
        [P("vs", "1", "+VS", "power-in", tr=VCC_TR, en="Supply"),
         P("vout", "2", "VOUT", "analog-out", tr="Analog çıkış", en="Analog output"),
         P("gnd", "3", "GND", "ground", tr=GND_TR, en="Ground")],
        ("vs", "vout", "gnd"), ("TMP", "36"), "TMP36GT9Z", "Analog Devices",
        "https://www.analog.com/media/en/technical-documentation/data-sheets/TMP35_36_37.pdf",
        _supply(2.7, 5.5, 5.0) + [
            EP("temperature", "Sıcaklık (ortam girdisi)", "Temperature (environment input)", "degC", 25.0, -40.0, 125.0),
            p_char("scaleFactor", "Ölçek katsayısı", "Scale factor", "V/degC", 0.010),
            p_char("offsetVoltage", "0 °C çıkış gerilimi", "Output voltage at 0 °C", "V", 0.5)],
        "sensor.tmp36", READ, keywords=["sıcaklık", "tmp36", "analog"],
        title="TMP35/TMP36/TMP37 low voltage temperature sensors (Rev. F), figure 4: T-3 (TO-92) pin configuration",
        notes=["Pin atamaları (PIN 1 +VS, PIN 2 VOUT, PIN 3 GND) veri sayfasının Şekil 4'ünden okunmuştur "
               "(yetkili dağıtıcının barındırdığı kopya)."]),
    _to92_sensor(
        60, "sensor-lm35", "LM35 Sıcaklık Sensörü", "LM35 Temperature Sensor",
        "Santigrat ölçekli hassas analog sıcaklık sensörü. Çıkış 10 mV/°C'dir (0 °C'de 0 V). "
        "Bacak sırası (düz yüz önde): +Vs, Vout, GND.",
        [P("vs", "1", "+VS", "power-in", tr=VCC_TR, en="Supply"),
         P("vout", "2", "VOUT", "analog-out", tr="Analog çıkış", en="Analog output"),
         P("gnd", "3", "GND", "ground", tr=GND_TR, en="Ground")],
        ("vs", "vout", "gnd"), ("LM", "35DZ"), "LM35DZ", "Texas Instruments", "https://www.ti.com/lit/ds/symlink/lm35.pdf",
        _supply(4.0, 30.0, 5.0) + [
            EP("temperature", "Sıcaklık (ortam girdisi)", "Temperature (environment input)", "degC", 25.0, 0.0, 100.0),
            p_char("scaleFactor", "Ölçek katsayısı", "Scale factor", "V/degC", 0.010)],
        "sensor.lm35", READ, keywords=["sıcaklık", "lm35", "analog"],
        title="LM35 precision centigrade temperature sensors (SNIS159H): pin configuration and functions, LP package",
        notes=["Pin atamaları (TO-92: +VS 1, VOUT 2, GND 3) veri sayfasının 'Pin Configuration and Functions' "
               "bölümündeki alttan görünüş çizimi ve pin tablosundan okunmuştur."]),
    component(
        61, "sensor-dht11", "sensor", "U", "DHT11 Nem ve Sıcaklık Sensörü", "DHT11 Humidity and Temperature Sensor",
        "Tek hatlı sayısal çıkışlı bağıl nem ve sıcaklık sensörü (modülsüz, 4 bacaklı). Gövde 15,5 × 12 × 5,5 mm. "
        "Pinler (ızgara önde, soldan): VDD, DATA, NC, GND.",
        build=("modules.dht11", dict()),
        pins=[P("vdd", "1", "VDD", "power-in", tr=VCC_TR, en="Supply"),
              P("data", "2", "DATA", "bidirectional", tr="Veri (tek hat)", en="Data (single wire)"),
              P("nc", "3", "NC", "no-connect", tr="Bağlantı yok", en="Not connected"),
              P("gnd", "4", "GND", "ground", tr=GND_TR, en="Ground")],
        variant=dict(manufacturer="Aosong", partNumber="DHT11", package="4-pin SIP, P2.54mm"),
        mounting=mount("tht", breadboard=True, pitch=2.54, notes_tr="DATA hattına 4,7–10 kΩ çekme direnci gerekir."),
        params=_supply(3.3, 5.5, 5.0) + [
            _env("temperature", "Sıcaklık", "Temperature", "degC", 25.0, 0.0, 50.0),
            _env("humidity", "Bağıl nem", "Relative humidity", "percentRH", 50.0, 20.0, 90.0),
            p_char("samplingPeriod", "En kısa örnekleme aralığı", "Minimum sampling period", "s", 1.0)],
        keywords=["dht11", "nem", "sıcaklık", "humidity"], sim="sensor.dht11", sym="dht11",
        footprint=FP("Aosong_DHT11_5.5x12.0_P2.54mm", "Sensor"),
        refs=[REF("DHT11 数字温湿度传感器 product manual (package information and pin description)", "Aosong",
                  "https://cdn-shop.adafruit.com/datasheets/DHT11-chinese.pdf",
                  used_for=("pinout", "dimensions"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(width=12.0, height=15.5, depth=5.5, pinLength=8.0, pitch=2.54),
        notes_tr=["Pin atamaları (1 VDD, 2 DATA, 3 NC, 4 GND), 1 numaralı pinin ızgaralı ön yüzden bakışta solda olması "
                  "ve gövde ölçüleri (12 × 15,5 × 5,5 mm) üretici veri sayfasından okunmuştur (yetkili dağıtıcının "
                  "barındırdığı kopya)."],
    ),
    component(
        62, "sensor-dht22", "sensor", "U", "DHT22 Nem ve Sıcaklık Sensörü", "DHT22 Humidity and Temperature Sensor",
        "DHT11'e göre daha geniş aralıklı ve hassas, tek hatlı sayısal nem ve sıcaklık sensörü (AM2302). "
        "Gövde 15,1 × 25,1 × 7,7 mm. Pinler (ızgara önde, soldan): VDD, DATA, NC, GND.",
        build=("modules.dht22", dict()),
        pins=[P("vdd", "1", "VDD", "power-in", tr=VCC_TR, en="Supply"),
              P("data", "2", "DATA", "bidirectional", tr="Veri (tek hat)", en="Data (single wire)"),
              P("nc", "3", "NC", "no-connect", tr="Bağlantı yok", en="Not connected"),
              P("gnd", "4", "GND", "ground", tr=GND_TR, en="Ground")],
        variant=dict(manufacturer="Aosong", partNumber="DHT22 / AM2302", package="4-pin SIP, P2.54mm"),
        mounting=mount("tht", breadboard=True, pitch=2.54, notes_tr="DATA hattına 4,7–10 kΩ çekme direnci gerekir."),
        params=_supply(3.3, 6.0, 5.0) + [
            _env("temperature", "Sıcaklık", "Temperature", "degC", 25.0, -40.0, 80.0),
            _env("humidity", "Bağıl nem", "Relative humidity", "percentRH", 50.0, 0.0, 100.0),
            p_char("samplingPeriod", "En kısa örnekleme aralığı", "Minimum sampling period", "s", 2.0)],
        keywords=["dht22", "am2302", "nem", "sıcaklık", "humidity"], sim="sensor.dht22", sym="dht11",
        footprint=FP("Aosong_DHT22_AM2302_P2.54mm", None),
        refs=[REF("Digital relative humidity & temperature sensor AM2302/DHT22 (dimensions, pin sequence, connection diagram)",
                  "Aosong", "https://cdn-shop.adafruit.com/datasheets/Digital+humidity+and+temperature+sensor+AM2302.pdf",
                  used_for=("pinout", "dimensions"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(width=15.1, height=25.1, bodyHeight=20.0, depth=7.7, pinLength=8.5, pitch=2.54),
        notes_tr=["Pin sırası (önden bakışta soldan sağa 1–4: VDD, DATA, …, GND) ve gövde ölçüleri (15,1 × 25,1 × 7,7 mm) "
                  "veri sayfasından okunmuştur (yetkili dağıtıcının barındırdığı kopya).",
                  "Okunan veri sayfası sürümünde 3 numaralı pin tabloda 'GND' olarak, bağlantı şemasında ise bağlantısız "
                  "gösterilir; diğer sürümlerde 'NULL' olarak geçer. Model bu pini bağlantısız (NC) kabul eder; toprak için "
                  "4 numaralı pin kullanılmalıdır."],
    ),
    _to92_sensor(
        63, "sensor-ds18b20", "DS18B20 Sıcaklık Sensörü", "DS18B20 Temperature Sensor",
        "1-Wire arayüzlü programlanabilir çözünürlüklü sayısal sıcaklık sensörü. "
        "Bacak sırası (düz yüz önde): GND, DQ, VDD.",
        [P("gnd", "1", "GND", "ground", tr=GND_TR, en="Ground"),
         P("dq", "2", "DQ", "bidirectional", tr="Veri (1-Wire)", en="Data (1-Wire)"),
         P("vdd", "3", "VDD", "power-in", tr=VCC_TR, en="Supply")],
        ("gnd", "dq", "vdd"), ("DS18", "B20"), "DS18B20", "Analog Devices (Maxim Integrated)",
        "https://www.analog.com/media/en/technical-documentation/data-sheets/DS18B20.pdf",
        _supply(3.0, 5.5, 5.0) + [
            EP("temperature", "Sıcaklık (ortam girdisi)", "Temperature (environment input)", "degC", 25.0, -55.0, 125.0),
            EP("resolution", "Çözünürlük", "Resolution", "bit", 12, 9, 12)],
        "sensor.ds18b20", READ, keywords=["sıcaklık", "ds18b20", "1-wire", "onewire"],
        title="DS18B20 programmable resolution 1-Wire digital thermometer (REV 042208): pin description table",
        notes=["Pin atamaları (TO-92: 1 GND, 2 DQ, 3 VDD) veri sayfasının 'Pin Description' tablosundan okunmuştur "
               "(yetkili dağıtıcının barındırdığı kopya)."]),
    component(
        64, "sensor-hc-sr04", "sensor", "A", "HC-SR04 Ultrasonik Mesafe Sensörü", "HC-SR04 Ultrasonic Sensor",
        "40 kHz verici ve alıcıdan oluşan ultrasonik mesafe ölçüm modülü. Kart 45 × 20 mm; dik açılı 4 pinli "
        "başlık (önden soldan sağa): VCC, Trig, Echo, GND.",
        build=("modules.hc_sr04", dict()),
        pins=[P("vcc", "1", "VCC", "power-in", tr=VCC_TR, en="Supply"),
              P("trig", "2", "Trig", "input", tr="Tetikleme girişi", en="Trigger input"),
              P("echo", "3", "Echo", "output", tr="Yankı çıkışı", en="Echo output"),
              P("gnd", "4", "GND", "ground", tr=GND_TR, en="Ground")],
        variant=dict(manufacturer="generic", partNumber="HC-SR04", package="45 × 20 mm modül, 1×4 P2.54mm dik açılı"),
        mounting=mount("module", breadboard=True, pitch=2.54, notes_tr=MODULE_NOTE),
        params=[EP("supplyVoltage", "Besleme gerilimi", "Supply voltage", "V", 5.0, 4.5, 5.5),
                _env("distance", "Engel mesafesi", "Obstacle distance", "m", 0.5, 0.02, 4.0),
                p_char("triggerPulse", "En kısa tetikleme darbesi", "Minimum trigger pulse", "s", 10e-6, source="generic-default"),
                p_char("carrierFrequency", "Ultrason frekansı", "Ultrasonic frequency", "Hz", 40000.0, source="generic-default"),
                p_char("soundSpeed", "Ses hızı (model, 20 °C)", "Speed of sound (model, 20 °C)", "m/s", 343.0, source="generic-default")],
        keywords=["ultrasonik", "mesafe", "hc-sr04", "ultrasonic", "distance"], sim="sensor.hc-sr04", sym="module-4pin",
        footprint=FP("HC-SR04_1x04_P2.54mm", None),
        refs=[REF("Ultrasonic ranging module HC-SR04 (user guide): wire connection order, electric parameters",
                  "ElecFreaks", "https://cdn.sparkfun.com/datasheets/Sensors/Proximity/HCSR04.pdf",
                  used_for=("pinout", "ratings", "overall-size"), verification=READ)],
        dim_source="reference-design", dim_verification=CROSS, pin_verification=READ,
        body=dict(pcb=[45.0, 20.0, 1.6], transducerDiameter=16.0, transducerSpacing=26.0),
    ),
    component(
        65, "sensor-pir-hc-sr501", "sensor", "A", "PIR Hareket Sensörü Modülü (HC-SR501)", "PIR Motion Sensor Module (HC-SR501)",
        "Fresnel mercekli pasif kızılötesi hareket algılama modülü. Kart 32 × 24 mm, mercek çapı 23 mm; "
        "3 pinli başlık: VCC, OUT, GND. Hassasiyet ve gecikme için iki trimpot bulunur.",
        build=("modules.pir_module", dict()),
        pins=[P("vcc", "1", "VCC", "power-in", tr=VCC_TR, en="Supply"),
              P("out", "2", "OUT", "output", tr="Sayısal çıkış", en="Digital output"),
              P("gnd", "3", "GND", "ground", tr=GND_TR, en="Ground")],
        variant=dict(manufacturer="generic", partNumber="HC-SR501", package="32 × 24 mm modül, 1×3 P2.54mm"),
        mounting=mount("module", breadboard=False, pitch=2.54, hosts=["workbench"], snap="free",
                       notes_tr="Alt yüzdeki elemanlar nedeniyle breadboard'a oturmaz; dişi atlama kablolarıyla bağlanır."),
        params=[EP("supplyVoltage", "Besleme gerilimi", "Supply voltage", "V", 5.0, 4.5, 20.0),
                EP("motionDetected", "Hareket var (ortam girdisi)", "Motion present (environment input)", None, False,
                   value_type="boolean"),
                EP("holdTime", "Çıkış tutma süresi", "Output hold time", "s", 5.0, 3.0, 300.0),
                p_char("outputHighVoltage", "Çıkış lojik 1 gerilimi", "Output high voltage", "V", 3.3, source="generic-default")],
        keywords=["pir", "hareket", "motion", "hc-sr501", "kızılötesi"], sim="sensor.pir", sym="module-3pin",
        footprint=FP("HC-SR501_1x03_P2.54mm", None),
        refs=[REF("HC-SR501 PIR motion detector module description", "generic module vendor",
                  used_for=("pinout", "dimensions", "ratings"), verification=CROSS),
              REF("HC-SR501 PIR motion sensor on Arduino (module description)", "Pollin Electronic",
                  "https://www.pollin.de/productdownloads/D810590D.PDF", used_for=("pin-order", "trimmer-functions"),
                  verification=READ),
              REF("The complete guide to the HC-SR501 PIR motion sensor", "Studiopieters",
                  "https://www.studiopieters.nl/the-complete-guide-to-the-hc-sr501-pir-motion-sensor/",
                  used_for=("pin-order", "trimmer-functions"), verification=CROSS)],
        dim_source="reference-design", dim_verification=CROSS, pin_verification=CROSS,
        body=dict(pcb=[32.0, 24.0, 1.6], lensDiameter=23.0),
        notes_tr=["Pin sırası birbirinden bağımsız iki kaynakla doğrulanmıştır: eleman yüzüne bakarken ve başlık "
                  "kenarı altta iken soldan VCC, OUT, GND; mercek üstte ve başlık kenarı size yakınken sıra soldan "
                  "GND, OUT, VCC olur. Modülün üretici veri sayfası yoktur ve klon kartlarda sıra farklı olabilir; "
                  "gerçek kartta baskı kontrol edilmelidir.",
                  "Trimpotlar başlığın karşı kenarındadır: eleman yüzünden bakışta (başlık altta) soldaki çıkış "
                  "süresini, sağdaki hassasiyeti ayarlar. Diğer elemanların yerleri yaklaşıktır."],
    ),
    component(
        66, "sensor-bmp280-breakout", "sensor", "A", "BMP280 Basınç Sensörü Kartı (GY-BMP280)", "BMP280 Pressure Sensor Breakout (GY-BMP280)",
        "Bosch BMP280 barometrik basınç ve sıcaklık sensörü taşıyan 3,3 V kart. Ölçüler 15,0 × 11,5 mm; "
        "6 pin: VCC, GND, SCL, SDA, CSB, SDO.",
        build=("modules.bmp280_breakout", dict()),
        pins=[P("vcc", "1", "VCC", "power-in", tr="Besleme (3,3 V)", en="Supply (3.3 V)"),
              P("gnd", "2", "GND", "ground", tr=GND_TR, en="Ground"),
              P("scl", "3", "SCL", "input", tr="I2C saat / SPI saat", en="I2C clock / SPI clock", functions=["I2C_SCL", "SPI_SCK"]),
              P("sda", "4", "SDA", "bidirectional", tr="I2C veri / SPI MOSI", en="I2C data / SPI MOSI", functions=["I2C_SDA", "SPI_MOSI"]),
              P("csb", "5", "CSB", "input", tr="Çip seçme (SPI)", en="Chip select (SPI)"),
              P("sdo", "6", "SDO", "bidirectional", tr="SPI MISO / I2C adres seçimi", en="SPI MISO / I2C address select",
                functions=["SPI_MISO", "I2C_ADDR"])],
        variant=dict(manufacturer="generic (sensör: Bosch Sensortec)", partNumber="GY-BMP280-3.3", package="15,0 × 11,5 mm kart, 1×6 P2.54mm"),
        mounting=mount("module", breadboard=True, pitch=2.54, notes_tr=MODULE_NOTE + " Yalnızca 3,3 V ile beslenir."),
        params=[EP("supplyVoltage", "Besleme gerilimi", "Supply voltage", "V", 3.3, 1.71, 3.6),
                _env("pressure", "Hava basıncı", "Air pressure", "Pa", 101325.0, 30000.0, 110000.0),
                _env("temperature", "Sıcaklık", "Temperature", "degC", 25.0, -40.0, 85.0),
                EP("i2cAddress", "I2C adresi", "I2C address", None, "0x76", value_type="enum", options=["0x76", "0x77"])],
        keywords=["bmp280", "basınç", "barometre", "pressure", "i2c"], sim="sensor.bmp280", sym="module-6pin",
        footprint=FP("GY-BMP280_1x06_P2.54mm", None),
        refs=[REF("BMP280 digital pressure sensor datasheet", "Bosch Sensortec", "https://www.bosch-sensortec.com",
                  used_for=("ratings",)),
              REF("GY-BMP280-3.3 breakout board description", "generic module vendor",
                  used_for=("pinout", "dimensions"), verification=CROSS)],
        dim_source="reference-design", dim_verification=CROSS, pin_verification=CROSS,
        body=dict(pcb=[15.0, 11.5, 1.6]),
    ),
    component(
        67, "sensor-mpu6050-breakout", "sensor", "A", "MPU6050 Hareket Sensörü Kartı (GY-521)", "MPU6050 Motion Sensor Breakout (GY-521)",
        "Üç eksenli ivmeölçer ve üç eksenli jiroskop içeren MPU-6050 kartı. Ölçüler yaklaşık 21,2 × 16,4 mm; "
        "8 pin: VCC, GND, SCL, SDA, XDA, XCL, AD0, INT.",
        build=("modules.mpu6050_breakout", dict()),
        pins=[P("vcc", "1", "VCC", "power-in", tr=VCC_TR, en="Supply"),
              P("gnd", "2", "GND", "ground", tr=GND_TR, en="Ground"),
              P("scl", "3", "SCL", "input", tr="I2C saat", en="I2C clock", functions=["I2C_SCL"]),
              P("sda", "4", "SDA", "bidirectional", tr="I2C veri", en="I2C data", functions=["I2C_SDA"]),
              P("xda", "5", "XDA", "bidirectional", tr="Yardımcı I2C veri", en="Auxiliary I2C data"),
              P("xcl", "6", "XCL", "output", tr="Yardımcı I2C saat", en="Auxiliary I2C clock"),
              P("ad0", "7", "AD0", "input", tr="I2C adres seçimi", en="I2C address select"),
              P("int", "8", "INT", "output", tr="Kesme çıkışı", en="Interrupt output")],
        variant=dict(manufacturer="generic (sensör: TDK InvenSense)", partNumber="GY-521", package="21,2 × 16,4 mm kart, 1×8 P2.54mm"),
        mounting=mount("module", breadboard=True, pitch=2.54, notes_tr=MODULE_NOTE),
        params=[EP("supplyVoltage", "Besleme gerilimi", "Supply voltage", "V", 5.0, 3.0, 5.0),
                EP("i2cAddress", "I2C adresi", "I2C address", None, "0x68", value_type="enum", options=["0x68", "0x69"]),
                EP("accelRange", "İvmeölçer aralığı (±g)", "Accelerometer range (±g)", "g", 2, 2, 16),
                EP("gyroRange", "Jiroskop aralığı (±°/s)", "Gyroscope range (±°/s)", "deg/s", 250, 250, 2000)],
        keywords=["mpu6050", "gy-521", "ivmeölçer", "jiroskop", "imu", "i2c"], sim="sensor.mpu6050", sym="module-8pin",
        footprint=FP("GY-521_1x08_P2.54mm", None),
        refs=[REF("MPU-6000/MPU-6050 product specification", "TDK InvenSense", "https://invensense.tdk.com", used_for=("ratings",)),
              REF("GY-521 breakout board description", "generic module vendor", used_for=("pinout", "dimensions"), verification=CROSS)],
        dim_source="reference-design", dim_verification=CROSS, pin_verification=CROSS,
        body=dict(pcb=[21.2, 16.4, 1.6]),
    ),
    component(
        68, "sensor-ir-receiver-tsop38238", "sensor", "U", "Kızılötesi Alıcı (TSOP38238)", "Infrared Receiver (TSOP38238)",
        "38 kHz taşıyıcılı uzaktan kumanda sinyalleri için kızılötesi alıcı modülü. Gövde 5,0 × 6,95 × 4,8 mm "
        "(mercek dahil). Bacak sırası (mercek önde, soldan): OUT, GND, VS.",
        build=("leaded.ir_receiver", dict(pins=("out", "gnd", "vs"))),
        pins=[P("out", "1", "OUT", "output", tr="Çıkış (aktif düşük)", en="Output (active low)"),
              P("gnd", "2", "GND", "ground", tr=GND_TR, en="Ground"),
              P("vs", "3", "VS", "power-in", tr=VCC_TR, en="Supply")],
        variant=dict(manufacturer="Vishay", partNumber="TSOP38238", package="Minicast, 3 pin P2.54mm"),
        mounting=mount("tht", breadboard=True, pitch=2.54, notes_tr="Üç bacak ardışık üç ayrı şeride takılır."),
        params=[EP("supplyVoltage", "Besleme gerilimi", "Supply voltage", "V", 5.0, 2.0, 5.5),
                p_char("carrierFrequency", "Taşıyıcı frekansı", "Carrier frequency", "Hz", 38000.0),
                EP("irSignalPresent", "IR taşıyıcı var (ortam girdisi)", "IR carrier present (environment input)", None, False,
                   value_type="boolean")],
        keywords=["ir", "kızılötesi", "alıcı", "tsop", "kumanda", "infrared"], sim="sensor.ir-receiver", sym="ir-receiver",
        footprint=FP("Vishay_MINICAST-3Pin", "OptoDevice"),
        refs=[REF("TSOP382.., TSOP384.. IR receiver modules for remote control systems (doc. 82491, Rev. 2.1)", "Vishay",
                  "https://www.vishay.com/docs/82491/tsop382.pdf", document="82491",
                  used_for=("pin-numbering", "pin-order", "dimensions", "ratings"), verification=READ)],
        dim_source="manufacturer-datasheet", dim_verification=READ, pin_verification=READ,
        body=dict(width=5.0, height=6.95, bodyDepth=2.8, depth=4.8, lensWidth=4.0, leadPitch=2.54, standoff=1.3),
        notes_tr=["Pin numaraları (1 = OUT, 2 = GND, 3 = VS), bacakların çizimdeki 1-2-3 sırası ve kılıf ölçüleri "
                  "üretici veri sayfasından okunmuştur; mercek size bakarken 1 numaralı bacak soldadır."],
    ),
    _to92_sensor(
        69, "sensor-hall-a3144", "Hall Etkili Sensör (A3144)", "Hall-Effect Sensor (A3144)",
        "Tek kutuplu, açık kolektör çıkışlı Hall etkili manyetik anahtar. Yazılı yüz önde bacak sırası: "
        "VCC, GND, OUT. Çıkışa çekme direnci gerekir.",
        [P("vcc", "1", "VCC", "power-in", tr=VCC_TR, en="Supply"),
         P("gnd", "2", "GND", "ground", tr=GND_TR, en="Ground"),
         P("out", "3", "OUT", "open-collector", tr="Çıkış (açık kolektör)", en="Output (open collector)")],
        ("vcc", "gnd", "out"), ("3144",), "A3144EUA", "Allegro MicroSystems",
        "https://www.allegromicro.com/-/media/files/datasheets/a3141-2-3-4-datasheet.pdf",
        _supply(4.5, 24.0, 5.0) + [
            EP("magneticField", "Manyetik akı yoğunluğu (ortam girdisi)", "Magnetic flux density (environment input)",
               "T", 0.0, -0.1, 0.1),
            EP("operatePoint", "Çalışma noktası (model)", "Operate point (model)", "T", 0.012, 0.0035, 0.045,
               note_tr="Veri sayfası aralığı 35–450 G (3,5–45 mT); varsayılan değer model içindir."),
            EP("releasePoint", "Bırakma noktası (model)", "Release point (model)", "T", 0.008, 0.0025, 0.043,
               note_tr="Veri sayfası aralığı 25–430 G (2,5–43 mT); histerezis en az 20 G (2 mT).")],
        "sensor.hall-switch", READ, style="ua", keywords=["hall", "manyetik", "mıknatıs", "a3144"],
        title="A3141, A3142, A3143, A3144 sensitive Hall-effect switches (data sheet 27621.6B): pinning, package UA",
        dim_verification=READ,
        body=dict(width=4.09, height=3.02, thickness=1.52, leadPitchStraight=1.27, leadPitchFormed=2.54,
                  datasheetLimits=dict(width=[4.04, 4.17], height=[2.97, 3.10], thickness=[1.47, 1.57])),
        notes=["Pin atamaları (1 SUPPLY, 2 GROUND, 3 OUTPUT; yazılı yüzden bakışta) ve UA kılıf ölçüleri Allegro veri "
               "sayfasından okunmuştur. 2,54 mm aralıklı bacak biçimi veri sayfasındaki 'radial lead form' "
               "(A3144EUA-LC) seçeneğidir. Bu parça üretimden kalkmıştır; veri sayfası yerine geçen tipleri önerir."]),
    component(
        70, "sensor-soil-moisture-capacitive", "sensor", "A", "Toprak Nem Sensörü Modülü (Kapasitif v1.2)",
        "Soil Moisture Sensor Module (Capacitive v1.2)",
        "Korozyona dayanıklı kapasitif toprak nemi sensörü. Kart 98 × 23 mm; 3 pinli PH2.0 konnektör: "
        "GND, VCC, AOUT. Analog çıkış nem arttıkça düşer.",
        build=("modules.soil_sensor", dict()),
        pins=[P("gnd", "1", "GND", "ground", tr=GND_TR, en="Ground"),
              P("vcc", "2", "VCC", "power-in", tr=VCC_TR, en="Supply"),
              P("aout", "3", "AOUT", "analog-out", tr="Analog çıkış", en="Analog output")],
        variant=dict(manufacturer="generic (DFRobot SEN0193 sınıfı)", partNumber="Capacitive Soil Moisture Sensor v1.2",
                     package="98 × 23 mm kart, PH2.0 3 pin"),
        mounting=mount("module", breadboard=False, pitch=2.0, hosts=["workbench"], snap="free",
                       notes_tr="PH2.0 kablosuyla bağlanır; prob ucu toprağa, beyaz çizgiye kadar daldırılır."),
        params=[EP("supplyVoltage", "Besleme gerilimi", "Supply voltage", "V", 5.0, 3.3, 5.5),
                _env("soilMoisture", "Toprak nemi", "Soil moisture", "percent", 30.0, 0.0, 100.0),
                p_char("outputVoltageDry", "Kuru çıkış gerilimi (model)", "Output voltage dry (model)", "V", 2.8, source="generic-default"),
                p_char("outputVoltageWet", "Islak çıkış gerilimi (model)", "Output voltage wet (model)", "V", 1.2, source="generic-default")],
        keywords=["toprak", "nem", "soil", "moisture", "kapasitif", "tarım"], sim="sensor.soil-moisture", sym="module-3pin",
        footprint=None,
        refs=[REF("Capacitive Soil Moisture Sensor SKU SEN0193 wiki", "DFRobot", "https://wiki.dfrobot.com",
                  used_for=("pinout", "dimensions", "ratings"), verification=CROSS)],
        dim_source="reference-design", dim_verification=CROSS, pin_verification=CROSS,
        body=dict(pcb=[98.0, 23.0, 1.6]),
        notes_tr=["Pin sırası GND, VCC, AOUT olarak doğrulanmıştır; konnektörün hangi ucunun GND olduğu modelde "
                  "varsayımdır ve fiziksel kartla doğrulanmalıdır."],
    ),
]
