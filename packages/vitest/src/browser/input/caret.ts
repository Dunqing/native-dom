// Caret movement in text controls, as Chromium's default actions do it. Lines
// here are the value's hard lines: there is no soft wrapping to follow.
const selectableInputTypes = new Set(["text", "search", "url", "tel", "password"]);

export function caretControl(target: any): target is HTMLInputElement | HTMLTextAreaElement {
  if (!target) return false;
  if (target.localName === "textarea") return true;
  return target.localName === "input" && selectableInputTypes.has(target.type);
}

/** Where the caret goes for `key` from `focus`, in `value`; `start`/`end` bound a selection. */
export function caretDestination(
  value: string,
  key: string,
  focus: number,
  start: number,
  end: number,
  multiline: boolean,
  extend: boolean,
  goalColumn?: number
): number {
  const lineStart = (position: number) => value.lastIndexOf("\n", position - 1) + 1;
  const lineEnd = (position: number) => {
    const next = value.indexOf("\n", position);
    return next === -1 ? value.length : next;
  };
  switch (key) {
    case "ArrowLeft":
      // A selection collapses to its start; Shift moves its focus.
      return !extend && start !== end ? start : Math.max(0, focus - 1);
    case "ArrowRight":
      return !extend && start !== end ? end : Math.min(value.length, focus + 1);
    case "Home":
      return multiline ? lineStart(focus) : 0;
    case "End":
      return multiline ? lineEnd(focus) : value.length;
    case "ArrowUp": {
      // On the first line (or in an <input>) the caret goes to the start.
      const from = !extend && start !== end ? start : focus;
      const current = lineStart(from);
      if (!multiline || current === 0) return 0;
      const previous = lineStart(current - 1);
      return Math.min(previous + (goalColumn ?? from - current), current - 1);
    }
    default: {
      // ArrowDown: on the last line (or in an <input>) the caret goes to the end.
      const from = !extend && start !== end ? end : focus;
      const currentEnd = lineEnd(from);
      if (!multiline || currentEnd === value.length) return value.length;
      const next = currentEnd + 1;
      return Math.min(next + (goalColumn ?? from - lineStart(from)), lineEnd(next));
    }
  }
}

let lastVertical: { target: Element; position: number; column: number } | null = null;

export function moveCaret(
  target: HTMLInputElement | HTMLTextAreaElement,
  key: string,
  shift: boolean
) {
  const start = target.selectionStart ?? 0;
  const end = target.selectionEnd ?? 0;
  const backward = target.selectionDirection === "backward";
  const anchor = backward ? end : start;
  const focus = backward ? start : end;
  const multiline = target.localName === "textarea";
  const vertical = multiline && (key === "ArrowUp" || key === "ArrowDown");
  // Up and Down keep the column the first of them started from, as long as
  // nothing else moved the caret in between.
  const goal =
    vertical && lastVertical?.target === target && lastVertical.position === focus
      ? lastVertical.column
      : undefined;
  const destination = caretDestination(
    target.value,
    key,
    focus,
    start,
    end,
    multiline,
    shift,
    goal
  );
  lastVertical = vertical
    ? {
        target,
        position: destination,
        column: goal ?? focus - (target.value.lastIndexOf("\n", focus - 1) + 1)
      }
    : null;
  if (!shift) {
    target.setSelectionRange(destination, destination);
  } else if (destination < anchor) {
    target.setSelectionRange(destination, anchor, "backward");
  } else {
    target.setSelectionRange(anchor, destination, destination === anchor ? "none" : "forward");
  }
}

/** Forgets the column that Up and Down keep. */
export function resetCaret(): void {
  lastVertical = null;
}
