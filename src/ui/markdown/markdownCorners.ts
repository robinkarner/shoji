// Corners of what stands in a text (r14-fm1; DURCHSICHT §3 Widerspruch 6 and §4.8): quote, table, code block and image 6, inline
// code 3, the fallback reader's task box 4, the picture of a missing image 8. The text stands on pinboard cards too, so these
// never follow the app's surfaces or controls (RADIUS) – the editor lot draws them anew.
// Sammelrunde 1.1-M (R14-FM1-B5): a file of their own, so MarkdownReader and markdownLook both read them without importing each
// other (before, MarkdownReader read them from markdownLook, which imports MarkdownReader – a circle).

export const TEXT_BLOCK_RADIUS = 6;
export const TEXT_CODE_RADIUS = 3;
export const TEXT_TASK_BOX_RADIUS = 4;
export const TEXT_MISSING_IMAGE_RADIUS = 8;
