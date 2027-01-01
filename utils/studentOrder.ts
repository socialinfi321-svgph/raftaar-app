/**
 * The search answers are the same for every student. Here, on the phone, what one student likes is put into the order.
 * Only among answers that are equally good: a video that fits the search better always stays above.
 */
export interface Likes { subjects: string[]; teachers: string[]; coachings: { name: string; channels: string[] }[] }
export interface Me { class: string | null; medium: string | null; recent: string[]; likes?: Likes }
export interface Row { grp: number; medium: string | null; class_level: string | null; channel_id: string; title: string; subject?: string | null }

const CLASS_NAMED = /(^|\D)(9|10|11|12)(\D|$)/;
const MEDIUM_NAMED = /hindi|english|हिंदी|हिन्दी|इंग्लिश|अंग्रेजी|अंग्रेज़ी/i; // then the search itself has put that language first
const MOST_PLACES = 4; // what a student likes moves a video up so far and not more, so other channels stay on the page
const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim()} `;
const has = (text: string, name: string) => text.includes(` ${name} `);

export const orderVideos = <T extends Row>(rows: T[], mine: Me | null, query: string): T[] => {
  const likes = mine?.likes;
  if (!mine || (!mine.class && !mine.medium && !likes?.subjects.length && !likes?.teachers.length && !likes?.coachings.length)) return rows;
  const classNamed = CLASS_NAMED.test(query);
  const mediumNamed = MEDIUM_NAMED.test(query);
  const places = rows.map((row, i) => {
    let place = i;
    if (!classNamed && mine.class && row.class_level && row.class_level !== mine.class) place += 6;
    if (!mediumNamed && mine.medium && row.medium && row.medium !== mine.medium) place += 3;
    if (likes) {
      const title = words(row.title);
      let liked = 0;
      if (row.subject && likes.subjects.includes(row.subject)) liked += 2;
      if (likes.teachers.some(name => has(title, name))) liked += 3;
      if (likes.coachings.some(c => c.channels.includes(row.channel_id))) liked += 2;
      place -= Math.min(liked, MOST_PLACES) + (liked ? 0.5 : 0);
    }
    return { row, place };
  });
  const left = places.sort((a, b) => b.row.grp - a.row.grp || a.place - b.place).map(p => p.row);
  // Not more than 3 of one channel in a row, when the search had them mixed
  const runs = rows.some((row, i) => i > 2 && [1, 2, 3].every(k => rows[i - k].channel_id === row.channel_id));
  if (runs) return left;
  const out: T[] = [];
  while (left.length) {
    const last = out.slice(-3);
    const isFull = last.length === 3 && last.every(r => r.channel_id === last[0].channel_id);
    const other = isFull ? left.findIndex(r => r.channel_id !== last[0].channel_id) : 0;
    out.push(...left.splice(other > 0 && left[other].grp === left[0].grp ? other : 0, 1));
  }
  return out;
};

/** The same suggestions, those of the student's class, subject, teacher or coaching earlier. */
export const orderIdeas = (ideas: string[], mine: Me | null, query: string): string[] => {
  if (!mine) return ideas;
  const typed = words(query);
  const classNamed = CLASS_NAMED.test(query);
  const likes = mine.likes;
  return ideas.map((idea, i) => {
    const text = words(idea);
    const isNew = (name: string) => has(text, name) && !has(typed, name);
    const named = classNamed ? undefined : text.match(/ class (9|10|11|12) /)?.[1];
    let place = i;
    if (mine.class && named) place += named === mine.class ? -2.5 : 3;
    if (likes?.subjects.some(isNew)) place -= 2.5;
    if (likes?.teachers.some(isNew)) place -= 3.5;
    if (likes?.coachings.some(c => isNew(c.name))) place -= 2.5;
    return { idea, place };
  }).sort((a, b) => a.place - b.place).map(p => p.idea);
};

const OWN_PLACES = [1, 4, 7, 10]; // between the others, never the whole top of the page

/** Videos of what the student likes from the best group of the search, put between those that everybody gets. */
export const mixOwn = <T extends Row & { video_id: string }>(rows: T[], own: T[]): T[] => {
  const top = new Set(rows.slice(0, 6).map(r => r.video_id));
  const mixed = own.filter(r => !top.has(r.video_id)).slice(0, OWN_PLACES.length);
  if (!mixed.length) return rows;
  const ids = new Set(mixed.map(r => r.video_id));
  const out = rows.filter(r => !ids.has(r.video_id));
  mixed.forEach((video, i) => {
    const place = OWN_PLACES[i];
    const near = out.slice(Math.max(0, place - 3), place + 3);
    // Only where the others are not better, and never a fourth of one channel around it
    if (place <= out.length && (!out[place] || out[place].grp <= video.grp) && near.filter(r => r.channel_id === video.channel_id).length < 3) out.splice(place, 0, video);
    else if (rows.some(r => r.video_id === video.video_id)) out.push(video);
  });
  return out.sort((a, b) => b.grp - a.grp);
};
