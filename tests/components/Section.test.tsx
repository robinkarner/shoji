// Section (Plan §6.5/§7.1): Eyebrow-Titel, Bauteil rechts in der Titelzeile, Inhalt darunter; Hairline oben außer beim ersten Abschnitt.

import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { Section } from '@/ui/common/Section';

import { makeTheme } from './helpers';

const theme = makeTheme('deep');

describe('Section', () => {
  it('zeigt den Titel als Eyebrow, das Bauteil rechts und den Inhalt', async () => {
    await render(
      <Section theme={theme} title="Zeit" trailing={<Text>Leeren</Text>}>
        <Text>Di 14:00–15:30</Text>
      </Section>,
    );
    expect(screen.getByText('ZEIT')).toBeOnTheScreen();
    expect(screen.getByText('Leeren')).toBeOnTheScreen();
    expect(screen.getByText('Di 14:00–15:30')).toBeOnTheScreen();
  });

  it('Hairline oben in der Rahmenfarbe, beim ersten Abschnitt transparent', async () => {
    await render(
      <Section theme={theme} title="Notiz">
        <Text>Inhalt</Text>
      </Section>,
    );
    expect(screen.root).toHaveStyle({ borderTopWidth: 1, borderTopColor: theme.c.border });
    await screen.rerender(
      <Section theme={theme} title="Notiz" first>
        <Text>Inhalt</Text>
      </Section>,
    );
    expect(screen.root).toHaveStyle({ borderTopColor: 'transparent' });
  });
});
