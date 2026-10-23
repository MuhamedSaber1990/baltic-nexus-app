/** Where the chosen theme is kept in the browser. */
export const THEME_KEY = 'bn_theme';

/** Runs before the first paint (see layout.tsx), so a chosen theme never flashes the other one first. */
export const THEME_SCRIPT = `try{var t=localStorage.getItem('${THEME_KEY}');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch(e){}`;
