import { expect, it } from "vite-plus/test";
import { CharacterData, type Element, ProcessingInstruction, Window } from "../index.js";

it("exposes CharacterData as the text-like node base class", () => {
  const window = new Window();
  const text = window.document.createTextNode("hello");
  const comment = window.document.createComment("note");
  const instruction = window.document.createProcessingInstruction("xml", "value");

  expect(window.CharacterData).toBe(CharacterData);
  expect(() => new (window.CharacterData as unknown as { new (): CharacterData })()).toThrow(
    TypeError
  );
  expect(text).toBeInstanceOf(window.CharacterData);
  expect(comment).toBeInstanceOf(window.CharacterData);
  expect(instruction).toBeInstanceOf(window.CharacterData);
  text.replaceData(1, 3, "ey");
  comment.appendData("!");
  instruction.insertData(0, "prefix:");

  expect(text.data).toBe("heyo");
  expect(comment.substringData(0, 4)).toBe("note");
  expect(instruction.data).toBe("prefix:value");
});

it("supports CharacterData and Text mutation helpers", () => {
  const window = new Window();
  const comment = window.document.createComment("test");

  expect(comment.length).toBe(4);
  comment.appendData(" data");
  expect(comment.data).toBe("test data");
  comment.deleteData(4, 1);
  expect(comment.data).toBe("testdata");
  comment.insertData(4, "-");
  expect(comment.data).toBe("test-data");
  comment.replaceData(5, 4, "value");
  expect(comment.substringData(0, 4)).toBe("test");
  expect(comment.data).toBe("test-value");

  const first = window.document.createTextNode("Hello");
  const second = window.document.createTextNode("World");
  window.document.body.append(first, second);
  expect(first.wholeText).toBe("HelloWorld");
  const tail = first.splitText(2);
  expect(first.data).toBe("He");
  expect(tail.data).toBe("llo");
  expect(first.nextSibling).toBe(tail);
  expect(tail.wholeText).toBe("HelloWorld");
  expect(() => first.splitText(10)).toThrow(window.DOMException);

  const instruction = window.document.createProcessingInstruction("xml-stylesheet", "href='x'");
  expect(instruction).toBeInstanceOf(ProcessingInstruction);
  expect(instruction.nodeType).toBe(window.Node.PROCESSING_INSTRUCTION_NODE);
  expect(instruction.target).toBe("xml-stylesheet");
  expect(instruction.data).toBe("href='x'");
  expect(instruction.ownerDocument).toBe(window.document);
  expect(
    instruction.isEqualNode(
      window.document.createProcessingInstruction("xml-stylesheet", "href='x'")
    )
  ).toBe(true);
  expect(() => window.document.createProcessingInstruction("-bad", "")).toThrow(
    window.DOMException
  );
  expect(() => window.document.createProcessingInstruction("ok", "bad?>")).toThrow(
    window.DOMException
  );
});

it("keeps processing instructions through clones, serialization and the XML parser, as Chromium does", () => {
  const window = new Window();
  const { document } = window;
  const div = document.createElement("div");
  div.append(
    document.createProcessingInstruction("a", ""),
    document.createProcessingInstruction("b", "x y")
  );
  // The native node is a processing instruction, so a clone and the parent's markup keep it.
  expect(div.innerHTML).toBe("<?a ?><?b x y?>");
  const clone = div.cloneNode(true) as Element;
  expect(clone.lastChild?.nodeType).toBe(7);
  expect((clone.lastChild as ProcessingInstruction).target).toBe("b");
  expect(clone.lastChild?.nodeValue).toBe("x y");
  expect(clone.innerHTML).toBe("<?a ?><?b x y?>");
  expect(div.isEqualNode(clone)).toBe(true);
  // A TreeWalker shows it for SHOW_PROCESSING_INSTRUCTION and not for SHOW_COMMENT.
  div.prepend(document.createComment("c"));
  const iterator = document.createNodeIterator(div, window.NodeFilter.SHOW_COMMENT);
  expect(iterator.nextNode()?.nodeName).toBe("#comment");
  expect(iterator.nextNode()).toBeNull();
  const instructions = document.createNodeIterator(
    div,
    window.NodeFilter.SHOW_PROCESSING_INSTRUCTION
  );
  expect(instructions.nextNode()?.nodeName).toBe("a");

  const xml = new window.DOMParser().parseFromString(
    "<?top  a b ?><r><?t d?><?e?></r>",
    "application/xml"
  );
  const top = xml.firstChild as ProcessingInstruction;
  expect([top.nodeType, top.target, top.data]).toEqual([7, "top", "a b "]);
  expect(
    [...xml.documentElement!.childNodes].map((node) => [node.nodeType, node.nodeName])
  ).toEqual([
    [7, "t"],
    [7, "e"]
  ]);
  expect(new window.XMLSerializer().serializeToString(xml)).toBe(
    "<?top a b ?><r><?t d?><?e ?></r>"
  );
});

it("counts CDATA sections in wholeText, as they are Text nodes", () => {
  const window = new Window();
  const xml = new window.DOMParser().parseFromString("<r>a<![CDATA[b]]>c<i/>d</r>", "text/xml");
  const [text, cdata] = [...xml.documentElement!.childNodes] as unknown as Text[];
  // Chromium 158: "abc" for both.
  expect([text!.wholeText, cdata!.wholeText]).toEqual(["abc", "abc"]);
  window.close();
});
