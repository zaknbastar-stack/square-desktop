import { convertFileSrc } from '@tauri-apps/api/core';

export function artworkSrc(item: {
  artworkPath?: string | null;
  artworkUrl?: string | null;
} | null | undefined): string | null {
  if (!item) return null;
  if (item.artworkPath) {
    try {
      return convertFileSrc(item.artworkPath);
    } catch {
      // Not running inside Tauri (for example a unit test): fall through.
    }
  }
  return item.artworkUrl || null;
}
