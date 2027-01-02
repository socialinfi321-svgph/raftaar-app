import { VideoItem } from '../services/videoService';

/** &amp; and the like, as letters */
export const decodeHtml = (html?: string): string => {
  if (!html) return '';
  return html
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
};

const decode = (text: string) => text
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');

// ---------- Channel names ----------
// Words for a class, subject, medium or kind of course. They tell the channels of one coaching apart, but are not its name.
const BRANCH_WORDS = /^(hindi|english|urdu|sanskrit|arts?|science|commerce|maths?|mathematics|physics|chemistry|biology|medium|class|std|junior|senior|competitive|foundation|online|official|\d+\s*(st|nd|rd|th)?|\d+\D\d+(th)?)$/i;
const JOINING = /^(&|\+|-|–|and|for|of)$/i;
const channels = new Map<string, string>();

/** The name of the coaching only: "Abc Hindi & English Classes" gives "Abc Classes…". The dots say that there is more. */
export const channelName = (title = ''): string => {
  let name = channels.get(title);
  if (name === undefined) {
    const all = decode(title).normalize('NFKC').replace(/[|()[\]]/g, ' ').trim().split(/\s+/);
    const words = all.join(' ').replace(/\b(bihar\s+board|bseb)\b/gi, ' ').trim().split(/\s+/).filter(Boolean);
    // A name may begin with a subject; "9 Abc" does not
    let kept = words.filter((word, i) => (i === 0 && words.length > 1 && all[0] === word && /^\p{L}/u.test(word) && !/^class$/i.test(word)) || !BRANCH_WORDS.test(word));
    // "&" only stays between two words that stay
    kept = kept.filter((word, i) => !JOINING.test(word) || (i > 0 && i < kept.length - 1 && words.indexOf(kept[i + 1]) === words.indexOf(word) + 1 && words.indexOf(kept[i - 1]) === words.indexOf(word) - 1));
    if (!kept.length) kept = all;
    kept = kept.slice(0, /^(the|dr|mr|my|a|an)\.?$/i.test(kept[0]) || JOINING.test(kept[1] || '') ? 3 : 2);
    name = kept.join(' ') + (kept.length < all.length ? '…' : '');
    channels.set(title, name);
  }
  return name;
};

