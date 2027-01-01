/** The drawings on the poster wall: two background colours, the colour of the title, and the picture. */
const ART: Record<string, [string, string, string, string]> = {
Physics:['#e4eeff','#cfe0ff','#123a86',`<g fill="none" stroke="#2f6fde" stroke-width="1.8"><ellipse cx="58" cy="62" rx="42" ry="14"/><ellipse cx="58" cy="62" rx="42" ry="14" transform="rotate(60 58 62)"/><ellipse cx="58" cy="62" rx="42" ry="14" transform="rotate(120 58 62)"/></g><circle cx="58" cy="62" r="7.5" fill="#f5b52e"/><circle cx="99" cy="59" r="3.5" fill="#123a86"/><circle cx="38" cy="26" r="3.5" fill="#123a86"/>`],
Chemistry:['#ffeee2','#ffdcc6','#8a3205',`<path d="M48 24h20v28l23 40q5 12-7 12H32q-12 0-7-12l23-40z" fill="#fff" stroke="#e8681a" stroke-width="2"/><path d="M36 76h44l10 17q4 9-7 9H33q-11 0-7-9z" fill="#ff9a52"/><circle cx="50" cy="88" r="4" fill="#fff"/><circle cx="66" cy="83" r="3" fill="#fff"/><circle cx="60" cy="62" r="3" fill="#ff9a52"/>`],
Maths:['#efe8ff','#dfd2ff','#442099',`<g stroke="#6f42d62b"><path d="M0 32h116M0 58h116M0 84h116M28 0v164M58 0v164M88 0v164"/></g><path d="M14 24C38 118 78 118 102 24" fill="none" stroke="#6f42d6" stroke-width="2.6" stroke-linecap="round"/><circle cx="58" cy="94" r="5" fill="#f5b52e"/><path d="M28 94h60" stroke="#442099" stroke-width="1.6" stroke-dasharray="4 4"/>`],
Biology:['#e2f6ea','#c9ecd7','#0c5a33',`<g fill="none" stroke-width="3" stroke-linecap="round"><path d="M38 14C38 42 78 42 78 66S38 90 38 116" stroke="#1b9a57"/><path d="M78 14C78 42 38 42 38 66S78 90 78 116" stroke="#0c5a33"/></g><g stroke="#1b9a5780" stroke-width="1.8"><path d="M41 22h34M50 36h16M44 56h28M40 68h36M46 82h24M43 104h30"/></g>`],
'हिन्दी':['#ffe6ef','#ffd0e0','#8f1146',`<text x="58" y="94" style="--s:76px" font-weight="500" text-anchor="middle" fill="#d01f69" font-family="Noto Sans Devanagari">अ</text>`],
English:['#def3f6','#c4e8ee','#0a5360',`<text x="58" y="90" style="--s:66px" text-anchor="middle" fill="#0e7f90" font-family="Georgia,serif">Aa</text>`],
'PYQ 2025':['#fff4d6','#ffe7ac','#6f4e00',`<rect x="36" y="22" width="52" height="74" rx="5" fill="#fff" stroke="#e5bd55" transform="rotate(7 62 60)"/><rect x="28" y="24" width="52" height="74" rx="5" fill="#fff" stroke="#d9a520" stroke-width="1.6"/><g stroke="#d9a520" stroke-width="2.4" stroke-linecap="round"><path d="M37 40h34M37 52h34M37 64h24M37 76h30"/></g>`],
'Chapter test':['#e6f5ef','#cfeade','#04553b',`<circle cx="58" cy="62" r="33" fill="#fff" stroke="#04734f24" stroke-width="5"/><path d="M58 29a33 33 0 1 1-30 47" fill="none" stroke="#04734f" stroke-width="5" stroke-linecap="round"/><path d="M45 63l9 9 18-19" fill="none" stroke="#04734f" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>`],
'Social Science':['#ffece4','#ffd6c6','#7c2b12',`<circle cx="76" cy="44" r="15" fill="#f7a85c"/><path d="M0 100l34-36 22 24 18-17 42 35v58H0z" fill="#e88a64"/><path d="M0 112l46-22 70 30v44H0z" fill="#ffd6c6"/>`],
Science:['#e8eaff','#d3d8ff','#26309a',`<path d="M58 22a28 28 0 0 0-16 51v11h32V73a28 28 0 0 0-16-51z" fill="#fff" stroke="#3644d6" stroke-width="2"/><path d="M50 54l8 8 8-8M58 62v20" fill="none" stroke="#f5b52e" stroke-width="2.6" stroke-linecap="round"/><path d="M45 92h26M49 99h18" stroke="#3644d6" stroke-width="2.6" stroke-linecap="round"/>`]};
const TITLES = Object.keys(ART);

let count = 0;
const picture = (title: string) => {
  const [from, to, , drawing] = ART[title];
  const id = `lx-g${++count}`; // each drawing needs a name of its own for its gradient
  return `<svg viewBox="0 0 116 164" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${id}" x2=".5" y2="1"><stop stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="116" height="164" fill="url(#${id})"/>${drawing}</svg>`;
};

/** As many lines of posters as the screen is wide, so the right side is never empty. Each line has its posters twice and moves by half, which has no visible end. */
export const wallFor = (screen: number) => {
  const isWide = screen >= 800;
  const line = isWide ? 174 : 118; // a poster and the gap beside it
  const lines = Math.max(6, Math.ceil(screen / line) + 4);
  const width = lines * line;
  const html = Array.from({ length: lines }, (_, c) => {
    const titles = Array.from({ length: 5 }, (_, r) => TITLES[(r * 2 + (c % 2) + (c >> 1) * 4) % TITLES.length]);
    const posters = [...titles, ...titles].map(title => `<div class="lx-p">${picture(title)}<b style="color:${ART[title][2]}">${title}</b></div>`).join('');
    return `<div class="lx-col" style="margin-top:${-(c % 3) * 46}px;animation-delay:${-c * 7}s">${posters}</div>`;
  }).join('');
  return { html, width, left: -width / 2 + (isWide ? 0 : 22) };
};

export const nearPosters = ['Maths', 'Chemistry'].map(title => `<div class="lx-sway"><div class="lx-p">${picture(title)}</div></div>`).join('');
