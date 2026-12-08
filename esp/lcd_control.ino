#include <Wire.h>
#include <LiquidCrystal_I2C.h>

const int lcd_sda_pin = 25;
const int lcd_scl_pin = 26;
LiquidCrystal_I2C lcd(0x27, 16, 2);

void printLcd() {
  lcd.clear();
  lcd.setCursor(0, 0);
  lcd.print("C: ");
  if (isfinite(C_degree)) lcd.print(C_degree, 0);
  else lcd.print("--");
  lcd.setCursor(8, 0);
  lcd.print("F: ");
  if (isfinite(F_degree)) lcd.print(F_degree, 0);
  else lcd.print("--");
  lcd.setCursor(0, 1);
  lcd.print(temp_status);
}

void setupLcd() {
  Wire.begin(lcd_sda_pin, lcd_scl_pin);
  lcd.init();
  lcd.backlight();
  printLcd();
}
