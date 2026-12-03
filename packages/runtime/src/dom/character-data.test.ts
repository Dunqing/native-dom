import { expect, it } from "vite-plus/test";
import { CharacterData, ProcessingInstruction, Window } from "../index.js";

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
