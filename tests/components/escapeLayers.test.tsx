// Esc-Ebenen der Einstellungen (Entscheidung D18): die zuletzt geöffnete Ebene schließt zuerst; ohne offene Ebene meldet
// closeTopEscapeLayer false (dann geht der Bildschirm zurück).

import { describe, expect, it, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { Text } from 'react-native';

import { closeTopEscapeLayer, escapeLayerCount, pushEscapeLayer, useEscapeLayer } from '@/ui/settings/escapeLayers';

function Layer({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEscapeLayer(open, onClose);
  return <Text>Ebene</Text>;
}

describe('escapeLayers', () => {
  it('oberste zuerst, Abmelden außer der Reihe, leer → false', () => {
    const calls: string[] = [];
    const offA = pushEscapeLayer(() => calls.push('a'));
    const offB = pushEscapeLayer(() => calls.push('b'));
    expect(escapeLayerCount()).toBe(2);
    expect(closeTopEscapeLayer()).toBe(true);
    expect(calls).toEqual(['b']);
    offA(); // A meldet sich ab, obwohl B noch oben liegt
    expect(closeTopEscapeLayer()).toBe(true);
    expect(calls).toEqual(['b', 'b']);
    offB();
    offB(); // doppelt abmelden schadet nicht
    expect(escapeLayerCount()).toBe(0);
    expect(closeTopEscapeLayer()).toBe(false);
  });

  it('useEscapeLayer meldet nur offene Ebenen an und ruft das jeweils aktuelle close', async () => {
    const first = jest.fn();
    const second = jest.fn();
    const view = await render(<Layer open={false} onClose={first} />);
    expect(escapeLayerCount()).toBe(0);
    await view.rerender(<Layer open onClose={first} />);
    expect(escapeLayerCount()).toBe(1);
    await view.rerender(<Layer open onClose={second} />);
    expect(escapeLayerCount()).toBe(1);
    closeTopEscapeLayer();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    await view.rerender(<Layer open={false} onClose={second} />);
    expect(escapeLayerCount()).toBe(0);
    await view.unmount();
  });
});
