import { getAttributeOf, hasAttributeOf, setAttributeOf } from "./attribute-access.js";
import type { Element } from "./index.js";

type NumericElement = Element & {
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
};

const METER_ATTRIBUTES = ["high", "low", "max", "min", "optimum", "value"];

export function installNumericElementAccessors(
  HTMLMeterElement: { prototype: object },
  HTMLProgressElement: { prototype: object }
): void {
  const meterDescriptors: PropertyDescriptorMap = {};
  for (const property of METER_ATTRIBUTES) {
    meterDescriptors[property] = {
      configurable: true,
      enumerable: true,
      get(this: NumericElement): number {
        return meterValue(this, property);
      },
      set(this: NumericElement, value: unknown): void {
        const number = finiteReflectedDouble("HTMLMeterElement", property, value);
        setAttributeOf(this, property, String(number));
      }
    };
  }
  Object.defineProperties(HTMLMeterElement.prototype, meterDescriptors);

  Object.defineProperties(HTMLProgressElement.prototype, {
    max: {
      configurable: true,
      enumerable: true,
      get(this: NumericElement): number {
        return parseProgressMax(this);
      },
      set(this: NumericElement, value: unknown): void {
        const number = finiteReflectedDouble("HTMLProgressElement", "max", value);
        // A max that isn't positive is ignored.
        if (number > 0) {
          setAttributeOf(this, "max", String(number));
        }
      }
    },
    position: {
      configurable: true,
      enumerable: true,
      get(this: NumericElement): number {
        if (!hasAttributeOf(this, "value")) {
          return -1;
        }
        return parseProgressValue(this) / parseProgressMax(this);
      }
    },
    value: {
      configurable: true,
      enumerable: true,
      get(this: NumericElement): number {
        return parseProgressValue(this);
      },
      set(this: NumericElement, value: unknown): void {
        const number = finiteReflectedDouble("HTMLProgressElement", "value", value);
        setAttributeOf(this, "value", String(number >= 0 ? number : 0));
      }
    }
  });
}

/** `value` as a double, throwing the TypeError a non-finite value gets from a setter. */
export function finiteReflectedDouble(
  elementName: string,
  propertyName: string,
  value: unknown
): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new TypeError(
      `Failed to set the '${propertyName}' property on '${elementName}': The provided double value is non-finite.`
    );
  }
  return number;
}

/** The HTML Standard's rules for parsing floating-point number values. */
export function parseHTMLFloat(value: string | null): number {
  if (value === null) {
    return Number.NaN;
  }
  const trimmed = value.replace(/^[\t\n\f\r ]+/, "");
  if (!/^[-+]?(?:\d|\.\d)/.test(trimmed)) {
    return Number.NaN;
  }
  const number = Number.parseFloat(trimmed.startsWith("+") ? trimmed.slice(1) : trimmed);
  return Number.isFinite(number) ? number : Number.NaN;
}

function meterAttribute(element: NumericElement, name: string, fallback: number): number {
  const parsed = parseHTMLFloat(getAttributeOf(element, name));
  return Number.isNaN(parsed) ? fallback : parsed;
}

/** The meter's minimum, maximum, actual value and boundaries, as the HTML Standard derives them. */
function meterValue(element: NumericElement, name: string): number {
  const min = meterAttribute(element, "min", 0);
  if (name === "min") {
    return min;
  }
  const max = Math.max(min, meterAttribute(element, "max", 1));
  const clamp = (number: number): number => Math.min(max, Math.max(min, number));
  switch (name) {
    case "max":
      return max;
    case "value":
      return clamp(meterAttribute(element, "value", 0));
    case "optimum":
      return clamp(meterAttribute(element, "optimum", min + (max - min) / 2));
    default: {
      const low = clamp(meterAttribute(element, "low", min));
      if (name === "low") {
        return low;
      }
      return Math.min(max, Math.max(low, meterAttribute(element, "high", max)));
    }
  }
}

function parseProgressMax(element: NumericElement): number {
  const parsed = parseHTMLFloat(getAttributeOf(element, "max"));
  return parsed > 0 ? parsed : 1;
}

function parseProgressValue(element: NumericElement): number {
  const parsed = parseHTMLFloat(getAttributeOf(element, "value"));
  return parsed >= 0 ? Math.min(parsed, parseProgressMax(element)) : 0;
}
