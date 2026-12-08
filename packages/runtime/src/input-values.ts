import { getAttributeOf, hasAttributeOf } from "./attribute-access.js";
import { DOMException } from "./errors.js";
import type { HTMLElement } from "./index.js";

/**
 * A color input's value sanitization for hex colors, as Chromium 158 parses them as CSS: 3, 4,
 * 6 or 8 digits around ASCII whitespace, serialized as #rrggbb without alpha (no alpha
 * attribute). Named and functional CSS colors (red, rgb()) aren't parsed here and sanitize to
 * black.
 */
function sanitizeColorValue(value: string): string {
  const match = /^[\t\n\f\r ]*#([\da-f]{3,8})[\t\n\f\r ]*$/i.exec(value);
  const digits = match?.[1].toLowerCase();
  if (digits?.length === 6 || digits?.length === 8) {
    return `#${digits.slice(0, 6)}`;
  }
  if (digits?.length === 3 || digits?.length === 4) {
    const [r, g, b] = digits;
    return `#${r}${r}${g}${g}${b}${b}`;
  }
  return "#000000";
}

/**
 * A range input's value sanitization: an invalid value becomes the default
 * value, and the result is clamped to min and max and snapped to the
 * nearest allowed step (rounding up on a tie), as in the HTML Standard.
 */
function sanitizeRangeValue(element: HTMLElement, value: string): string {
  const { min, max } = valueRange(element, "range") as { min: number; max: number };
  // A max below min is ignored: the maximum is then the minimum.
  const maximum = max < min ? min : max;
  let number = isValidNumberValue(value) ? Number(value) : min + (maximum - min) / 2;
  number = Math.min(maximum, Math.max(min, number));
  const step = allowedValueStep(element, STEP_PARAMETERS.range!);
  if (step !== null) {
    // The step base is the min attribute, else the value attribute (HTML, Chromium):
    // not the range's default minimum of 0.
    const base = stepBase(
      element,
      "range",
      STEP_PARAMETERS.range!,
      valueRange(element, "number").min
    );
    let snapped = base + Math.floor((number - base) / step + 0.5 + FLOAT_EPSILON) * step;
    if (snapped > maximum) {
      snapped = base + Math.floor((maximum - base) / step + FLOAT_EPSILON) * step;
    }
    if (snapped < min) {
      snapped = firstStepAtOrAbove(min, base, step);
    }
    number = Number(snapped.toFixed(12));
  }
  return String(number);
}

/** The HTML Standard's value sanitization algorithm for the input's type. */
export function sanitizeInputValue(element: HTMLElement, value: string): string {
  const type = element.type.toLowerCase();
  const nextValue = value === null ? "" : String(value);
  switch (type) {
    case "text":
    case "search":
    case "tel":
    case "password":
      return /[\r\n]/.test(nextValue) ? nextValue.replace(/[\r\n]/g, "") : nextValue;
    case "url":
      return trimAsciiWhitespace(nextValue.replace(/[\r\n]/g, ""));
    case "email":
      return hasAttributeOf(element, "multiple")
        ? nextValue
            .replace(/[\r\n]/g, "")
            .split(",")
            .map((part) => emailToAscii(trimAsciiWhitespace(part)))
            .join(",")
        : emailToAscii(trimAsciiWhitespace(nextValue.replace(/[\r\n]/g, "")));
    case "color":
      return sanitizeColorValue(nextValue);
    case "number":
      return isValidNumberValue(nextValue) ? nextValue : "";
    case "range":
      return sanitizeRangeValue(element, nextValue);
    case "date":
      return isValidDateValue(nextValue) ? nextValue : "";
    case "datetime-local":
      return normalizeDateTimeLocalValue(nextValue);
    case "month":
      return sanitizeMonthValue(nextValue);
    case "time":
      return isValidTimeValue(nextValue) ? nextValue : "";
    case "week":
      return sanitizeWeekValue(nextValue);
    default:
      return nextValue;
  }
}