// ---------- Titles ----------
// These words stand in nearly every title and say nothing about the lesson
const NOISE: RegExp[] = [
  /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu,
  /[#@][\p{L}\p{M}\w]+/gu,
  /\b(bihar\s*board|bseb|ncert|vvi)\b/gi,
  /\bclass\s*[-:]?\s*12\s*(th)?\b/gi,
  /\b12\s*th(\s*class)?\b/gi,
  /\b(english|hindi)\s+medium\b/gi,
  /\bby\s+(\p{L}+\s+){1,2}(sir|ma['’]?am|mam)(?!\p{L}).*$/giu,
  /(?<!\d)20[23]\d(\s*-\s*\d\d)?(?!\d)/g,
  /[([]\s*[)\]]/g
];
// Kept in "Organic Chemistry", "Math Ka Aspataal" and "Physics v/s Chemistry"
const SUBJECT_WORDS = /(?<!\b(?:organic|inorganic|physical|spoken|vs?|v\/s|in)\s)\b(physics|chemistry|biology|bio|maths?|hindi|english)\b(?!\s+(ka|ke|ki|vs?|v\/s|grammar|vyakaran)\b)(?!\s+(का|के|की|में)(?!\p{M}|\p{L}))/giu;
// A part made only of these does not name the topic
const GENERAL_WORDS = /\b(chap|chapters?|ch|lectures?|lec|class|exercise|objectives?|subjectives?|questions?|answers?|important|most|all|full|complete|revision|one|shot|mini|test|exam|half|yearly|bank|solutions?|and|of|the|in|for|part|day|basic|short|long|special|series|physics|chemistry|biology|bio|maths?|hindi|english|science|social|sst|history|geography|economics|sanskrit|prose|poetry|gadya|kavya|khand|book|th|st|nd|rd|live|new|sir|mam|urdu|accountancy|psychology|sociology|political|pol|home|model|papers?|official|syllabus|concepts?|last|minute|result|roadmap|strategy|key|sent|up|type|imp|pyqs?|mcqs?|marks|monthly|weekly|quarterly|sunday|week|story|grammar|bihar|board|series|batch)\b|[\d\W_]+/gi;
const ONLY_TEACHER = /^(\p{L}+\s+){1,2}(sir|ma['’]?am|mam)$/iu;
const GENERAL_HINDI = /परीक्षा|तैयारी|अध्याय|पाठ|प्रश्न|उत्तर|महत्वपूर्ण|सम्पूर्ण|संपूर्ण|कहानी|कविता|कक्षा/g;

// What kind of lesson it is, when the topic alone does not say it
const KINDS: [RegExp, string][] = [
  [/\bone\s*shot\b/i, 'One Shot'], [/\bsubjectives?\b/i, 'Subjective'], [/\bobjectives?\b/i, 'Objective'], [/\bnumericals?\b/i, 'Numericals'],
  [/\bquestions?\s*(and|&|-)?\s*answers?\b/i, 'Question Answer'], [/\bline\s+by\s+line\b/i, 'Line by Line'], [/\brevision\b/i, 'Revision']
];
const KIND_ROOM = 44; // a longer topic already fills the card
const SHORT_TOPIC = 22;

const tidy = (text: string) => {
  const trimmed = text.replace(/\s+/g, ' ').replace(/^[\s\-–:,.&।/]+|[\s\-–:,&।/]+$/g, '').trim();
  // A bracket whose other half is gone
  return (trimmed.match(/[([]/g) || []).length === (trimmed.match(/[)\]]/g) || []).length ? trimmed : trimmed.replace(/[()[\]]/g, ' ').replace(/\s+/g, ' ').trim();
};
const hasTopic = (text: string) => !ONLY_TEACHER.test(text)
  && (/[\u0900-\u097F]{2}/.test(text.replace(GENERAL_HINDI, '')) || text.replace(/[\u0900-\u097F]+/g, '').replace(GENERAL_WORDS, '').length >= 4);

const shorten = (title: string, channel: string): string => {
  const parts = title.split(/\s*[|॥]+\s*/).map(part => tidy(NOISE.reduce((text, noise) => text.replace(noise, ' '), channel ? part.split(channel).join(' ') : part)));
  const short = parts.map(part => tidy(part.replace(SUBJECT_WORDS, ' ')));
  const topic = short.find(hasTopic);
  // Without a topic the subject stays: "Physics Model Paper"
  const best = topic || [10, 6].map(size => parts.find(part => part.length >= size && !ONLY_TEACHER.test(part))).find(Boolean) || title.trim();
  const kind = best.length <= KIND_ROOM && !KINDS.some(([words]) => words.test(best)) && KINDS.find(([words]) => words.test(title));
  const name = best.charAt(0).toUpperCase() + best.slice(1);
  if (!kind) return name;
  // Behind a long topic the card would cut it off
  return name.length > SHORT_TOPIC ? `${kind[1]}: ${name}` : `${name} - ${kind[1]}`;
};

const titles = new Map<string, string>();

/** What the video is about, from a long YouTube title: "Class 12 Physics | Solutions | One Shot | ..." gives "Solutions - One Shot". */
export const cardTitle = (video: VideoItem): string => {
  const key = `${video.channelTitle}|${video.title}`;
  let title = titles.get(key);
  if (title === undefined) {
    title = shorten(decode(video.title).normalize('NFKC'), (video.channelTitle || '').trim());
    titles.set(key, title);
  }
  return title;
};

/** 1250000 gives "1.2M" */
export const formatCount = (count?: number): string => {
  const num = Number(count) || 0;
  const short = (by: number, unit: string) => `${(num / by).toFixed(1).replace(/\.0$/, '')}${unit}`;
  return num >= 1000000 ? short(1000000, 'M') : num >= 1000 ? short(1000, 'K') : count === undefined || count === null ? '' : `${num}`;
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
  if (days < 30) return days === 1 ? '1 day ago' : `${days} days ago`;
  if (days < 365) return `${Math.floor(days / 30)} mon ago`;
  return `${Math.floor(days / 365)} y ago`;
};

export const subjectName = (subject = '') => subject.charAt(0).toUpperCase() + subject.slice(1);
