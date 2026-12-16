// The window of a change to a routine (r13-w3, W3 requirement 4; W-E6): the one question with its two or three ways as a radio
// group in the shared question (ConfirmDialog with choice rows, U-E9) – „Ab hier“ chosen, Esc and „Abbrechen“ cancel, the arrow
// keys move the choice, „Übernehmen“ runs it. In the middle of the window (a change has no single button that asked: a field, a
// switch, a key). At the app's root beside the other item questions (ItemDialogsHost).

import { useRecurrenceAsk } from '@/ui/state/recurrenceAsk';
// registers the question for the kind of a week item (the store's key K and menus hand it over)
import '@/ui/state/recurrenceCommands';
import { ConfirmDialog } from '@/ui/common/ConfirmDialog';

/** Web marks of the window (tests count it: `data-recurrenceask`). */
const WEB_DATA = { recurrenceask: '1' };

export function RecurrenceAskHost() {
  const request = useRecurrenceAsk((s) => s.request);
  const seq = useRecurrenceAsk((s) => s.seq);
  const close = () => useRecurrenceAsk.getState().close();
  return (
    <ConfirmDialog
      // a new question mounts afresh (its own initial choice)
      key={seq}
      open={!!request}
      title={request?.title ?? ''}
      text={request?.text ?? ''}
      confirmLabel={request?.confirmLabel ?? "Übernehmen"}
      confirmTone={request?.confirmTone ?? "accent"}
      anchor={request?.anchor ? { button: request.anchor } : undefined}
      keyConfirms={!!request?.keyConfirms}
      choices={request?.choices}
      initialChoice={request?.initial}
      returnTo={request?.returnTo ?? null}
      webData={request?.webData ?? WEB_DATA}
      onCancel={() => {
        const cancel = request?.onCancel;
        close();
        cancel?.();
      }}
      onConfirm={(choice) => {
        const run = request?.run;
        close();
        if (run && (choice === 'only' || choice === 'fromHere' || choice === 'whole')) run(choice);
      }}
    />
  );
}
