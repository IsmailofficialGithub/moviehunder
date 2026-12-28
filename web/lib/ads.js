export const ADS_CONFIG = {
  // Set this to false to disable all ads across the application
  ENABLE_ADS: true,

  // Banner pages (server/src/adFrames.js). Must stay on another address than the website itself,
  // so ad code cannot read the login tokens in our storage.
  FRAME_URL: "https://api.offstream.co/ads/frame",

  // Pop-up / social bar scripts. They run inside our own page, where they can read login tokens,
  // so keep this off unless sign-in moves to httpOnly cookies.
  ENABLE_POPUPS: false,

  // Set the maximum number of visual ads (banners) to show per page
  // Set to -1 to show all ads
  MAX_ADS_PER_PAGE: 3,

  // The percentage chance (0-100) that clicking a movie card will open the ad link instead
  // e.g. 50 means 50% chance the user goes to the ad instead of the movie. Set to 0 to disable.
  RANDOM_WRONG_CARD_CLICK_PERCENT: 0,

  // Direct Link ad URL (can be used for custom buttons, redirects, etc.)
  DIRECT_LINK_URL: "https://www.profitableratecpmnetwork.com/wjdtk85z?key=47ba9d544283119863e97ee6c8febe14",
};
