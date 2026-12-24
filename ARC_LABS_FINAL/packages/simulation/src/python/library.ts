/**
 * Karta ayrıca kopyalanan yaygın sürücüler, Python kaynağı olarak: SSD1306, SH1106, LCD, HC-SR04, DS18X20, servo,
 * MPU6050. Kullanıcının dosya yüklemesine gerek kalmaz; işlev ve değişken adları yaygın sürümlerininkiyle aynıdır.
 */

const SSD1306 = `
from micropython import const
import framebuf

class SSD1306(framebuf.FrameBuffer):
    def __init__(self, width, height, external_vcc):
        self.width = width
        self.height = height
        self.external_vcc = external_vcc
        self.pages = self.height // 8
        self.buffer = bytearray(self.pages * self.width)
        super().__init__(self.buffer, self.width, self.height, framebuf.MONO_VLSB)
        self.init_display()

    def init_display(self):
        for cmd in (
            0xAE, 0x20, 0x00, 0x40, 0xA1, 0xA8, self.height - 1, 0xC8, 0xD3, 0x00,
            0xDA, 0x02 if self.width > 2 * self.height else 0x12, 0xD5, 0x80,
            0xD9, 0x22 if self.external_vcc else 0xF1, 0xDB, 0x30, 0x81, 0xFF,
            0xA4, 0xA6, 0x8D, 0x10 if self.external_vcc else 0x14, 0xAF,
        ):
            self.write_cmd(cmd)
        self.fill(0)
        self.show()

    def poweroff(self):
        self.write_cmd(0xAE)

    def poweron(self):
        self.write_cmd(0xAF)

    def contrast(self, contrast):
        self.write_cmd(0x81)
        self.write_cmd(contrast)

    def invert(self, invert):
        self.write_cmd(0xA6 | (invert & 1))

    def rotate(self, rotate):
        self.write_cmd(0xC0 | ((rotate & 1) << 3))
        self.write_cmd(0xA0 | (rotate & 1))

    def show(self):
        x0 = 0
        x1 = self.width - 1
        if self.width != 128:
            col_offset = (128 - self.width) // 2
            x0 += col_offset
            x1 += col_offset
        self.write_cmd(0x21)
        self.write_cmd(x0)
        self.write_cmd(x1)
        self.write_cmd(0x22)
        self.write_cmd(0)
        self.write_cmd(self.pages - 1)
        self.write_data(self.buffer)

class SSD1306_I2C(SSD1306):
    def __init__(self, width, height, i2c, addr=0x3C, external_vcc=False):
        self.i2c = i2c
        self.addr = addr
        self.temp = bytearray(2)
        self.write_list = [b"\\x40", None]
        super().__init__(width, height, external_vcc)

    def write_cmd(self, cmd):
        self.temp[0] = 0x80
        self.temp[1] = cmd
        self.i2c.writeto(self.addr, self.temp)

    def write_data(self, buf):
        self.write_list[1] = buf
        self.i2c.writevto(self.addr, self.write_list)

class SSD1306_SPI(SSD1306):
    def __init__(self, width, height, spi, dc, res, cs, external_vcc=False):
        dc.init(dc.OUT, value=0)
        res.init(res.OUT, value=0)
        cs.init(cs.OUT, value=1)
        self.spi = spi
        self.dc = dc
        self.res = res
        self.cs = cs
        import time
        self.res(1)
        time.sleep_ms(1)
        self.res(0)
        time.sleep_ms(10)
        self.res(1)
        super().__init__(width, height, external_vcc)

    def write_cmd(self, cmd):
        self.cs(1)
        self.dc(0)
        self.cs(0)
        self.spi.write(bytearray([cmd]))
        self.cs(1)

    def write_data(self, buf):
        self.cs(1)
        self.dc(1)
        self.cs(0)
        self.spi.write(buf)
        self.cs(1)
`;

