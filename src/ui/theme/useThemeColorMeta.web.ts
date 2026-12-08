// Web: theme-color und Seitenhintergrund folgen dem aktiven Theme (Plan §7.5), damit PWA-Rahmen und Overscroll passen.
import { useEffect } from 'react';

export function useThemeColorMeta(bg: string, name: 'deep' | 'lite'): void {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const metas = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
    metas.forEach((m) => {
      m.setAttribute('content', bg);
      m.removeAttribute('media');
    });
    if (metas.length === 0) {
      const m = document.createElement('meta');
      m.name = 'theme-color';
      m.content = bg;
      document.head.appendChild(m);
    }
    document.documentElement.style.colorScheme = name === 'deep' ? 'dark' : 'light';
    document.body.style.backgroundColor = bg;
  }, [bg, name]);
}
