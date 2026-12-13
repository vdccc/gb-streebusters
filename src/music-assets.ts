import type { MusicTracks } from './opus-music';

// Vite expands these at build time. Keep even very short clips as real,
// fingerprinted assets instead of embedding audio in the JavaScript.
const files = import.meta.glob<string>(['/music/calm_*.opus', '/music/game_*.opus'], {
  eager: true,
  import: 'default',
  query: '?url&no-inline',
});

const ordered = Object.keys(files).sort();
export const packagedMusic: MusicTracks = {
  calm: ordered.filter((path) => path.startsWith('/music/calm_')).map((path) => files[path]),
  game: ordered.filter((path) => path.startsWith('/music/game_')).map((path) => files[path]),
};
