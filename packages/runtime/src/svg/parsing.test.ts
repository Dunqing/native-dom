import { describe, expect, it } from "vite-plus/test";
import { Window } from "../index.js";

// Values checked against Chromium.

type Matrix = { a: number; b: number; c: number; d: number; e: number; f: number };
type Transform = { type: number; matrix: Matrix };
type Length = {
  unitType: number;
  value: number;
  valueInSpecifiedUnits: number;
  valueAsString: string;
  convertToSpecifiedUnits(unitType: number): void;
};

function svgElement(tag: string, attributes: Record<string, string>): Record<string, unknown> {
  const { document } = new Window();
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, value);
  }
  document.body.append(element);
  return element as unknown as Record<string, unknown>;
}

describe("SVG transform lists", () => {
  const items = (transform: string): string[] => {
    const list = (svgElement("g", { transform }).transform as { baseVal: Transform[] }).baseVal;
    return Array.from(list, ({ type, matrix: { a, b, c, d, e, f } }) =>
      [type, a, b, c, d, e, f].join(" ")
    );
  };

  it("scales by both factors", () => {
    expect(items("scale(1 2)")).toEqual(["3 1 0 0 2 0 0"]);
    expect(items("scale(1)")).toEqual(["3 1 0 0 1 0 0"]);
    expect(items("scale(2)")).toEqual(["3 2 0 0 2 0 0"]);
  });

  it("accepts SVG number and separator syntax", () => {
    expect(items("translate(1-2)")).toEqual(["2 1 0 0 1 1 -2"]);
    expect(items("translate(.5.5)")).toEqual(["2 1 0 0 1 0.5 0.5"]);
    expect(items("translate(1e1 +2)")).toEqual(["2 1 0 0 1 10 2"]);
    expect(items(" translate ( 1 , 2 ) ")).toEqual(["2 1 0 0 1 1 2"]);
    expect(items("translate(1)scale(2)")).toEqual(["2 1 0 0 1 1 0", "3 2 0 0 2 0 0"]);
    expect(items("translate(1,2)  ,  scale(2)")).toEqual(["2 1 0 0 1 1 2", "3 2 0 0 2 0 0"]);
  });

  it("drops the whole list when any of it is invalid", () => {
    for (const invalid of [
      "translate(a b)",
      "translate(1 b)",
      "translate(1 2) foo(1)",
      "translate(1 2) translate(1 2 3)",
      "TRANSLATE(1 2)",
      "translate(1 2),",
      ",translate(1 2)",
      "translate(1 2),,scale(2)",
      "translate(1,,2)",
      "scale(1,2,)",
      "translate(1. 2)",
      "translate(1px 2)",
      "translate()",
      "translate(1 2",
      "translate(1e400)"
    ]) {
      expect(items(invalid), invalid).toEqual([]);
    }
  });
});

describe("SVG lengths", () => {
  const length = (width: string | null): Length => {
    const attributes: Record<string, string> = width === null ? {} : { width };
    return (svgElement("rect", attributes).width as { baseVal: Length }).baseVal;
  };
  const read = (width: string) => {
    const { unitType, value, valueInSpecifiedUnits } = length(width);
    return [unitType, value, valueInSpecifiedUnits];
  };

  it("converts points and picas at CSS ratios", () => {
    expect(read("3pt")).toEqual([9, 4, 3]);
    expect(read("1pc")).toEqual([10, 16, 1]);
    const points = length("96px");
    points.convertToSpecifiedUnits(9);
    expect(points.valueAsString).toBe("72pt");
    const picas = length("96px");
    picas.convertToSpecifiedUnits(10);
    expect(picas.valueAsString).toBe("6pc");
    const set = length("1pt");
    set.value = 8;
    expect(set.valueAsString).toBe("6pt");
  });

  it("parses signs, exponents, whitespace and unit case", () => {
    expect(read("-5")).toEqual([1, -5, -5]);
    expect(read("-5px")).toEqual([5, -5, -5]);
    expect(read("+5")).toEqual([1, 5, 5]);
    expect(read("1e2")).toEqual([1, 100, 100]);
    expect(read("1.5e-1px")).toEqual([5, 0.15, 0.15]);
    expect(read(".5")).toEqual([1, 0.5, 0.5]);
    expect(read(" 5 ")).toEqual([1, 5, 5]);
    expect(read("5PX")).toEqual([5, 5, 5]);
    expect(read("-.5in")).toEqual([8, -48, -0.5]);
    expect(length("-0.5em").unitType).toBe(3);
  });

  it("takes CSS units SVGLength has no type for", () => {
    const q = length("1Q");
    expect([q.unitType, q.value, q.valueInSpecifiedUnits]).toEqual([0, 96 / 101.6, 1]);
    for (const unit of ["rem", "vw", "dvh", "vmin", "ch", "cqw"]) {
      const relative = length(`2${unit}`);
      expect([relative.unitType, relative.valueInSpecifiedUnits], unit).toEqual([0, 2]);
    }
  });

  it("reads an invalid or missing length as the number 0", () => {
    for (const invalid of ["abc", "5.", "5e", "5constructor", "5foo", "0x10", "5 px", "5 "]) {
      expect(read(invalid), invalid).toEqual([1, 0, 0]);
    }
    expect(length(null).unitType).toBe(1);
  });
});
