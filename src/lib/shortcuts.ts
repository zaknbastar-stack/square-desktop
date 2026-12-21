export interface ShortcutInfo {
  keys: string[];
  action: string;
  group: string;
}

export const SHORTCUTS: ShortcutInfo[] = [
  { keys: ['Space'], action: 'Play or pause the current track', group: 'Playback' },
  { keys: ['Shift', '→'], action: 'Next track', group: 'Playback' },
  { keys: ['Shift', '←'], action: 'Previous track (or restart after 3 seconds)', group: 'Playback' },
  { keys: ['→'], action: 'Seek forward 5 seconds', group: 'Playback' },
  { keys: ['←'], action: 'Seek back 5 seconds', group: 'Playback' },
  { keys: ['M'], action: 'Mute or unmute', group: 'Playback' },
  { keys: ['S'], action: 'Turn shuffle on or off', group: 'Playback' },
  { keys: ['R'], action: 'Cycle repeat: off, all, one', group: 'Playback' },
  { keys: ['L'], action: 'Show or hide the lyrics panel', group: 'Lyrics and navigation' },
  { keys: ['F'], action: 'Open or close full-screen lyrics', group: 'Lyrics and navigation' },
  { keys: ['/'], action: 'Go to Search and focus the search field', group: 'Lyrics and navigation' },
  { keys: ['Ctrl', 'K'], action: 'Go to Search from anywhere', group: 'Lyrics and navigation' },
  { keys: ['Ctrl', ','], action: 'Open Settings', group: 'Lyrics and navigation' },
  { keys: ['?'], action: 'Show this keyboard shortcut list', group: 'Lyrics and navigation' },
  { keys: ['Esc'], action: 'Close a dialog, menu, full-screen lyrics or the Now Playing screen', group: 'Lyrics and navigation' },
  { keys: ['Now Playing'], action: 'Open the expanded player from the mini-player artwork or the expand button', group: 'Playback' },
  { keys: ['Media keys'], action: 'Play/Pause, Next, Previous and Stop on the keyboard', group: 'System' },
];
