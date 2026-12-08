import { Node } from "./index.js";

/** The child text content: the data of the Text node children, concatenated. */
export function titleTextContent(title: Node): string {
  let text = "";
  for (let child = title.firstChild; child !== null; child = child.nextSibling) {
    if (child.nodeType === Node.TEXT_NODE) {
      text += (child as unknown as { data: string }).data;
    }
  }
  return text;
}
