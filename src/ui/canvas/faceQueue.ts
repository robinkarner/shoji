// Native variant of faceQueue.web.ts (r12c/p17b requirement 3): no flushSync outside react-dom – the queue grants a fixed batch
// of faces per task (cards in view first, then the reserve), one task after the other; React renders each batch on its own.

/** Faces per task natively (the card renders of one batch stay small). */
const BATCH = 6;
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

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  setTimeout(run, 0);
}

function run(): void {
  scheduled = false;
  queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
  let n = 0;
  while (queue.length > 0 && n < BATCH) {
    const t = queue.shift()!;
    if (t.done) continue;
    t.done = true;
    t.grant();
    n += 1;
  }
  if (queue.length > 0) schedule();
}

export function requestFace(priority: number, grant: () => void): () => void {
  const t: Ticket = { priority, seq: seq++, grant, done: false };
  queue.push(t);
  schedule();
  return () => {
    t.done = true;
  };
}

export function pendingFaces(): number {
  return queue.filter((t) => !t.done).length;
}
