import { VideoItem } from '../services/videoService';

// Every Home video is for class 12 of Bihar Board, so these words say nothing new
const NOISE: RegExp[] = [
  /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu,
  /[#@][\p{L}\p{M}\w]+/gu,
  /\bbihar\s*board\b/gi,
  /\bclass\s*[-:]?\s*12\s*(th)?\b/gi,
  /\b12\s*th(\s*class)?\b/gi,
  /\bby\s+(\w+\s+)?(sir|ma'?am|disha)\b.*$/gi,
  /\b(vvi|ncert|english medium|disha (online|science) classes)\b/gi,
  /\b20[23]\d\b/g,
  /\(\s*\)/g
];
// Kept in "Organic Chemistry", "Math Ka Aspataal" and "Physics v/s Chemistry"
const SUBJECT_WORDS = /(?<!\b(?:organic|inorganic|physical|vs?|v\/s|in)\s)\b(physics|chemistry|biology|bio|maths?|hindi|english)\b(?!\s+(ka|ke|ki|vs?|v\/s)\b)/gi;
// A part made only of these does not name the topic
const GENERAL_WORDS = /\b(chapter|lecture|class|objectives?|subjectives?|questions?|answers?|important|most|all|full|complete|revision|one|shot|mini|test|exam|bank|solutions?|and|of|the|in|for|part|day|basic|short|long|special|series)\b|[\d\W_]+/gi;

const tidy = (text: string) => text.replace(/\s+/g, ' ').replace(/^[\s\-–:,.&]+|[\s\-–:,&]+$/g, '').trim();
const EXAM_WORDS = /परीक्षा|तैयारी/g;
const hasTopic = (text: string) => /[\u0900-\u097F]{3}/.test(text.replace(EXAM_WORDS, '')) || text.replace(GENERAL_WORDS, '').length >= 4;

const shorten = (title: string): string => {
  const parts = title.split(/\|+/).map(part => tidy(NOISE.reduce((text, noise) => text.replace(noise, ' '), part)));
  const short = parts.map(part => tidy(part.replace(SUBJECT_WORDS, ' ')));
  const best = short.find(hasTopic) || parts.find(part => part.length >= 6) || title.trim();
  return best.charAt(0).toUpperCase() + best.slice(1);
};

const decode = (text: string) => text
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

const titles = new Map<string, string>();

/** The topic from a long YouTube title: "Solutions One Shot || Class 12 Chemistry..." gives "Solutions One Shot". */
export const lessonTitle = (video: VideoItem): string => {
  let title = titles.get(video.title);
  if (title === undefined) {
    title = shorten(decode(video.title));
    titles.set(video.title, title);
  }
  return title;
};

/** 817100 gives "817K views", never with a decimal point. */
export const formatViews = (views?: number): string => {
  if (views === undefined || views === null) return '';
  if (views >= 1000000) return `${Math.floor(views / 1000000)}M views`;
  if (views >= 1000) return `${Math.floor(views / 1000)}K views`;
  return `${views} views`;
};

/** "Today", "3 day ago", "3 mon ago" or "3 year ago". */
export const videoAge = (publishedAt?: string): string => {
  const days = Math.floor((Date.now() - new Date(publishedAt || '').getTime()) / 86400000);
  if (Number.isNaN(days)) return '';
  if (days < 1) return 'Today';
  if (days < 30) return `${days} day ago`;
  if (days < 365) return `${Math.floor(days / 30)} mon ago`;
  return `${Math.floor(days / 365)} year ago`;
};

export const subjectName = (subject = '') => subject.charAt(0).toUpperCase() + subject.slice(1);
