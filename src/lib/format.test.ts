import { describe, expect, it } from 'vitest';
import {
  baseName,
  clamp,
  errorMessage,
  formatCount,
  formatTime,
  formatTimestamp,
  originLabel,
  parseTimestamp,
  providerLabel,
} from './format';

describe('formatTime', () => {
  it('formats minutes and seconds', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(65_000)).toBe('1:05');
    expect(formatTime(3_599_000)).toBe('59:59');
  });

  it('formats hours', () => {
    expect(formatTime(3_661_000)).toBe('1:01:01');
  });

  it('handles invalid values', () => {
    expect(formatTime(null)).toBe('0:00');
    expect(formatTime(undefined)).toBe('0:00');
    expect(formatTime(-500)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
  });
});

describe('timestamp formatting and parsing', () => {
  it('formats milliseconds as mm:ss.xx', () => {
    expect(formatTimestamp(0)).toBe('00:00.00');
    expect(formatTimestamp(61_234)).toBe('01:01.23');
    expect(formatTimestamp(600_000)).toBe('10:00.00');
  });

  it('round-trips values with centisecond precision', () => {
    for (const value of [0, 12_340, 59_990, 600_000, 3_723_400]) {
      expect(parseTimestamp(formatTimestamp(value))).toBe(value);
    }
  });

  it('parses common timestamp forms', () => {
    expect(parseTimestamp('1:02.5')).toBe(62_500);
    expect(parseTimestamp('01:02.50')).toBe(62_500);
    expect(parseTimestamp('00:05,50')).toBe(5_500);
    expect(parseTimestamp('1:02:03.4')).toBe(3_723_400);
    expect(parseTimestamp('  0:10  ')).toBe(10_000);
  });

  it('rejects invalid input', () => {
    expect(parseTimestamp('')).toBeNull();
    expect(parseTimestamp('abc')).toBeNull();
    expect(parseTimestamp('42')).toBeNull();
    expect(parseTimestamp('1:2:3:4')).toBeNull();
    expect(parseTimestamp('1::02')).toBeNull();
    expect(parseTimestamp('-1:02')).toBeNull();
  });
});

describe('small helpers', () => {
  it('clamps values', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-2, 0, 10)).toBe(0);
    expect(clamp(20, 0, 10)).toBe(10);
  });

  it('extracts base names from Windows and POSIX paths', () => {
    expect(baseName('C:\\Music\\Album\\01 Song.flac')).toBe('01 Song.flac');
    expect(baseName('/home/me/music/track.mp3')).toBe('track.mp3');
    expect(baseName('plain.mp3')).toBe('plain.mp3');
  });

  it('labels providers and origins', () => {
    expect(providerLabel('local')).toBe('Local');
    expect(providerLabel('spotify')).toBe('Spotify');
    expect(providerLabel('youtube')).toBe('YouTube Music');
    expect(originLabel('provider')).toBe('Online provider');
    expect(originLabel('edited')).toBe('Edited by you');
    expect(originLabel('local')).toBe('Local .lrc file');
    expect(originLabel('embedded')).toBe('Embedded tag');
  });

  it('formats counts', () => {
    expect(formatCount(999)).toBe('999');
    expect(formatCount(1_500)).toBe('1.5K');
    expect(formatCount(2_000_000)).toBe('2M');
    expect(formatCount(Number.NaN)).toBe('0');
  });

  it('extracts messages from errors', () => {
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage({ message: 'object' })).toBe('object');
    expect(errorMessage(null)).toBe('Something went wrong.');
  });
});
