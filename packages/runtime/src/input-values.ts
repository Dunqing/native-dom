import { DOMException } from "./errors.js";
import type { HTMLElement } from "./index.js";

function sanitizeRangeValue(element: HTMLElement, value: string): string {
  const min = Number.parseFloat(element.min);
  const max = Number.parseFloat(element.max);
  const fallbackMin = Number.isFinite(min) ? min : 0;
  const fallbackMax = Number.isFinite(max) ? max : 100;
  const midpoint = fallbackMin + (fallbackMax - fallbackMin) / 2;
  const parsed = Number.parseFloat(value);
  const number = Number.isFinite(parsed) ? parsed : midpoint;
  return String(Math.min(fallbackMax, Math.max(fallbackMin, number)));
}

export function sanitizeInputValue(element: HTMLElement, value: string): string {
  const type = element.type.toLowerCase();
  const nextValue = value === null ? "" : String(value);
  switch (type) {
    case "number":
      return nextValue === "" || isValidNumberValue(nextValue) ? nextValue : "";
    case "range":
      return sanitizeRangeValue(element, nextValue);
    case "date":
      return isValidDateValue(nextValue) ? nextValue : "";
    case "datetime-local":
      return normalizeDateTimeLocalValue(nextValue);
    case "month":
      return sanitizeMonthValue(element, nextValue);
    case "time":
      return normalizeTimeValue(nextValue);
    case "week":
      return sanitizeWeekValue(element, nextValue);
    default:
      return nextValue;
  }
}

export function inputValueAsNumber(type: string, value: string, element: HTMLElement): number {
  if (value === "" && type !== "range") {
    return Number.NaN;
  }
  switch (type) {
    case "number":
    case "range": {
      const number = Number(value || sanitizeRangeValue(element, ""));
      return Number.isFinite(number) ? number : Number.NaN;
    }
    case "date":
      return dateValueAsNumber(value);
    case "datetime-local":
      return dateTimeLocalValueAsNumber(value);
    case "month":
      return monthValueAsNumber(value);
    case "time":
      return timeValueAsNumber(value);
    case "week":
      return weekValueAsNumber(value);
    default:
      return Number.NaN;
  }
}

export function inputNumberToValue(
  type: string,
  value: number,
  element: HTMLElement
): string | null {
  const supported = ["date", "datetime-local", "month", "number", "range", "time", "week"];
  if (!supported.includes(type)) {
    return null;
  }
  if (!Number.isFinite(value)) {
    return type === "range" ? sanitizeRangeValue(element, "") : "";
  }
  switch (type) {
    case "date":
      return new Date(value).toISOString().slice(0, 10);
    case "datetime-local":
      return new Date(value).toISOString().slice(0, 16);
    case "month": {
      const year = 1970 + Math.floor(value / 12);
      const month = (value % 12) + 1;
      return `${year}-${String(month).padStart(2, "0")}`;
    }
    case "time":
      return numberToTimeValue(value);
    case "week":
      return numberToWeekValue(value);
    default:
      return String(value);
  }
}

export function stepInputValue(element: HTMLElement, increment: number, direction: 1 | -1): void {
  if (element.localName !== "input") {
    return;
  }
  const type = element.type.toLowerCase();
  if (type !== "number" && type !== "range") {
    throw new DOMException("This form element is not steppable.");
  }

  const normalizedIncrement = Number(increment);
  if (!Number.isFinite(normalizedIncrement) || normalizedIncrement === 0) {
    return;
  }

  const step = inputStepValue(element);
  const min = Number.parseFloat(element.min);
  const max = Number.parseFloat(element.max);
  const base = Number.isFinite(min) ? min : 0;
  const current = Number.parseFloat(element.value);
  const value = Number.isFinite(current) ? current : 0;
  const offset = (value - base) / step;
  const aligned = isNearlyInteger(offset);
  let wholeIncrement = Math.trunc(Math.abs(normalizedIncrement));
  if (wholeIncrement === 0) {
    return;
  }
  if (value < 0 && Number.isFinite(min) && min < 0) {
    wholeIncrement = 1;
  }

  let nextIndex =
    direction === 1
      ? Math.ceil(offset - FLOAT_EPSILON) + (aligned ? wholeIncrement : wholeIncrement - 1)
      : Math.floor(offset + FLOAT_EPSILON) - (aligned ? wholeIncrement : wholeIncrement - 1);

  if (Number.isFinite(max)) {
    nextIndex = Math.min(nextIndex, Math.floor((max - base) / step + FLOAT_EPSILON));
  }
  if (Number.isFinite(min)) {
    nextIndex = Math.max(nextIndex, Math.ceil((min - base) / step - FLOAT_EPSILON));
  }

  element.value = serializeSteppedNumber(base + nextIndex * step);
}

const FLOAT_EPSILON = 1e-10;

function inputStepValue(element: HTMLElement): number {
  const step = Number.parseFloat(element.getAttribute("step") ?? "");
  return Number.isFinite(step) && step > 0 ? step : 1;
}

function isNearlyInteger(value: number): boolean {
  return Math.abs(value - Math.round(value)) < FLOAT_EPSILON;
}

function serializeSteppedNumber(value: number): string {
  return String(Number(value.toFixed(12)));
}

