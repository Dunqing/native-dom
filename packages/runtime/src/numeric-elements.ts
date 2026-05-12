import type { Element } from "./index.js";

type NumericElement = Element & {
  getAttribute(name: string): string | null;
  hasAttribute(name: string): boolean;
  setAttribute(name: string, value: string): void;
};

const METER_ATTRIBUTE_DEFAULTS: Record<string, number> = {
  high: 1,
  low: 0,
  max: 1,
  min: 0,
  optimum: 0.5,
  value: 0
};

export function installNumericElementAccessors(
  HTMLMeterElement: { prototype: object },
  HTMLProgressElement: { prototype: object }
): void {
  const meterDescriptors: PropertyDescriptorMap = {};
  for (const property of Object.keys(METER_ATTRIBUTE_DEFAULTS)) {
    meterDescriptors[property] = {
      configurable: true,
      enumerable: true,
      get(this: NumericElement): number {
        return parseMeterAttribute(this, property);
      },
      set(this: NumericElement, value: unknown): void {
        const number = finiteReflectedDouble("HTMLMeterElement", property, value);
        this.setAttribute(property, String(Math.min(1, Math.max(0, number))));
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
        this.setAttribute("max", String(number >= 0 ? number : 1));
      }
    },
    position: {
      configurable: true,
      enumerable: true,
      get(this: NumericElement): number {
        if (!this.hasAttribute("value")) {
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
        this.setAttribute("value", String(number >= 0 ? number : 0));
      }
    }
  });
}

function finiteReflectedDouble(elementName: string, propertyName: string, value: unknown): number {
  const number = Number(value);
  if (!Number.isFinite(number)) {
    throw new TypeError(
      `Failed to set the '${propertyName}' property on '${elementName}': The provided double value is non-finite.`
    );
  }
  return number;
}

function parseMeterAttribute(element: NumericElement, name: string): number {
  const parsed = Number.parseFloat(element.getAttribute(name) ?? "");
  if (!Number.isFinite(parsed)) {
    return METER_ATTRIBUTE_DEFAULTS[name] ?? 0;
  }
  return Math.min(1, Math.max(0, parsed));
}

function parseProgressMax(element: NumericElement): number {
  const parsed = Number.parseFloat(element.getAttribute("max") ?? "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function parseProgressValue(element: NumericElement): number {
  const parsed = Number.parseFloat(element.getAttribute("value") ?? "");
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}