const SH1106 = `
import framebuf

class SH1106_I2C(framebuf.FrameBuffer):
    def __init__(self, width, height, i2c, res=None, addr=0x3C, rotate=0, external_vcc=False, delay=0):
        self.width = width
        self.height = height
        self.i2c = i2c
        self.addr = addr
        self.pages = height // 8
        self.buffer = bytearray(self.pages * width)
        super().__init__(self.buffer, width, height, framebuf.MONO_VLSB)
        flip = rotate == 180
        for cmd in (0xAE, 0xD5, 0x80, 0xA8, height - 1, 0xD3, 0x00, 0x40, 0xAD, 0x8B,
                    0xA0 if flip else 0xA1, 0xC0 if flip else 0xC8, 0xDA, 0x12, 0x81, 0xCF, 0xD9, 0xF1, 0xDB, 0x40, 0xA4, 0xA6, 0xAF):
            self.write_cmd(cmd)
        self.fill(0)
        self.show()

    def write_cmd(self, cmd):
        self.i2c.writeto(self.addr, bytes([0x80, cmd]))

    def sleep(self, value):
        self.write_cmd(0xAE | (not value))

    def contrast(self, contrast):
        self.write_cmd(0x81)
        self.write_cmd(contrast)

    def invert(self, invert):
        self.write_cmd(0xA6 | (invert & 1))

    def show(self):
        for page in range(self.pages):
            self.write_cmd(0xB0 | page)
            self.write_cmd(0x02)
            self.write_cmd(0x10)
            start = page * self.width
            self.i2c.writeto(self.addr, b"\\x40" + self.buffer[start:start + self.width])
`;

/** PCF8574 arka kartlı 16×2 / 20×4 LCD (dhylands/python_lcd ile aynı adlar). */
const I2C_LCD = `
import time

class I2cLcd:
    def __init__(self, i2c, i2c_addr, num_lines, num_columns):
        self.i2c = i2c
        self.i2c_addr = i2c_addr
        self.num_lines = num_lines
        self.num_columns = num_columns
        self.cursor_x = 0
        self.cursor_y = 0
        self.backlight = 0x08
        self.i2c.writeto(self.i2c_addr, bytes([0]))
        time.sleep_ms(20)
        for wait in (5, 1, 1):
            self._nibble(0x30, 0)
            time.sleep_ms(wait)
        self._nibble(0x20, 0)
        time.sleep_ms(1)
        self._command(0x28)
        self._command(0x08)
        self.clear()
        self._command(0x06)
        self._command(0x0C)

    def _nibble(self, bits, rs):
        byte = bits | self.backlight | rs
        self.i2c.writeto(self.i2c_addr, bytes([byte | 0x04]))
        self.i2c.writeto(self.i2c_addr, bytes([byte]))

    def _write(self, value, rs):
        self._nibble(value & 0xF0, rs)
        self._nibble((value << 4) & 0xF0, rs)

    def _command(self, value):
        self._write(value, 0)
        if value <= 3:
            time.sleep_ms(5)

    def clear(self):
        self._command(0x01)
        self._command(0x02)
        self.cursor_x = 0
        self.cursor_y = 0

    def show_cursor(self):
        self._command(0x0E)

    def hide_cursor(self):
        self._command(0x0C)

    def blink_cursor_on(self):
        self._command(0x0F)

    def blink_cursor_off(self):
        self._command(0x0E)

    def display_on(self):
        self._command(0x0C)

    def display_off(self):
        self._command(0x08)

    def backlight_on(self):
        self.backlight = 0x08
        self.i2c.writeto(self.i2c_addr, bytes([self.backlight]))

    def backlight_off(self):
        self.backlight = 0
        self.i2c.writeto(self.i2c_addr, bytes([0]))

    def move_to(self, cursor_x, cursor_y):
        self.cursor_x = cursor_x
        self.cursor_y = cursor_y
        address = cursor_x & 0x3F
        if cursor_y & 1:
            address += 0x40
        if cursor_y & 2:
            address += self.num_columns
        self._command(0x80 | address)

    def putchar(self, char):
        if char == "\\n":
            self.cursor_x = self.num_columns
        else:
            self._write(ord(char), 1)
            self.cursor_x += 1
        if self.cursor_x >= self.num_columns:
            self.cursor_x = 0
            self.cursor_y = (self.cursor_y + 1) % self.num_lines
            self.move_to(self.cursor_x, self.cursor_y)

    def putstr(self, string):
        for char in string:
            self.putchar(char)

    def custom_char(self, location, charmap):
        self._command(0x40 | ((location & 7) << 3))
        for line in charmap[:8]:
            self._write(line, 1)
        self.move_to(self.cursor_x, self.cursor_y)
`;

