// „Ganz zeigen“ in the text's line grid (r14-gl5 Sammelrunde, R14-GL6-G6; Gestaltungsprüfung GL6: „„Ganz zeigen“ im
// Zeilenraster“). A card whose fixed height cuts its text off shows the fade and „Ganz zeigen“ (KONZEPT-LEINWAND §3, PW-9). Before,
// the button sat on the card's bottom edge, whatever the lines above it: in a note 96 high 6 px under the slot of the next line
// with a mouse, 2 px over it at the touch. Now it takes the slot of the first line it replaces: its text's middle on that line's
// middle, the quiet foot from that line's top down, every line above it whole.

/** A line of drawn text, in the card's own units from its top edge. */
export interface LineBox {
  top: number;
  bottom: number;
}

/** Where „Ganz zeigen“ goes: its text's middle and the top of the quiet foot under the fade, in the card's units from its top. */
export interface WholeSlot {
  center: number;
  footTop: number;
}

/**
 * The lines of drawn text from the boxes of its pieces (a line may come in several: a bullet, a bold word): boxes whose middles
 * lie within `join` of each other are one line. Sorted from the top; boxes without height are left out.
 */
export function textLines(boxes: readonly LineBox[], join = 3): LineBox[] {
  const sorted = boxes.filter((b) => b.bottom > b.top).sort((a, b) => a.top + a.bottom - (b.top + b.bottom));
  const lines: LineBox[] = [];
  for (const b of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs((b.top + b.bottom) / 2 - (last.top + last.bottom) / 2) <= join) {
      last.top = Math.min(last.top, b.top);
      last.bottom = Math.max(last.bottom, b.bottom);
    } else lines.push({ ...b });
  }
  return lines;
}

/**
 * The slot for „Ganz zeigen“ in a card `frameHeight` high: the lowest line (never the first – at least one whole line stays) whose
 * middle lets the button's text (`textHeight` high) end at least `room` above the card's bottom edge. Undefined when no line
 * but the first allows it (the button then stays on the bottom edge).
 */
export function wholeSlot(lines: readonly LineBox[], frameHeight: number, textHeight: number, room: number): WholeSlot | undefined {
  for (let i = lines.length - 1; i >= 1; i--) {
    const line = lines[i]!;
    const center = (line.top + line.bottom) / 2;
    if (center + textHeight / 2 <= frameHeight - room) return { center, footTop: line.top };
  }
  return undefined;
}
