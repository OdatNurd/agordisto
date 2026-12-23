/******************************************************************************/


/* The platform choices offered by the demo. Auto guesses from the browser. */
const PLATFORM_CHOICES = ['auto', 'win32', 'linux', 'darwin'];

// The storage key that holds the selected platform choice.
const PLATFORM_STORAGE_KEY = 'agordisto.demo.platform';

/* Human-readable labels for the platform choices. */
export const PLATFORM_LABELS = {
  auto: 'Auto',
  win32: 'Windows',
  linux: 'Linux',
  darwin: 'macOS',
};

/* The default platform choice; auto lets the browser choose the platform. */
const DEFAULT_PLATFORM_CHOICE = 'auto';

/* The platform the shims use when no concrete platform has been selected. */
export const DEFAULT_PLATFORM = 'linux';

/* The concrete platform names that the shims and getOsConfigDir() know. */
const CONCRETE_PLATFORMS = ['win32', 'linux', 'darwin'];


/******************************************************************************/


/* Return a concrete platform name, or the fallback for any other value. */
export function concretePlatform(value, fallback = DEFAULT_PLATFORM) {
  // Only the three supported platform names are accepted unchanged.
  return CONCRETE_PLATFORMS.includes(value) === true ? value : fallback;
}


/******************************************************************************/


/* Return true when a value is a platform choice the selector knows. */
const isPlatformChoice = value => PLATFORM_CHOICES.includes(value);


/******************************************************************************/


/* Read the saved platform choice, falling back to Auto when storage is blocked
 * or holds an unknown value. */
export function readPlatformChoice() {
  try {
    // Only accept a choice this build knows about.
    const saved = localStorage.getItem(PLATFORM_STORAGE_KEY);
    return isPlatformChoice(saved) === true ? saved : DEFAULT_PLATFORM_CHOICE;
  }
  catch {
    // Blocked storage behaves like an unset preference.
    return DEFAULT_PLATFORM_CHOICE;
  }
}


/******************************************************************************/


/* Save a valid platform choice, and fall back to Auto for an unknown value. */
export function writePlatformChoice(choice) {
  try {
    // Clamp unknown choices to Auto so bad state never lands in storage.
    localStorage.setItem(
      PLATFORM_STORAGE_KEY,
      isPlatformChoice(choice) === true ? choice : DEFAULT_PLATFORM_CHOICE
    );
  }
  catch {
    // Storage can be disabled; the session still works with the choice.
  }
}


/******************************************************************************/


/* Map one browser platform name to a supported platform, or null when the
 * name says nothing useful. */
function platformFromName(value) {
  // Only text can name a platform.
  if (typeof value !== 'string') {
    return null;
  }

  // Compare lower-case text so every browser spelling matches.
  const text = value.trim().toLowerCase();
  if (text === '') {
    return null;
  }

  // Windows names start with win; Apple names use Mac, iOS or Darwin.
  if (text.startsWith('win') === true) {
    return 'win32';
  }

  if (text.startsWith('mac') === true || text.startsWith('iphone') === true ||
      text.startsWith('ipad') === true || text.startsWith('ipod') === true ||
      text === 'ios' || text === 'darwin') {
    return 'darwin';
  }

  // Linux, Android and Chrome OS all use Linux-style paths.
  if (text.startsWith('linux') === true || text.startsWith('android') === true ||
      text.startsWith('cros') === true || text.startsWith('chrome os') === true ||
      text.startsWith('chromium os') === true) {
    return 'linux';
  }

  // Unknown platform names fall through to the user-agent text.
  return null;
}


/******************************************************************************/


/* Guess the platform of the browser. User-agent client hints are tried first,
 * then the older platform string, then the user-agent text, and finally Linux
 * as the safe default. */
export function detectPlatform(navigatorLike = globalThis.navigator) {
  // A missing navigator has no platform hints to read.
  if (navigatorLike === null || typeof navigatorLike !== 'object') {
    return 'linux';
  }

  // Modern browsers expose a simple platform name in user-agent client hints.
  const hinted = platformFromName(navigatorLike.userAgentData?.platform);
  if (hinted !== null) {
    return hinted;
  }

  // Older browsers expose navigator.platform, which still names the OS.
  const named = platformFromName(navigatorLike.platform);
  if (named !== null) {
    return named;
  }

  // Last, read the user-agent text for a recognizable OS name.
  const agent = typeof navigatorLike.userAgent === 'string'
    ? navigatorLike.userAgent.toLowerCase()
    : '';

  if (agent.includes('windows') === true) {
    return 'win32';
  }

  if (agent.includes('macintosh') === true || agent.includes('mac os x') === true ||
      agent.includes('mac_powerpc') === true) {
    return 'darwin';
  }

  if (agent.includes('linux') === true || agent.includes('android') === true ||
      agent.includes('cros') === true) {
    return 'linux';
  }

  // Unknown browsers get the Linux shims.
  return 'linux';
}


/******************************************************************************/


/* Turn a platform choice into a concrete platform, detecting Auto. A concrete
 * choice wins over the browser, and an unknown choice falls back to Auto. */
export function resolvePlatform(choice, navigatorLike = globalThis.navigator) {
  // A concrete selection never depends on the browser.
  if (CONCRETE_PLATFORMS.includes(choice) === true) {
    return choice;
  }

  return detectPlatform(navigatorLike);
}


/******************************************************************************/


/* The simulated working directory for a platform. */
export const platformCwd = platform =>
  concretePlatform(platform) === 'win32' ? 'C:\\app' : '/app';


/* The simulated home directory for a platform. */
export const platformHome = platform => {
  const concrete = concretePlatform(platform);

  // Windows and macOS use their own home folder names in the demo.
  if (concrete === 'win32') {
    return 'C:\\Users\\demo';
  }

  if (concrete === 'darwin') {
    return '/Users/demo';
  }

  return '/home/demo';
};


/* Return a virtual file path under the simulated working directory for a
 * platform, such as /app/.env or C:\app\.env. */
export const platformPath = (platform, ...parts) => {
  const separator = concretePlatform(platform) === 'win32' ? '\\' : '/';
  return [platformCwd(platform), ...parts].join(separator);
};


/******************************************************************************/
