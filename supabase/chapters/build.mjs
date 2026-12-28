// Makes supabase/video-chapters.sql from the chapter lists in this folder:  node supabase/chapters/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('./', import.meta.url);
const read = (f) => readFileSync(new URL(f, here), 'utf8');
const q = (s) => `'${s.replace(/'/g, "''")}'`;
let id = 0;
const rows = [];
for (const cls of ['12', '10', '9', '11']) {
  let head = [], line = 0;
  for (const raw of read(`class${cls}.txt`).split(/\r?\n/)) {
    line++;
    if (!raw.trim() || raw.startsWith('#')) continue;
    if (raw.startsWith('@')) { head = raw.slice(1).split('|').map((s) => s.trim()); continue; }
    const [num, en, hi, names = ''] = raw.split('|').map((s) => s.trim());
    if (!hi || head[0] !== cls) throw new Error(`class${cls}.txt line ${line}`);
    const aliases = [...new Set(names.split(',').map((s) => s.trim()).filter(Boolean))];
    rows.push(`(${++id}, ${q(cls)}, ${q(head[1])}, ${head[2] ? q(head[2]) : 'null'}, ${num.split(',')[0]}, '{${num}}', ${q(en)}, ${q(hi)}, array[${aliases.map(q).join(', ')}]::text[])`);
  }
}
const list = `-- 5. THE LIST -----------------------------------------------------------------
insert into public.chapters (id, class_level, subject, book, chapter_number, covers, chapter_name_en, chapter_name_hi, aliases) values
${rows.join(',\n')};
`;
writeFileSync(new URL('../video-chapters.sql', here), `-- Made by supabase/chapters/build.mjs. Change the lists there, not here.
-- Adds only: no old column, row, policy or trigger is changed.

${read('engine.sql')}
${list}
${read('columns.sql')}`);
console.log(id, 'chapters');
