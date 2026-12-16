// The staged switch of the cards' semantic zoom level (r12c/p17b requirement 3: „Die Umstellung läuft per startTransition
// gestaffelt (zuerst die Karten im sichtbaren Ausschnitt, dann der Puffer), die MarkdownReader-Inhalte in Häppchen (je höchstens
// 8 ms Arbeit je Task); bis ein Inhalt steht, zeigt die Karte den Inhalt der vorigen Stufe in ihrer Größe“). A card whose level
// changed asks here for its new face; the queue grants in tasks of its own (a MessageChannel message, no 4-ms clamp of a
// timeout), cards in view first, then the reserve – each grant renders that card's face synchronously (flushSync) so the task
// knows what it cost and stops at 8 ms; the next task follows at once. Native: faceQueue.ts (a fixed batch per frame).

import { flushSync } from 'react-dom';

/** Work per task (requirement 3: „je höchstens 8 ms Arbeit je Task“). */
export const FACE_TASK_MS = 8;

interface Ticket {
  priority: number;
  seq: number;
  grant: () => void;
  done: boolean;
}

const queue: Ticket[] = [];
let seq = 0;
let scheduled = false;
let channel: MessageChannel | undefined;

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  if (typeof MessageChannel !== 'undefined') {
    if (!channel) {
      channel = new MessageChannel();
      channel.port1.onmessage = run;
    }
    channel.port2.postMessage(0);
  } else setTimeout(run, 0);
}

function run(): void {
  scheduled = false;
  queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
  const start = performance.now();
  // at least one face per task, so a slow one cannot stall the queue
  while (queue.length > 0) {
    const t = queue.shift()!;
    if (t.done) continue;
    t.done = true;
    flushSync(t.grant);
    if (performance.now() - start >= FACE_TASK_MS) break;
  }
  if (queue.length > 0) schedule();
}

/**
 * Asks for a card's new face: `grant` sets its state (rendered at once, in a task of the queue). `priority` 0 = in view, 1 = the
 * reserve. The result withdraws the request (the card unmounted or its level changed again).
 */
export function requestFace(priority: number, grant: () => void): () => void {
  const t: Ticket = { priority, seq: seq++, grant, done: false };
  queue.push(t);
  schedule();
  return () => {
    t.done = true;
  };
}

/** Faces still waiting (tests, the measurement). */
export function pendingFaces(): number {
  return queue.filter((t) => !t.done).length;
}
