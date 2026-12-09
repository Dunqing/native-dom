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

describe("SVG length resolution and serialization", () => {
  type FullLength = Length & {
    valueAsString: string;
    newValueSpecifiedUnits(unitType: number, value: number): void;
  };
  // The root's font size is 20px, the <svg>'s 16px; the viewport is 800 x 600.
  const setup = () => {
    const window = new Window({ width: 800, height: 600 });
    const { document } = window;
    document.documentElement.setAttribute("style", "font-size: 20px");
    document.body.innerHTML = `<svg viewBox="0 0 400 200" style="font-size: 16px"></svg>`;
    return { window, document, svg: document.querySelector("svg")! };
  };
  const attached = (tag: string, name: string, value: string) => {
    const { document, svg } = setup();
    const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
    element.setAttribute(name, value);
    svg.append(element);
    const length = (element as unknown as Record<string, { baseVal: FullLength }>)[name].baseVal;
    return { element, length };
  };
  const read = (value: string, name = "width", tag = "rect") => {
    const { length } = attached(tag, name, value);
    return [length.valueAsString, length.unitType, length.valueInSpecifiedUnits, length.value];
  };

  it("reserializes the parsed length, as Chromium does", () => {
    expect(read("+5")).toEqual(["5", 1, 5, 5]);
    expect(read("1e2")).toEqual(["100", 1, 100, 100]);
    expect(read("5PX")).toEqual(["5px", 5, 5, 5]);
    expect(read("abc")).toEqual(["0", 1, 0, 0]);
    expect(read("")).toEqual(["0", 1, 0, 0]);
    expect(read("-0")[0]).toBe("0");
    expect(read("1Q")[0]).toBe("1q");
    expect(read("2REM")[0]).toBe("2rem");
    // Six significant digits, as printf's %g.
    expect(read("1.23456789px")[0]).toBe("1.23457px");
    expect(read("1e-7")[0]).toBe("1e-07");
    expect(read("1e21")[0]).toBe("1e+21");
    expect(read("123456789")[0]).toBe("1.23457e+08");
    // getAttribute keeps the text as written.
    const { element, length } = attached("rect", "width", "1.23456789px");
    expect([length.valueAsString, element.getAttribute("width")]).toEqual([
      "1.23457px",
      "1.23456789px"
    ]);
  });

  it("parses math functions and simplifies them", () => {
    expect(read("calc(10px + 5px)")).toEqual(["calc(15px)", 0, 0, 15]);
    expect(read("CALC(1px + 2px)")).toEqual(["calc(3px)", 0, 0, 3]);
    expect(read("calc(10px*2)")).toEqual(["calc(20px)", 0, 0, 20]);
    expect(read("calc(2 * 3)")).toEqual(["calc(6)", 0, 0, 6]);
    expect(read("calc(1px + 1in)")[0]).toBe("calc(97px)");
    expect(read("calc(-5px)")).toEqual(["calc(-5px)", 0, 0, -5]);
    expect(read(" calc(1px) ")[0]).toBe("calc(1px)");
    expect(read("calc(0.333333333px)")[0]).toBe("calc(0.333333px)");
    expect(read("min(1px, 2px)")).toEqual(["calc(1px)", 0, 0, 1]);
    // Font-relative parts resolve against the element, percentages against the viewport.
    expect(read("calc(1em + 5px)")).toEqual(["calc(1em + 5px)", 0, 0, 21]);
    expect(read("calc( 1PX  +  2Em )")[0]).toBe("calc(2em + 1px)");
    expect(read("calc(50% + 5px)")).toEqual(["calc(50% + 5px)", 0, 0, 205]);
    expect(read("calc(25% + 5px)", "y")[3]).toBe(55);
    // The value keeps the precision the serialization rounds.
    expect(read("calc(0.333333333px)")[3]).toBeCloseTo(1 / 3, 7);
    expect(read("calc(1em + 1px)", "x1", "line")[3]).toBe(17);
    // CSS closes a function left open at the end.
    expect(read("calc(1px")).toEqual(["calc(1px)", 0, 0, 1]);
    for (const invalid of ["calc(10px + 5)", "calc(1px) x"]) {
      expect(read(invalid), invalid).toEqual(["0", 1, 0, 0]);
    }
  });

  it("resolves relative units for an element in a document", () => {
    expect(read("-0.5em")).toEqual(["-0.5em", 3, -0.5, -8]);
    expect(read("1.5em")[3]).toBe(24);
    expect(read("2rem")[3]).toBe(40);
    expect(read("10vw")[3]).toBe(80);
    expect(read("50%")[3]).toBe(200);
    expect(read("50%", "y")[3]).toBe(100);
    expect(read("50%", "r", "circle")[3]).toBeCloseTo(158.113883, 5);
    expect(read("2ch")[3]).toBe(16);
    expect(read("1ex")).toEqual(["1ex", 4, 1, 7.34375]);
    expect(read("1cap")[3]).toBe(10.4765625);
    expect(read("1ic")[3]).toBe(16);
    // User units aren't zoomed.
    const { document, svg } = setup();
    svg.setAttribute("style", "font-size: 16px; zoom: 2");
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("width", "calc(10px + 1em)");
    rect.setAttribute("height", "1em");
    svg.append(rect);
    const value = (name: string) =>
      (rect as unknown as Record<string, { baseVal: FullLength }>)[name].baseVal.value;
    expect([value("width"), value("height")]).toEqual([26, 16]);
  });

  it("writes and converts relative lengths", () => {
    const write = (value: string, change: (length: FullLength) => void) => {
      const { element, length } = attached("rect", "width", value);
      change(length);
      return element.getAttribute("width");
    };
    expect(write("1.5em", (l) => (l.value = 40))).toBe("2.5em");
    expect(write("2rem", (l) => (l.value = 10))).toBe("0.5rem");
    expect(write("50%", (l) => (l.value = 100))).toBe("25%");
    expect(write("2em", (l) => (l.valueInSpecifiedUnits = 3))).toBe("3em");
    expect(write("10vw", (l) => l.convertToSpecifiedUnits(1))).toBe("80");
    expect(write("1ex", (l) => l.convertToSpecifiedUnits(1))).toBe("7.34375");
    expect(write("2em", (l) => l.convertToSpecifiedUnits(5))).toBe("32px");
    expect(write("32px", (l) => l.convertToSpecifiedUnits(3))).toBe("2em");
    expect(write("32px", (l) => l.convertToSpecifiedUnits(2))).toBe("8%");
    expect(write("32px", (l) => l.newValueSpecifiedUnits(3, 2))).toBe("2em");
    expect(write("1px", (l) => (l.value = 1 / 3))).toBe("0.333333px");
    // A unit that resolves to 0 (here no font size) takes 0, as in Chromium.
    const { element, length } = attached("rect", "width", "2em");
    element.setAttribute("style", "font-size: 0");
    length.value = 10;
    expect(element.getAttribute("width")).toBe("0em");
    // A math function's new value is a number.
    expect(write("calc(10px + 5px)", (l) => (l.value = 30))).toBe("30");
    expect(write("calc(10px + 5px)", (l) => (l.valueInSpecifiedUnits = 30))).toBe("30");
    expect(write("calc(10px + 5px)", (l) => l.convertToSpecifiedUnits(5))).toBe("15px");
    // Setting valueAsString writes its serialization, and rejects an invalid length.
    expect(write("1", (l) => (l.valueAsString = "+5PX"))).toBe("5px");
    expect(() => write("1", (l) => (l.valueAsString = "abc"))).toThrow(
      expect.objectContaining({
        name: "SyntaxError",
        message:
          "Failed to set the 'valueAsString' property on 'SVGLength': The value provided ('abc') is invalid."
      })
    );
    for (const [change, message] of [
      [
        (l: FullLength) => l.newValueSpecifiedUnits(0, 3),
        "Failed to execute 'newValueSpecifiedUnits' on 'SVGLength': Cannot set value with unknown or invalid units (0)."
      ],
      [
        (l: FullLength) => l.convertToSpecifiedUnits(0),
        "Failed to execute 'convertToSpecifiedUnits' on 'SVGLength': Cannot convert to unknown or invalid units (0)."
      ]
    ] as const) {
      expect(() => write("2ch", change)).toThrow(
        expect.objectContaining({ name: "NotSupportedError", message })
      );
    }
  });

  it("can't resolve relative lengths without an element in a document", () => {
    const { document, svg } = setup();
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    const width = (rect as unknown as { width: { baseVal: FullLength } }).width.baseVal;
    const error = (operation: string) =>
      expect.objectContaining({
        name: "NotSupportedError",
        message: `Failed to ${operation} 'SVGLength': Could not resolve relative length.`
      });
    rect.setAttribute("width", "2em");
    expect(() => width.value).toThrow(error("read the 'value' property from"));
    expect(() => (width.value = 3)).toThrow(error("set the 'value' property on"));
    expect(() => width.convertToSpecifiedUnits(5)).toThrow(
      error("execute 'convertToSpecifiedUnits' on")
    );
    rect.setAttribute("width", "5px");
    expect(() => width.convertToSpecifiedUnits(3)).toThrow(
      error("execute 'convertToSpecifiedUnits' on")
    );
    width.newValueSpecifiedUnits(3, 2);
    expect(rect.getAttribute("width")).toBe("2em");
    // An absolute math function still resolves; a relative one reads as 0.
    rect.setAttribute("width", "calc(10px + 5px)");
    expect([width.value, width.valueAsString]).toEqual([15, "calc(15px)"]);
    rect.setAttribute("width", "calc(1em)");
    expect(width.value).toBe(0);
    rect.setAttribute("width", "calc(0.0000001px)");
    expect([width.valueAsString, width.value]).toEqual(["calc(1e-07px)", 1e-7]);
    // A length of no element reads a math function as 0.
    const created = (svg as unknown as { createSVGLength(): FullLength }).createSVGLength();
    created.valueAsString = "calc(1px + 2px)";
    expect([created.valueAsString, created.value, created.unitType]).toEqual(["calc(3px)", 0, 0]);
    created.valueAsString = "2em";
    expect(() => created.value).toThrow(error("read the 'value' property from"));
  });

  it("reserializes length lists", () => {
    const { element } = attached("text", "x", "+5 1e2  5PX");
    const list = (element as unknown as { x: { baseVal: { getItem(i: number): FullLength } } }).x
      .baseVal;
    list.getItem(0).value = 7;
    expect(element.getAttribute("x")).toBe("7 100 5px");
  });
});

