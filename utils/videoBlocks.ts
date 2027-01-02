import type { VideoItem } from '../services/videoService';

// The cards of Home in turn. The videos stay in their order, from top to bottom.
export type Look = 'big' | 'list' | 'rail';
const LOOKS: Look[] = ['list', 'big', 'rail', 'big'];
const BIG_RUNS = [2, 1]; // so many big videos below each other, in turn
const LIST_SIZE = 3;
const RAIL_SIZE = 8;

export const toBlocks = (videos: VideoItem[]) => {
  const blocks: { look: Look; videos: VideoItem[] }[] = [];
  for (let at = 0; at < videos.length;) {
    const look = LOOKS[blocks.length % LOOKS.length];
    const size = look === 'list' ? LIST_SIZE : look === 'rail' ? RAIL_SIZE : BIG_RUNS[((blocks.length - 1) / 2) % BIG_RUNS.length];
    const part = videos.slice(at, at + size);
    blocks.push({ look, videos: part });
    at += part.length;
  }
  return blocks;
};
