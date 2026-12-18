import { expect, it } from "vitest";
import { salaryAmount, salaryDifference } from "@/lib/utils/salary-amount";

it("accepte les montants en français et les valeurs décimales enregistrées", () => {
  for (const value of ["65 000,50", "65 000,50", "65000.50", 65000.5]) {
    expect(salaryAmount(value)).toBe(65000.5);
  }
  expect(salaryAmount("0")).toBe(0);
});

it("refuse les valeurs ambiguës ou incorrectes", () => {
  for (const value of ["", "1.234", "12 34", "-2", "10HTG", "2e5", "10,00.2", null]) {
    expect(salaryAmount(value)).toBeNull();
  }
});

it("calcule les écarts au centime et affiche le sens de la variation", () => {
  expect(salaryDifference(50000, 65000, "HTG").replace(/\s/g, "")).toBe("+15000HTG(+30%)");
  expect(salaryDifference(100, 90.01, "USD").replace(/\s/g, "")).toBe("-9,99USD(-9,99%)");
});