export function inputValueAsDate(type: string, value: string): Date | null {
  if (value === "") {
    return null;
  }
  switch (type) {
    case "date": {
      const number = dateValueAsNumber(value);
      return Number.isNaN(number) ? null : new Date(number);
    }
    case "month": {
      const number = monthValueAsNumber(value);
      if (Number.isNaN(number)) {
        return null;
      }
      const year = 1970 + Math.floor(number / 12);
      const month = (number % 12) + 1;
      return new Date(Date.UTC(year, month - 1, 1));
    }
    case "time": {
      const number = timeValueAsNumber(value);
      return Number.isNaN(number) ? null : new Date(number);
    }
    case "week": {
      const number = weekValueAsNumber(value);
      return Number.isNaN(number) ? null : new Date(number);
    }
    default:
      return null;
  }
}

export function inputDateToValue(type: string, value: Date | null): string | undefined {
  if (!["date", "month", "time", "week"].includes(type)) {
    return undefined;
  }
  if (value === null) {
    return "";
  }
  if (typeof value !== "object") {
    throw new TypeError(
      "Failed to set the 'valueAsDate' property on 'HTMLInputElement': Failed to convert value to 'object'."
    );
  }
  if (!(value instanceof Date)) {
    throw new TypeError(
      "Failed to set the 'valueAsDate' property on 'HTMLInputElement': The provided value is not a Date."
    );
  }
  switch (type) {
    case "date":
      return value.toISOString().slice(0, 10);
    case "month":
      return value.toISOString().slice(0, 7);
    case "time":
      return numberToTimeValue(
        value.getUTCHours() * 3_600_000 +
          value.getUTCMinutes() * 60_000 +
          value.getUTCSeconds() * 1000 +
          value.getUTCMilliseconds()
      );
    case "week":
      return numberToWeekValue(value.getTime());
    default:
      return undefined;
  }
}

function dateValueAsNumber(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function dateTimeLocalValueAsNumber(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
    value
  );
  if (!match) {
    return Number.NaN;
  }
  return Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] ?? 0),
    Number((match[7] ?? "").padEnd(3, "0"))
  );
}

function monthValueAsNumber(value: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return (Number(match[1]) - 1970) * 12 + Number(match[2]) - 1;
}

function timeValueAsNumber(value: string): number {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return (
    Number(match[1]) * 60 * 60 * 1000 +
    Number(match[2]) * 60 * 1000 +
    Number(match[3] ?? 0) * 1000 +
    Number((match[4] ?? "").padEnd(3, "0"))
  );
}

function weekValueAsNumber(value: string): number {
  const match = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return isoWeekStart(Number(match[1]), Number(match[2])).getTime();
}

function numberToTimeValue(value: number): string {
  const hours = Math.floor(value / 3_600_000);
  const minutes = Math.floor((value % 3_600_000) / 60_000);
  const seconds = Math.floor((value % 60_000) / 1000);
  const milliseconds = Math.floor(value % 1000);
  const base = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  if (milliseconds > 0) {
    return `${base}:${String(seconds).padStart(2, "0")}.${String(milliseconds).padStart(3, "0").replace(/0+$/, "")}`;
  }
  return seconds > 0 ? `${base}:${String(seconds).padStart(2, "0")}` : base;
}

function numberToWeekValue(value: number): string {
  const date = new Date(value);
  const thursday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${thursday.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function isoWeekStart(year: number, week: number): Date {
  const fourthOfJanuary = new Date(Date.UTC(year, 0, 4));
  const day = fourthOfJanuary.getUTCDay() || 7;
  const monday = new Date(fourthOfJanuary);
  monday.setUTCDate(fourthOfJanuary.getUTCDate() - day + 1 + (week - 1) * 7);
  return monday;
}

export function inputDateIsoWeek(date: Date): string {
  return numberToWeekValue(date.getTime());
}

export function inputIsoWeekDate(value: string): Date {
  const match = /^(\d{4})-W(\d{2})$/.exec(value);
  if (!match) {
    return new Date(Number.NaN);
  }
  const date = isoWeekStart(Number(match[1]), Number(match[2]));
  return inputDateIsoWeek(date) === value ? date : new Date(Number.NaN);
}

function isValidDateValue(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeDateTimeLocalValue(value: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/.exec(value);
  if (!match || !isValidDateValue(match[1])) {
    return "";
  }
  const time = normalizeTimeValue(match[2]);
  return time ? `${match[1]}T${time}` : "";
}

function sanitizeMonthValue(element: HTMLElement, value: string): string {
  const number = validMonthValueAsNumber(value);
  if (Number.isNaN(number)) {
    return "";
  }
  const min = validMonthValueAsNumber(element.min);
  if (!Number.isNaN(min) && number < min) {
    return "";
  }
  const max = validMonthValueAsNumber(element.max);
  if (!Number.isNaN(max) && number > max) {
    return "";
  }
  return value;
}

function validMonthValueAsNumber(value: string): number {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < 1 || month < 1 || month > 12) {
    return Number.NaN;
  }
  return (year - 1970) * 12 + month - 1;
}

function normalizeTimeValue(value: string): string {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(value);
  if (!match) {
    return "";
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  if (hours > 23 || minutes > 59 || seconds > 59) {
    return "";
  }
  const base = `${match[1]}:${match[2]}`;
  if (match[3] === undefined) {
    return base;
  }
  const fraction = (match[4] ?? "").replace(/0+$/, "");
  if (seconds === 0 && fraction === "") {
    return base;
  }
  const withSeconds = `${base}:${match[3]}`;
  return fraction ? `${withSeconds}.${fraction}` : withSeconds;
}

function sanitizeWeekValue(element: HTMLElement, value: string): string {
  const date = inputIsoWeekDate(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  if (element.min && value < element.min) {
    return "";
  }
  if (element.max && value > element.max) {
    return "";
  }
  return value;
}

function isValidNumberValue(value: string): boolean {
  return value.trim() !== "" && Number.isFinite(Number(value));
}
