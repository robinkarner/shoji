// Einfügeindex in einer Liste: Zahl der Nachbar-Mittelpunkte oberhalb des Mittelpunkts der gezogenen Box;
// wechselt erst `deadZone` Pixel hinter der Nachbar-Mitte (Plan §5.6).

export function insertionIndex(cy: number, midYs: readonly number[], current: number, deadZone: number): number {
  'worklet';
  let candidate = 0;
  for (let i = 0; i < midYs.length; i++) if (midYs[i] < cy) candidate++;
  if (current < 0 || current > midYs.length || candidate === current) return candidate;
  const boundary = candidate > current ? midYs[candidate - 1] : midYs[candidate];
  if (Math.abs(cy - boundary) < deadZone) return current;
  return candidate;
}
