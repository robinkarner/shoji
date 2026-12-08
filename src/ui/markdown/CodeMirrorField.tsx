// Native stub of the styled web field (r13-u14; web: CodeMirrorField.web.tsx). Natively the styled field is the multi-line
// TextInput with styled Text pieces (StyledMarkdownText.tsx in MarkdownField) – this component is never rendered there.

import { forwardRef } from 'react';

import type { CodeMirrorFieldHandle, CodeMirrorFieldProps } from './codeMirrorFieldTypes';

export type { CodeMirrorFieldHandle, CodeMirrorFieldProps } from './codeMirrorFieldTypes';

export const CodeMirrorField = forwardRef<CodeMirrorFieldHandle, CodeMirrorFieldProps>(function CodeMirrorField() {
  return null;
});