describe("SVG transform serialization", () => {
  const serialize = (transform: string): string | null => {
    const { document } = new Window();
    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    g.setAttribute("transform", transform);
    const list = (g as unknown as { transform: { baseVal: { appendItem(t: unknown): void } } })
      .transform.baseVal;
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg") as unknown as {
      createSVGTransform(): unknown;
    };
    list.appendItem(svg.createSVGTransform());
    return g.getAttribute("transform");
  };

  it("writes both arguments of translate and scale, and drops a zero centre", () => {
    expect(serialize("translate(5)")).toBe("translate(5 0) matrix(1 0 0 1 0 0)");
    expect(serialize("scale(2)")).toBe("scale(2 2) matrix(1 0 0 1 0 0)");
    expect(serialize("rotate(45 0 0)")).toBe("rotate(45) matrix(1 0 0 1 0 0)");
    expect(serialize("rotate(45)")).toBe("rotate(45) matrix(1 0 0 1 0 0)");
    expect(serialize("skewX(10)")).toBe("skewX(10) matrix(1 0 0 1 0 0)");
    expect(serialize("translate(1.5 2)")).toBe("translate(1.5 2) matrix(1 0 0 1 0 0)");
  });

  it("writes six significant digits", () => {
    const { document } = new Window();
    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
    g.setAttribute("transform", "rotate(45)");
    const item = (
      g as unknown as {
        transform: {
          baseVal: { getItem(i: number): { matrix: unknown; setMatrix(m: unknown): void } };
        };
      }
    ).transform.baseVal.getItem(0);
    item.setMatrix(item.matrix);
    expect(g.getAttribute("transform")).toBe("matrix(0.707107 0.707107 -0.707107 0.707107 0 0)");
  });
});
