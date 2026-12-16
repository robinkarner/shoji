// r13-g10 (R13-G2-B2): a change of the compartments' kind asks only when something the user made would go – the untouched start
// of a kind (G2-E1: „Eigene“ one „Neues Fach“, „Wochentage“ Mo–Fr, „Projekt“ Plan · Do · Done) changes without a question.

import { describe, expect, it } from 'vitest';

import { daySlot, plainSlot, templateDays, weekdaySlotsFor } from '../../src/core/domain/slots';
import { defaultStages, isKindStart } from '../../src/core/domain/stages';
import type { Weekday } from '../../src/core/domain/types';

let n = 0;
const newId = () => `s${++n}`;
const NEW = 'Neues Fach';

describe('isKindStart', () => {
  it('each kind’s own start is untouched', () => {
    expect(isKindStart([plainSlot(newId(), NEW)], 'free', NEW)).toBe(true);
    expect(isKindStart(weekdaySlotsFor([], templateDays('workweek'), newId), 'weekdays', NEW)).toBe(true);
    expect(isKindStart(defaultStages(newId), 'stages', NEW)).toBe(true);
  });

  it('a renamed, added or removed compartment is the user’s work', () => {
    expect(isKindStart([plainSlot(newId(), 'Uni')], 'free', NEW), 'renamed').toBe(false);
    expect(isKindStart([plainSlot(newId(), NEW), plainSlot(newId(), NEW)], 'free', NEW), 'a second one').toBe(false);
    const days = weekdaySlotsFor([], templateDays('workweek'), newId);
    expect(isKindStart(days.slice(0, 4), 'weekdays', NEW), 'Fr switched off').toBe(false);
    expect(isKindStart([...days, daySlot(newId(), 6 as Weekday)], 'weekdays', NEW), 'Sa switched on').toBe(false);
    const stages = defaultStages(newId);
    expect(isKindStart([{ ...stages[0], label: 'Idee' }, ...stages.slice(1)], 'stages', NEW), 'stage renamed').toBe(false);
    expect(isKindStart(stages.slice(1), 'stages', NEW), 'a stage less').toBe(false);
  });

  it('another kind’s start is not this kind’s start', () => {
    expect(isKindStart(defaultStages(newId), 'free', NEW)).toBe(false);
    expect(isKindStart([plainSlot(newId(), NEW)], 'stages', NEW)).toBe(false);
    expect(isKindStart([plainSlot(newId(), NEW)], 'weekdays', NEW)).toBe(false);
  });
});
