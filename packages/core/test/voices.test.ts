import { describe, expect, it } from 'vitest';
import { pickVoice, type Arrangement } from '../src';
import { tiny } from './helpers';

const song = (...voices: [string, 'trombone' | 'trompete'][]): Arrangement => ({ ...tiny(), voices: voices.map(([name, instrument], i) => ({ id: `v${i}`, name, instrument, notes: [] })) });

describe('voz pelo nome (repertório)', () => {
  it('mesmo nome primeiro', () => {
    expect(pickVoice(song(['Trompete', 'trompete'], ['Trombone 2', 'trombone']), 'Trombone 2')?.name).toBe('Trombone 2');
  });
  it('Trombone 2 numa música com um trombone só usa esse trombone (nunca o trompete)', () => {
    expect(pickVoice(song(['Trompete', 'trompete'], ['Trombone', 'trombone']), 'Trombone 2')?.name).toBe('Trombone');
  });
  it('prefere o mesmo número quando há vários', () => {
    expect(pickVoice(song(['Trombone 1', 'trombone'], ['Trombone 2', 'trombone']), 'Trombone II 2')?.name).toBe('Trombone 2');
  });
  it('sem o instrumento, não inventa', () => {
    expect(pickVoice(song(['Trompete', 'trompete']), 'Trombone')).toBeUndefined();
  });
});
