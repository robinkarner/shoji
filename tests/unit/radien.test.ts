// Watch over the corners (r14-fm1; form language B „Maßvoll“, N309;
// .werkstatt/varianten-formsprache/DURCHSICHT.md §6 and §7 1):
// - RADIUS has the roles and the numbers of form language B (card 8, block 6, slot 12, surface 6, control 4, part 2, fab 8);
// - CARD_CORNER (the pinboard's hit areas, src/core/canvas/cardTap.ts) is RADIUS.card – before, a comment claimed
//   canvasGripPills.test checked it, but that test only compared it with its own 8;
// - `card`, `block`, `slot` only in the files of the elements and their places (DURCHSICHT §4.6, recounted in r14-fm1): whoever
//   changes them changes the cards;
// - no loose number at a corner (borderRadius and its corners, CSS border-radius, SVG rx) but 0, 999, a circle (half of the
//   width and height on the same line) and the short list below, each with its reason – since r14-fm2 over all of src/ui,
//   src/app and src/dev (FM1 had only the files of its package);
// - r14-fm2 (ME12): the old names `chip`, `panel`, `barWell`, `barFace` are gone, nowhere in src.
// The tokens are read as text: tokens.ts imports react-native.

/// <reference types="node" />

import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { CARD_CORNER } from '../../src/core/canvas/cardTap';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');
/** Source without comments (a comment may name an old number or a token). */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

function radius(): Record<string, number> {
  const block = read('ui/theme/tokens.ts').match(/export const RADIUS = \{([\s\S]*?)\} as const/);
  if (!block) throw new Error('RADIUS not found in tokens.ts');
  return Object.fromEntries([...code(block[1]).matchAll(/\b(\w+):\s*([\d.]+)/g)].map((m) => [m[1], Number(m[2])]));
}

/**
 * The files of the elements and their places (DURCHSICHT §4.6; new since ed4c5746: Card, CardChoiceEdge, MobileCard, PhotosPage;
 * r14-tp3: the day plan's card – its focus face follows the card's corner – and its timeline's capsules, the calendar's blocks).
 */
const ELEMENT_FILES = [
  'ui/app/DayPlanPage.tsx',
  'ui/app/PhotosPage.tsx',
  'ui/board/Card.tsx',
  'ui/board/CardChoiceEdge.tsx',
  'ui/board/CardView.tsx',
  'ui/board/WeekRow.tsx',
  'ui/calendar/CreateSpotPreview.tsx',
  'ui/calendar/DayColumn.tsx',
  'ui/calendar/DropMarks.tsx',
  'ui/calendar/TrayChip.tsx',
  'ui/canvas/CanvasCardControls.tsx',
  'ui/canvas/CanvasCardFace.tsx',
  'ui/canvas/CanvasCardView.tsx',
  'ui/canvas/CanvasEdgeTools.tsx',
  'ui/canvas/CanvasImagePlaceholders.web.tsx',
  'ui/canvas/CanvasList.tsx',
  'ui/canvas/CanvasSurface.tsx',
  'ui/common/LabelSamples.tsx',
  'ui/dayplan/DayCard.tsx',
  'ui/dayplan/DayTimeline.tsx',
  'ui/drag/DragLayer.tsx',
  'ui/library/DocChipDragLayer.tsx',
  'ui/mobile/MobileCard.tsx',
  'ui/mobile/MobilePage.tsx',
];
/** r14-gl3 (G-E17): the files of the view choice's two roles `view` and `viewFace`. */
const VIEW_FILES = ['ui/app/ViewTabs.tsx', 'ui/app/Topbar.tsx'];
function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

/** Every source file of the app below src, as a path relative to src with forward slashes. */
const SOURCES = walk(SRC)
  .filter((p) => ['.ts', '.tsx'].includes(extname(p)))
  .map((p) => relative(SRC, p).split(sep).join('/'));