/**
 * An email address with its domain converted to ASCII (punycode), as Chromium's email
 * value sanitization does: "a@b\u00FCcher.de" reads "a@xn--bcher-kva.de". A domain
 * that doesn't convert stays as it is.
 */
function emailToAscii(address: string): string {
  const at = address.indexOf("@");
  // eslint-disable-next-line no-control-regex
  if (at === -1 || /^[\x00-\x7f]*$/.test(address.slice(at + 1))) {
    return address;
  }
  try {
    return address.slice(0, at + 1) + new URL(`http://${address.slice(at + 1)}/`).hostname;
  } catch {
    return address;
  }
}

function trimAsciiWhitespace(value: string): string {
  return value.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, "");
}

export function inputValueAsNumber(type: string, value: string, element: HTMLElement): number {
  if (value === "") {
    return Number.NaN;
  }
  switch (type) {
    case "number":
    case "range":
      return isValidNumberValue(value) ? Number(value) : Number.NaN;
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
  if (
    !Number.isFinite(value) ||
    (["date", "datetime-local", "week"].includes(type) && Number.isNaN(new Date(value).getTime()))
  ) {
    return type === "range" ? sanitizeRangeValue(element, "") : "";
  }
  switch (type) {
    case "date":
      return isoDateTime(value).slice(0, -14);
    case "datetime-local": {
      const date = isoDateTime(value).slice(0, -14);
      return `${date}T${numberToTimeValue(((value % 86_400_000) + 86_400_000) % 86_400_000)}`;
    }
    case "month": {
      const year = 1970 + Math.floor(value / 12);
      const month = (((value % 12) + 12) % 12) + 1;
      return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
    }
    case "time":
      return numberToTimeValue(((value % 86_400_000) + 86_400_000) % 86_400_000);
    case "week":
      return numberToWeekValue(value);
    default:
      return String(value);
  }
}

/**
 * Per type: the default step, the step scale factor (from step attribute
 * units to the value-as-number units) and the default step base, from the
 * HTML Standard's input type definitions.
 */
const STEP_PARAMETERS: Readonly<Record<string, StepParameters>> = {
  date: { defaultStep: 1, scale: 86_400_000, defaultBase: 0, integer: "parsed" },
  "datetime-local": { defaultStep: 60, scale: 1000, defaultBase: 0, integer: "scaled" },
  month: { defaultStep: 1, scale: 1, defaultBase: 0, integer: "parsed" },
  number: { defaultStep: 1, scale: 1, defaultBase: 0 },
  range: { defaultStep: 1, scale: 1, defaultBase: 0 },
  time: { defaultStep: 60, scale: 1000, defaultBase: 0, integer: "scaled" },
  // Monday, January 5, 1970.
  week: { defaultStep: 1, scale: 604_800_000, defaultBase: -259_200_000, integer: "parsed" }
};

interface StepParameters {
  defaultStep: number;
  scale: number;
  defaultBase: number;
  /**
   * Chromium's StepRange rounds the step to a whole number of at least 1: the step
   * attribute's value for date, month and week ("parsed"), the step in milliseconds for
   * time and datetime-local ("scaled"). Number and range keep a fractional step.
   */
  integer?: "parsed" | "scaled";
}

/** The HTML Standard's stepUp() and stepDown() steps. */
export function stepInputValue(element: HTMLElement, increment: number, direction: 1 | -1): void {
  if (element.localName !== "input") {
    return;
  }
  const type = element.type.toLowerCase();
  const parameters = STEP_PARAMETERS[type];
  if (!parameters) {
    throw new DOMException(
      `Failed to execute '${direction === 1 ? "stepUp" : "stepDown"}' on 'HTMLInputElement': This form element is not steppable.`,
      "InvalidStateError"
    );
  }
  const step = allowedValueStep(element, parameters);
  if (step === null) {
    throw new DOMException(
      `Failed to execute '${direction === 1 ? "stepUp" : "stepDown"}' on 'HTMLInputElement': This form element does not have an allowed value step.`,
      "InvalidStateError"
    );
  }
  const n = Math.trunc(Number(increment)) || 0;
  let { min, max } = valueRange(element, type);
  // Chromium steps a time within one day: 00:00 to 23:59:59.999.
  if (type === "time") {
    min ??= 0;
    max ??= 86_399_999;
  }
  if (min !== null && max !== null && min > max) {
    return;
  }
  const base = stepBase(element, type, parameters, min);
  // No allowed value between min and max: nothing to step to.
  if (min !== null && max !== null && firstStepAtOrAbove(min, base, step) > max) {
    return;
  }
  const current = inputValueAsNumber(type, element.value, element);
  let value = Number.isNaN(current) ? 0 : current;
  const steps = direction * n;
  let count = steps;
  const offset = (value - base) / step;
  // Chromium: snapping a value that is off the step grid counts as one of
  // the n steps; the HTML Standard snaps and stops.
  if (!isNearlyInteger(offset) && count !== 0) {
    value = base + (count > 0 ? Math.ceil(offset) : Math.floor(offset)) * step;
    count -= Math.sign(count);
  }
  value += count * step;
  if (min !== null && value < min) {
    value = firstStepAtOrAbove(min, base, step);
  }
  if (max !== null && value > max) {
    value = base + Math.floor((max - base) / step + FLOAT_EPSILON) * step;
  }
  // Stepping never moves a value against the sign of its step count (stepUp(-2) steps
  // down), as clamping to min or max could. An empty value starts from zero and may move
  // either way.
  if (!Number.isNaN(current) && (steps < 0 ? current < value : steps > 0 && current > value)) {
    return;
  }
  const next = inputNumberToValue(type, Number(value.toFixed(12)), element);
  if (next !== null) {
    element.value = next;
  }
}

function allowedValueStep(element: HTMLElement, parameters: StepParameters): number | null {
  const attribute = getAttributeOf(element, "step");
  if (attribute !== null && attribute.trim().toLowerCase() === "any") {
    return null;
  }
  const parsed = attribute === null ? Number.NaN : Number.parseFloat(attribute);
  let step = Number.isFinite(parsed) && parsed > 0 ? parsed : parameters.defaultStep;
  if (parameters.integer === "parsed") {
    step = Math.max(Math.round(step), 1);
  }
  step *= parameters.scale;
  return parameters.integer === "scaled" ? Math.max(Math.round(step), 1) : step;
}

function valueRange(
  element: HTMLElement,
  type: string
): { min: number | null; max: number | null } {
  const read = (name: string): number | null => {
    const attribute = getAttributeOf(element, name);
    if (attribute === null) {
      return null;
    }
    const number = inputValueAsNumber(type, attribute, element);
    return Number.isNaN(number) ? null : number;
  };
  const min = read("min");
  const max = read("max");
  // A range always has a minimum and a maximum.
  return type === "range" ? { min: min ?? 0, max: max ?? 100 } : { min, max };
}

function stepBase(
  element: HTMLElement,
  type: string,
  parameters: { defaultBase: number },
  min: number | null
): number {
  if (min !== null) {
    return min;
  }
  const defaultValue = getAttributeOf(element, "value");
  if (defaultValue !== null) {
    const number = inputValueAsNumber(type, defaultValue, element);
    if (!Number.isNaN(number)) {
      return number;
    }
  }
  return parameters.defaultBase;
}

const FLOAT_EPSILON = 1e-10;

function firstStepAtOrAbove(limit: number, base: number, step: number): number {
  return base + Math.ceil((limit - base) / step - FLOAT_EPSILON) * step;
}

function isNearlyInteger(value: number): boolean {
  return Math.abs(value - Math.round(value)) < FLOAT_EPSILON;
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
      return new Date(utc(year, month - 1, 1));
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
  // An invalid Date clears the value (Chromium).
  if (Number.isNaN(value.getTime())) {
    return "";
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

/** `toISOString()` with the year as the HTML Standard writes it: four or more digits. */
function isoDateTime(value: number): string {
  const iso = new Date(value).toISOString();
  return iso.startsWith("+") ? iso.slice(1).replace(/^0+(?=\d{4})/, "") : iso;
}

/** Date.UTC, without its mapping of years 0 to 99 onto 1900 to 1999. */
function utc(
  year: number,
  month: number,
  day = 1,
  hours = 0,
  minutes = 0,
  seconds = 0,
  ms = 0
): number {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  date.setUTCHours(hours, minutes, seconds, ms);
  return date.getTime();
}

function dateValueAsNumber(value: string): number {
  if (!isValidDateValue(value)) {
    return Number.NaN;
  }
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  return utc(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function dateTimeLocalValueAsNumber(value: string): number {
  const match = /^(\d{4,})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/.exec(
    value
  );
  if (!match) {
    return Number.NaN;
  }
  return utc(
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
  return validMonthValueAsNumber(value);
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
  const match = /^(\d{4,})-W(\d{2})$/.exec(value);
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
  const thursday = new Date(utc(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const yearStart = new Date(utc(thursday.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((thursday.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${String(thursday.getUTCFullYear()).padStart(4, "0")}-W${String(week).padStart(2, "0")}`;
}

function isoWeekStart(year: number, week: number): Date {
  const fourthOfJanuary = new Date(utc(year, 0, 4));
  const day = fourthOfJanuary.getUTCDay() || 7;
  const monday = new Date(fourthOfJanuary);
  monday.setUTCDate(fourthOfJanuary.getUTCDate() - day + 1 + (week - 1) * 7);
  return monday;
}

export function inputDateIsoWeek(date: Date): string {
  return numberToWeekValue(date.getTime());
}

export function inputIsoWeekDate(value: string): Date {
  const match = /^(\d{4,})-W(\d{2})$/.exec(value);
  if (!match) {
    return new Date(Number.NaN);
  }
  // Years start at 0001 (0001-W01 is valid; 0000-W50 isn't).
  if (Number(match[1]) < 1) {
    return new Date(Number.NaN);
  }
  const date = isoWeekStart(Number(match[1]), Number(match[2]));
  return inputDateIsoWeek(date) === value ? date : new Date(Number.NaN);
}

function isValidDateValue(value: string): boolean {
  const match = /^(\d{4,})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(utc(year, month - 1, day));
  return (
    year >= 1 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeDateTimeLocalValue(value: string): string {
  const match = /^(\d{4,}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/.exec(value);
  if (!match || !isValidDateValue(match[1])) {
    return "";
  }
  const time = normalizeTimeValue(match[2]);
  if (!time) {
    return "";
  }
  // Past the largest time a Date holds (275760-09-13T00:00Z) is invalid, as in Chromium.
  const normalized = `${match[1]}T${time}`;
  return Number.isNaN(dateTimeLocalValueAsNumber(normalized)) ? "" : normalized;
}

function sanitizeMonthValue(value: string): string {
  const number = validMonthValueAsNumber(value);
  if (Number.isNaN(number)) {
    return "";
  }
  return value;
}

function validMonthValueAsNumber(value: string): number {
  const match = /^(\d{4,})-(\d{2})$/.exec(value);
  if (!match) {
    return Number.NaN;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  // A month starting past the largest time a Date holds (275760-09) is invalid, as in
  // Chromium.
  if (year < 1 || month < 1 || month > 12 || Number.isNaN(utc(year, month - 1))) {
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

function sanitizeWeekValue(value: string): string {
  const date = inputIsoWeekDate(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return value;
}

/** A valid floating-point number, as the HTML Standard defines it. */
function isValidNumberValue(value: string): boolean {
  return (
    /^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value) && Number.isFinite(Number(value))
  );
}

function isValidTimeValue(value: string): boolean {
  const match = /^(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/.exec(value);
  return (
    match !== null &&
    Number(match[1]) <= 23 &&
    Number(match[2]) <= 59 &&
    Number(match[3] ?? 0) <= 59
  );
}
