// Platform props shared by several components (Aufräumen, Robin N048, CODE-15): one definition instead of a copy per file.

import { type ModalProps, Platform, type TextStyle } from 'react-native';

/** RN's Modal otherwise knows portrait only – on a landscape iPhone, opening a menu or popover turned the app to portrait. */
export const ALL_ORIENTATIONS: ModalProps['supportedOrientations'] = ['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right'];

/**
 * Web: no focus outline on a text field whose own look shows the editing – the column name and the card title look as before
 * (only the cursor shows it), the compartment names show it by their border, the phone's column name by its underline.
 * TitleField keeps its own variant without outlineWidth.
 */
export const NO_OUTLINE = (Platform.OS === 'web' ? { outlineStyle: 'none', outlineWidth: 0 } : {}) as TextStyle;

/**
 * Web mark `data-coleditor`: the element belongs to the column edit mode (panels, their scrims, the „Fächer“ fields), so a
 * click on it does not end the mode (ColumnHeader).
 */
export const EDITOR_MARK = (Platform.OS === 'web' ? { dataSet: { coleditor: '1' } } : {}) as object;

/**
 * r14-bf (P33): the shift key as the shortcut texts write it, one word everywhere (menu hints, the details' actions, tooltips, the
 * shortcuts dialog) – the sign „⇧“ came out tiny in the mono hints.
 */
export const SHIFT_KEY = 'Umschalt';

/** The modifier key as the keyboard shortcut texts write it: ⌘ on a Mac/iPad keyboard, else „Strg“ (menu hints, Tastenkürzel). */
export const MOD_KEY = Platform.OS === 'web' && typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '') ? '⌘' : 'Strg';