const HCSR04 = `
import time
from machine import Pin, time_pulse_us

class HCSR04:
    def __init__(self, trigger_pin, echo_pin, echo_timeout_us=30000):
        self.echo_timeout_us = echo_timeout_us
        self.trigger = Pin(trigger_pin, mode=Pin.OUT)
        self.trigger.value(0)
        self.echo = Pin(echo_pin, mode=Pin.IN)

    def _send_pulse_and_wait(self):
        self.trigger.value(0)
        time.sleep_us(5)
        self.trigger.value(1)
        time.sleep_us(10)
        self.trigger.value(0)
        pulse_time = time_pulse_us(self.echo, 1, self.echo_timeout_us)
        if pulse_time < 0:
            raise OSError("Out of range")
        return pulse_time

    def distance_mm(self):
        return self._send_pulse_and_wait() * 100 // 582

    def distance_cm(self):
        return (self._send_pulse_and_wait() / 2) / 29.1
`;

const DS18X20 = `
class DS18X20:
    def __init__(self, onewire):
        self.ow = onewire
        self.buf = bytearray(9)

    def scan(self):
        # Hatta tek algılayıcı varken adresi doğrudan okunur.
        if not self.ow.reset():
            return []
        self.ow.writebyte(0x33)
        rom = bytearray(8)
        for i in range(8):
            rom[i] = self.ow.readbyte()
        return [rom] if rom[0] in (0x10, 0x22, 0x28) else []

    def convert_temp(self):
        self.ow.reset()
        self.ow.writebyte(0xCC)
        self.ow.writebyte(0x44)

    def read_scratch(self, rom):
        self.ow.reset()
        self.ow.writebyte(0x55)
        for b in rom:
            self.ow.writebyte(b)
        self.ow.writebyte(0xBE)
        for i in range(9):
            self.buf[i] = self.ow.readbyte()
        return self.buf

    def read_temp(self, rom):
        buf = self.read_scratch(rom)
        t = buf[1] << 8 | buf[0]
        if t & 0x8000:
            t = -((t ^ 0xFFFF) + 1)
        return t / 16
`;

const SERVO = `
from machine import Pin, PWM

class Servo:
    def __init__(self, pin, min_us=500, max_us=2500, max_angle=180):
        self.pwm = PWM(pin if isinstance(pin, Pin) else Pin(pin), freq=50, duty_u16=0)
        self.min_us = min_us
        self.max_us = max_us
        self.max_angle = max_angle

    def write_us(self, us):
        self.pwm.duty_u16(int(us * 65535 // 20000))

    def write(self, angle):
        angle = max(0, min(self.max_angle, angle))
        self.write_us(self.min_us + (self.max_us - self.min_us) * angle / self.max_angle)

    write_angle = write

    def deinit(self):
        self.pwm.deinit()
`;

const MPU6050 = `
from struct import unpack

class MPU6050:
    def __init__(self, i2c, addr=0x68):
        self.i2c = i2c
        self.addr = addr
        self.i2c.writeto_mem(self.addr, 0x6B, b"\\x00")

    def get_values(self):
        ax, ay, az, t, gx, gy, gz = unpack(">hhhhhhh", self.i2c.readfrom_mem(self.addr, 0x3B, 14))
        return {"AcX": ax, "AcY": ay, "AcZ": az, "Tmp": t / 340 + 36.53, "GyX": gx, "GyY": gy, "GyZ": gz}

    def accel(self):
        v = self.get_values()
        return (v["AcX"] / 16384, v["AcY"] / 16384, v["AcZ"] / 16384)

    def gyro(self):
        v = self.get_values()
        return (v["GyX"] / 131, v["GyY"] / 131, v["GyZ"] / 131)

    def temperature(self):
        return self.get_values()["Tmp"]
`;

/** Modül adı → Python kaynağı. */
export const PYTHON_LIBRARY: Readonly<Record<string, string>> = {
  ssd1306: SSD1306,
  sh1106: SH1106,
  i2c_lcd: I2C_LCD,
  hcsr04: HCSR04,
  ds18x20: DS18X20,
  servo: SERVO,
  mpu6050: MPU6050,
};
