import { VideoItem } from '../services/videoService';

const decode = (text: string) => text
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

const titles = new Map<string, string>();

/** The whole title for a card, only without pictures and doubled signs. The card cuts it with "..." where the place ends. */
export const cardTitle = (video: VideoItem): string => {
  let title = titles.get(video.title);
  if (title === undefined) {
    const plain = decode(video.title).normalize('NFKC').replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, ' ');
    title = plain.replace(/\s*\|[|\s]*/g, ' | ').replace(/\s+/g, ' ').replace(/^[\s|]+|[\s|]+$/g, '') || video.title;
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
