// Has a card its meta line (r13-g31, Paket G31 requirement 1)? ONE rule for every place that decides a board or phone card's
// height: the board's layout (Board measures), the card's landing (Card: the line without the label, `metaOther`, and what keeps
// the line wherever it lands, LandMeta.fixed in core/layout/landHeight), the drag's lift (useBoardDrag: liftHasMeta and the other
// height) and the view itself (CardView draws the line by it – the ghost and the phone card, whose page measures it, follow).
// The line stands for what it shows: the date, documents (the paperclip), a routine's flame and goal, a shown label, a short note
// (its sign), an estimated duration „~1 h“ (r13-kd7). Its text never decides it: „seit Mo“ (G21-E2) only rewords the date of an open task from an earlier day and a
// label's shade (G19) only colours its tag – neither adds nor removes the line (MetaLineFacts carries no text and no shade).
// Pure TypeScript, deterministic; the height of the line is core/layout/density cardHeight.

/** What travels with a card wherever it lands (documents, a routine's signs, a note): it keeps the line in every column. */
export interface CarriedMeta {
  /** The item has documents (the paperclip with the number). */
  docs: boolean;
  /** A routine without points carries flame and goal in the line (core/layout/routineCard routineMetaLine). */
  routine: boolean;
  /** The item shows a short note (core/domain/shortNote hasShortNote): its sign. */
  note: boolean;
  /**
   * r13-kd7 (KD7 requirement 5, V141): the item shows an estimate „~1 h“ (core/domain/duration estimateShown – no clock time); it
   * travels with the card like a note. Absent = none.
   */
  duration?: boolean;
}

/** All that decides the line: what travels with the card, its date and whether its label shows where it stands. */
export interface MetaLineFacts extends CarriedMeta {
  /** The item has a date – its day, „seit Mo“ or a time stands in the line. */
  dated: boolean;
  /** A label shows on the card in its column (core/domain/labels shownLabelOf), whatever its shade. */
  label: boolean;
}

/** Does the card show its meta line? */
export function hasMetaLine(f: MetaLineFacts): boolean {
  return f.dated || f.label || keepsMetaLine(f);
}

/**
 * Does the card keep its line wherever it lands – the date aside (a compartment of a day may give or take it) and the label aside
 * (one bound to a column shows only there; landHeight decides both)?
 */
export function keepsMetaLine(f: CarriedMeta): boolean {
  return f.docs || f.routine || f.note || !!f.duration;
}
