// Makes CHAPTER-LIST.md (all chapters by class and subject):  node supabase/chapters/list.mjs
import { readFileSync, writeFileSync } from 'node:fs';
const here = new URL('./', import.meta.url);
const title = (s) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
let body = '', index = '', all = 0;
for (const cls of ['9', '10', '11', '12']) {
  const groups = [];
  for (const raw of readFileSync(new URL(`class${cls}.txt`, here), 'utf8').split(/\r?\n/)) {
    if (!raw.trim() || raw[0] === '#') continue;
    const p = raw.replace(/^@/, '').split('|').map((s) => s.trim());
    if (raw[0] === '@') groups.push({ name: title(p[1]) + (p[2] ? ` – ${p[2]}` : ''), rows: [] });
    else groups.at(-1).rows.push(p);
  }
  const n = groups.reduce((a, g) => a + g.rows.length, 0);
  all += n;
  index += `| Class ${cls} | ${n} |\n`;
  body += `\n# Class ${cls} (${n} chapter)\n`;
  for (const g of groups) {
    g.rows.sort((a, b) => parseInt(a[0]) - parseInt(b[0]));
    body += `\n## Class ${cls} – ${g.name} (${g.rows.length})\n\n| No. | Hindi naam | English naam | Sahi? |\n|---|---|---|---|\n` +
      g.rows.map((r) => `| ${r[0].replace(',', ', ')} | ${r[2]} | ${r[1]} | ☐ |`).join('\n') + '\n';
  }
}
writeFileSync(new URL('CHAPTER-LIST.md', here), `# Chapter list: kitab se milane ke liye\n\n- Class 12 Physics, Chemistry, Maths aur Biology ke naam app ke questions se liye gaye hain.\n- Baaki naam aur number kitab se milaye **nahi** gaye hain. Kripya jaanchiye.\n- English kitab ke chapters ke Hindi naam sirf anuvaad hain.\n- "No." mein do number ka matlab: app ka ek chapter, kitab ke do chapter.\n\n| Class | Chapter |\n|---|---|\n${index}| **Kul** | **${all}** |\n${body}`);
console.log(all);
