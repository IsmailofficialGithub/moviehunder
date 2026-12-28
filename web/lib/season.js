// Winter look: December to February, switched off again by itself on 1 March.
export const WINTER_KEY = "mh.winter";
export const SEASON_EVENT = "mh:season";

export function isWinterMonth(date = new Date()) {
  const month = date.getMonth();
  return month === 11 || month < 2;
}

/** Runs in <head> before the first paint, so the page never flashes from purple to blue. */
export const SEASON_SCRIPT = `try{var m=new Date().getMonth();if((m===11||m<2)&&localStorage.getItem("${WINTER_KEY}")!=="off")document.documentElement.dataset.season="winter"}catch(e){}`;

export function isWinterOn() {
  return document.documentElement.dataset.season === "winter";
}

export function setWinter(on) {
  try {
    if (on) localStorage.removeItem(WINTER_KEY);
    else localStorage.setItem(WINTER_KEY, "off");
  } catch {}
  if (on) document.documentElement.dataset.season = "winter";
  else delete document.documentElement.dataset.season;
  window.dispatchEvent(new Event(SEASON_EVENT));
}

export function onSeasonChange(callback) {
  window.addEventListener(SEASON_EVENT, callback);
  return () => window.removeEventListener(SEASON_EVENT, callback);
}
