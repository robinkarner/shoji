// Kaltstart-Marke 'jsStart' (Plan §0 C, §10.1; Befund kaltstart-und-ladezeit): reines Seiteneffekt-Modul, gehört als
// ERSTER Import in src/app/_layout.tsx (`import '@/dev/markJsStart';`). Importe werden in Quellreihenfolge ausgewertet und
// vor dem Modulkörper – ein Aufruf im Körper von _layout käme erst nach PerfHud, DbGate, Store, DragLayer … und der
// Kaltstart „JS → interaktiv“ fiele zu kurz aus. Nur perfMarks (rein, ohne React/RN/Reanimated); StoreBoot setzt dieselbe
// Marke als Rückfall, markColdStart zählt nur den ersten Wert.

import { markColdStart } from './perfMarks';

markColdStart('jsStart');