/** r14-fm2: the watch over all of src/ui, src/app and src/dev (the files of r14-fm1 below are a part of it). */
const SCOPE = SOURCES.filter((rel) => /^(ui|app|dev)\//.test(rel) && rel !== 'ui/theme/tokens.ts');

/** The files of r14-fm1 (kept: the list shows where the first count stood; all of them lie in SCOPE). */
const SCOPE_FM1 = [
  'app/+not-found.tsx',
  'app/settings.tsx',
  'app/sync.tsx',
  'dev/PerfHud.tsx',
  'ui/app/DayPlanPage.tsx',
  'ui/app/ErrorPage.tsx',
  'ui/app/MoveSheet.tsx',
  'ui/app/PhotosPage.tsx',
  'ui/app/PlaceholderPage.tsx',
  'ui/app/ShortcutsDialog.tsx',
  'ui/app/StoreBoot.tsx',
  'ui/app/Topbar.tsx',
  'ui/app/VersionFooter.tsx',
  'ui/app/ViewMenu.tsx',
  'ui/app/menuParts.tsx',
  'ui/board/ColumnColorPalette.tsx',
  'ui/board/ColumnHeader.tsx',
  'ui/board/ColumnRemoveDialog.tsx',
  'ui/board/CurrentWeekButton.tsx',
  'ui/board/HeadSlotsRow.tsx',
  'ui/board/SelectionBar.tsx',
  'ui/board/WeekRow.tsx',
  'ui/calendar/CalendarNav.tsx',
  'ui/calendar/CalendarTitle.tsx',
  'ui/calendar/CreateSpotPreview.tsx',
  'ui/calendar/DayColumn.tsx',
  'ui/calendar/DetailCard.tsx',
  'ui/calendar/DropMarks.tsx',
  'ui/calendar/RangeAxis.tsx',
  'ui/calendar/RangePopover.tsx',
  'ui/calendar/TodayMark.tsx',
  'ui/calendar/TrayChip.tsx',
  'ui/calendar/TrayColumnGroup.tsx',
  'ui/calendar/TrayFilter.tsx',
  'ui/calendar/TrayToggle.tsx',
  'ui/calendar/TrayWeekMenu.tsx',
  'ui/canvas/CanvasCardControls.tsx',
  'ui/canvas/CanvasCardFace.tsx',
  'ui/canvas/CanvasEdgeChoice.tsx',
  'ui/canvas/CanvasEdgeTools.tsx',
  'ui/canvas/CanvasImagePlaceholders.web.tsx',
  'ui/canvas/CanvasSurface.tsx',
  'ui/canvas/CanvasTabActions.tsx',
  'ui/canvas/CanvasToolbar.tsx',
  'ui/canvas/CanvasTransferSheet.tsx',
  'ui/canvas/ImageDetails.tsx',
  'ui/common/CategoryChoice.tsx',
  'ui/common/Checkbox.tsx',
  'ui/common/Chip.tsx',
  'ui/common/ChipField.tsx',
  'ui/common/ConfirmDialog.tsx',
  'ui/common/ContextMenu.tsx',
  'ui/common/CreateFab.tsx',
  'ui/common/DateButton.tsx',
  'ui/common/DatePicker.tsx',
  'ui/common/DatePickerLayer.tsx',
  'ui/common/Field.tsx',
  'ui/common/IconButton.tsx',
  'ui/common/KindLoop.tsx',
  'ui/common/LabelEditor.tsx',
  'ui/common/LabelSamples.tsx',
  'ui/common/NewSheet.tsx',
  'ui/common/PartWindowFrame.tsx',
  'ui/common/PrioritySuggestion.tsx',
  'ui/common/ShadeField.tsx',
  'ui/common/ShadeSlider.tsx',
  'ui/common/SlotEditor.tsx',
  'ui/common/ToastCard.tsx',
  'ui/common/ToolButton.tsx',
  'ui/common/UpgradeBackupFailed.tsx',
  'ui/drag/DragLayer.tsx',
  'ui/inspector/ActionChips.tsx',
  'ui/inspector/ColumnManager.tsx',
  'ui/inspector/DocumentChips.tsx',
  'ui/inspector/Inspector.tsx',
  'ui/inspector/InspectorOverlay.tsx',
  'ui/inspector/RoutineHistory.tsx',
  'ui/inspector/TimeRangeEditor.tsx',
  'ui/inspector/TitleField.tsx',
  'ui/library/DocChipDragLayer.tsx',
  'ui/library/DocumentPane.tsx',
  'ui/library/DocumentPicker.tsx',
  'ui/library/ItemPicker.tsx',
  'ui/library/LibraryRow.tsx',
  'ui/library/LibrarySearch.tsx',
  'ui/markdown/CodeMirrorField.web.tsx',
  'ui/markdown/DocumentEditor.tsx',
  'ui/markdown/MarkdownField.tsx',
  'ui/markdown/MarkdownReader.tsx',
  'ui/markdown/markdownLook.ts',
  'ui/markdown/useAssetMarkdown.ts',
  'ui/mobile/DeleteBar.tsx',
  'ui/mobile/MobilePage.tsx',
  'ui/mobile/WeekTitleButton.tsx',
  'ui/settings/BackupRows.tsx',
  'ui/settings/DataPackageRows.tsx',
  'ui/settings/OAuthReturn.tsx',
  'ui/settings/SyncBlocks.tsx',
  'ui/settings/SyncPage.tsx',
  'ui/settings/SyncProviders.tsx',
];

/**
 * Loose numbers that stay, each with its reason (DURCHSICHT §4.6 to §4.8 and §5): file, the style's key (or a piece of the line),
 * the number.
 */
const ALLOW: readonly { file: string; near: string; value: number; why: string }[] = [
  { file: 'ui/common/KindLoop.tsx', near: 'card:', value: 4, why: 'the small card in the scene: a card at half size (§4.6)' },
  { file: 'ui/common/KindLoop.tsx', near: 'line:', value: 1.5, why: 'a stroke with round ends (§4.7)' },
  { file: 'ui/app/PhotosPage.tsx', near: 'tile:', value: 4, why: 'a photo in the sketch of the placeholder page: a drawing, like the brand mark (§4.5)' },
  { file: 'ui/calendar/RangeAxis.tsx', near: 'edgeMark', value: 1.5, why: 'the grip at the edge, a pill (§4.7)' },
  { file: 'ui/calendar/DayColumn.tsx', near: 'handleBar', value: 2, why: 'the grip on the block, a pill (§4.7)' },
  { file: 'ui/canvas/CanvasEdgeChoice.tsx', near: 'dotsDisc', value: 999, why: 'circle' },
  { file: 'ui/inspector/RoutineHistory.tsx', near: 'borderRadius: 1,', value: 1, why: 'a stroke in the history (§4.7)' },
  { file: 'ui/inspector/RoutineHistory.tsx', near: 'borderRadius: 1.5', value: 1.5, why: 'a sign of the history (§4.7)' },
  { file: 'ui/library/DocumentPicker.tsx', near: 'box:', value: 4, why: 'a check box, it stays (§4.7)' },
  { file: 'ui/library/ItemPicker.tsx', near: 'box:', value: 4, why: 'a check box, it stays (§4.7)' },
  { file: 'ui/library/LibraryRow.tsx', near: 'textDecorationLine', value: 2, why: 'the marked search hit in the text (§4.8)' },
  { file: 'ui/common/DatePicker.tsx', near: 'mark:', value: 2, why: 'the dot under a day, a circle (§4.7)' },
  { file: 'ui/common/Chip.tsx', near: 'dot:', value: 3, why: 'the menu dot of a chip, a circle (§4.7)' },
  { file: 'ui/common/Chip.tsx', near: 'badge:', value: 9, why: 'the number pill, 18 high (§4.7)' },
  { file: 'ui/calendar/TrayFilter.tsx', near: 'dot:', value: 4, why: 'the dot in the menu, a circle (§4.7)' },
  { file: 'ui/calendar/TodayMark.tsx', near: 'dayCircle', value: 14, why: "today's disc, a circle (§4.7)" },
  { file: 'ui/canvas/CanvasSurface.tsx', near: 'border-radius: 7px', value: 7, why: 'the connection point on hover, a circle of 14 (§4.7)' },
  { file: 'ui/canvas/CanvasSurface.tsx', near: 'borderRadius: 0', value: 0, why: 'straight' },
  // r14-fm2: found when the watch went over all of src/ui and src/app
  { file: 'ui/markdown/PreviewRows.tsx', near: 'box:', value: 3, why: "a check box in a note's preview: content of the text, it stays (§4.8; PreviewRows.test unchanged)" },
  { file: 'ui/mobile/WeekEdge.tsx', near: 'stroke:', value: 1, why: 'a stroke in the week strip, round ends (§4.7)' },
];

const ROUND = new Set([0, 999]);
const LITERAL = /(?:border(?:Top|Bottom)?(?:Left|Right)?Radius|border-radius|\brx)\s*[:=]\s*\{?\s*["'`]?(-?\d+(?:\.\d+)?)(?:px)?\b/g;

/** A circle: the number is half of the width and the height named on the same line. */
function isCircle(line: string, value: number): boolean {
  const w = line.match(/\bwidth:\s*(\d+(?:\.\d+)?)/);
  const h = line.match(/\bheight:\s*(\d+(?:\.\d+)?)/);
  return !!w && !!h && Number(w[1]) === Number(h[1]) && Number(w[1]) === 2 * value;
}

describe('corners (r14-fm1, form language B, N309)', () => {
  it('RADIUS has the roles and numbers of form language B', () => {
    const r = radius();
    expect({ card: r.card, block: r.block, slot: r.slot, surface: r.surface, control: r.control, part: r.part, fab: r.fab }).toEqual({ card: 8, block: 6, slot: 12, surface: 6, control: 4, part: 2, fab: 8 });
  });

  // r14-gl3 (G-E17, N377): the view choice's own two roles – the hollow 8, a tab with its faces, the phone's switcher and the
  // topbar's buttons right 6; every other switch stays control 4 with part 2
  it('the view choice has its own corners: view 8, viewFace 6', () => {
    const r = radius();
    expect({ view: r.view, viewFace: r.viewFace }).toEqual({ view: 8, viewFace: 6 });
  });

  it('view and viewFace only in ViewTabs.tsx and Topbar.tsx; ViewTabs.tsx takes no other role (never card)', () => {
    const found: string[] = [];
    for (const rel of SOURCES) {
      if (rel === 'ui/theme/tokens.ts' || VIEW_FILES.includes(rel)) continue;
      const hits = code(read(rel)).match(/RADIUS\.(view|viewFace)\b/g);
      if (hits) found.push(`${rel}: ${hits.join(', ')}`);
    }
    expect(found).toEqual([]);
    const tabs = code(read('ui/app/ViewTabs.tsx')).match(/RADIUS\.\w+/g) ?? [];
    expect([...new Set(tabs)].sort()).toEqual(['RADIUS.view', 'RADIUS.viewFace']);
    const bar = code(read('ui/app/Topbar.tsx')).match(/RADIUS\.\w+/g) ?? [];
    expect([...new Set(bar)]).toEqual(['RADIUS.viewFace']);
  });

  it("CARD_CORNER (the pinboard's hit areas) is RADIUS.card", () => {
    expect(CARD_CORNER).toBe(radius().card);
  });

  it('card, block and slot only in the files of the elements and their places', () => {
    const found: string[] = [];
    for (const rel of SOURCES) {
      if (rel === 'ui/theme/tokens.ts' || ELEMENT_FILES.includes(rel)) continue;
      const hits = code(read(rel)).match(/RADIUS\.(card|block|slot)\b/g);
      if (hits) found.push(`${rel}: ${hits.join(', ')}`);
    }
    expect(found).toEqual([]);
  });

  it('the old names chip, panel, barWell and barFace are gone (r14-fm2)', () => {
    expect(Object.keys(radius()).sort()).toEqual(['block', 'card', 'control', 'fab', 'part', 'slot', 'surface', 'view', 'viewFace']);
    const found = SOURCES.filter((rel) => /RADIUS\.(chip|panel|barWell|barFace)\b/.test(code(read(rel))));
    expect(found).toEqual([]);
  });

  it('the watch covers all of src/ui, src/app and src/dev, the files of r14-fm1 among them', () => {
    expect(SCOPE.length).toBeGreaterThan(SCOPE_FM1.length);
    expect(SCOPE_FM1.filter((rel) => !SCOPE.includes(rel))).toEqual([]);
  });

  it('no loose number at a corner in src/ui, src/app and src/dev but the list', () => {
    const found: string[] = [];
    for (const rel of SCOPE) {
      const lines = code(read(rel)).split(/\r?\n/);
      for (const line of lines) {
        for (const m of line.matchAll(LITERAL)) {
          const value = Number(m[1]);
          if (ROUND.has(value) || isCircle(line, value)) continue;
          if (ALLOW.some((a) => a.file === rel && a.value === value && line.includes(a.near))) continue;
          found.push(`${rel}: ${line.trim().slice(0, 120)}`);
        }
      }
    }
    expect(found).toEqual([]);
  });

  it('every entry of the list is still used (no stale reason)', () => {
    const stale = ALLOW.filter((a) => !code(read(a.file)).split(/\r?\n/).some((line) => line.includes(a.near) && [...line.matchAll(LITERAL)].some((m) => Number(m[1]) === a.value)));
    expect(stale.map((a) => `${a.file} ${a.near}`)).toEqual([]);
  });
});
