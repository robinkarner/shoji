// R14-GL6-B10 (Sammelrunde r14-gl5): the native writing camera gives the floating toolbar its room above a card written in on
// Android (as the web, cameraWithToolbarRoom) – once after the double-tap window and with the keyboard; iOS keeps its toolbar above
// the keyboard and only lifts the card. The toolbar's height comes from its own layout (mocked here).
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { render } from '@testing-library/react-native';
import { Keyboard, Platform } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { toolbarRoom } from '@/core/canvas/cardTap';
import type { Camera } from '@/core/canvas/geometry';
import { useWritingCamera, type WritingCameraOptions } from '@/ui/canvas/useWritingCamera';
import { DOUBLE_TAP_MS } from '@/ui/common/tapSequence';

jest.mock('@/ui/canvas/CanvasWriteToolbar', () => ({ writeToolbarHeight: () => 52 }));

const shared = (value: number) => ({ value }) as unknown as SharedValue<number>;

function Host(props: WritingCameraOptions) {
  useWritingCamera(props);
  return null;
}

function setup(cardTop: number, cardHeight: number) {
  const flyTo = jest.fn<(camera: Camera) => void>();
  const zoom = 2;
  const camY = 100;
  const surface = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => cb(0, 0, 400, 800) };
  const props: WritingCameraOptions = {
    active: true,
    writingId: 'n',
    surfaceRef: { current: surface } as unknown as WritingCameraOptions['surfaceRef'],
    camX: shared(0),
    camY: shared(camY),
    camZ: shared(zoom),
    flying: shared(0),
    busy: () => false,
    flyTo,
    // the card's top at `cardTop` screen px: world y = camY + cardTop / zoom
    cardRect: () => ({ x: 0, y: camY + cardTop / zoom, width: 120, height: cardHeight / zoom }),
  };
  return { flyTo, props };
}

describe('the native writing camera and the floating toolbar (R14-GL6-B10)', () => {
  let keyboard: ((e: { endCoordinates: { screenY: number } }) => void) | undefined;
  beforeEach(() => {
    jest.useFakeTimers();
    keyboard = undefined;
    jest.spyOn(Keyboard, 'addListener').mockImplementation(((_: string, cb: typeof keyboard) => {
      keyboard = cb;
      return { remove: jest.fn() };
    }) as unknown as typeof Keyboard.addListener);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('Android: a high note at the area’s top moves down to the toolbar’s room after the double-tap window', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const { flyTo, props } = setup(10, 900);
    await render(<Host {...props} />);
    expect(flyTo).not.toHaveBeenCalled();
    jest.advanceTimersByTime(DOUBLE_TAP_MS + 40);
    expect(flyTo).toHaveBeenCalledTimes(1);
    const room = toolbarRoom(52);
    expect(flyTo.mock.calls[0][0]).toEqual({ x: 0, y: 100 - (room - 10) / 2, zoom: 2 });
  });

  it('Android: a card with its room already stays; the keyboard lifts a low card above it', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const { flyTo, props } = setup(300, 200);
    await render(<Host {...props} />);
    jest.advanceTimersByTime(DOUBLE_TAP_MS + 40);
    expect(flyTo).not.toHaveBeenCalled();
    keyboard?.({ endCoordinates: { screenY: 440 } });
    expect(flyTo).toHaveBeenCalledTimes(1);
    // the card's bottom (500) 24 above the keyboard's top (440): up by 84 screen px
    expect(flyTo.mock.calls[0][0].y).toBeCloseTo(100 + 84 / 2, 6);
  });

  it('iOS: no room is given (no floating toolbar), only the keyboard lifts the card', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const { flyTo, props } = setup(10, 900);
    await render(<Host {...props} />);
    jest.advanceTimersByTime(DOUBLE_TAP_MS + 40);
    expect(flyTo).not.toHaveBeenCalled();
    // the keyboard at 600: the tall card keeps its top in view – at the line's margin (24), not at the toolbar's room
    keyboard?.({ endCoordinates: { screenY: 600 } });
    expect(flyTo).toHaveBeenCalledTimes(1);
    expect(flyTo.mock.calls[0][0].y).toBeCloseTo(100 - 14 / 2, 6);
  });
});
