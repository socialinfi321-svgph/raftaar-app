/** The button chosen on Home and the ones before it, so Home is the same after another page. Until the app is closed. */
export const homePlace = { category: 'All', before: [] as string[] };
export const forgetHomePlace = () => Object.assign(homePlace, { category: 'All', before: [] });
