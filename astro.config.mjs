// @ts-check
import { defineConfig } from 'astro/config';

// https://astro.build/config
export default defineConfig({
  site: 'https://sigchofor25.com',
  base: '/',
  // Show Up merged into /volunteer (Oct 2026). Old /events/ links land on the
  // Show Up block; the .ics files under /events/ are real routes and unaffected.
  redirects: {
    '/events': '/volunteer/#show-up',
    // Short links printed on Springfield Lobby Day graphics (EN and ES).
    '/springfield': '/lobbyday/',
    '/cabildeo': '/lobbyday/',
    // Short link printed on donate graphics.
    '/donate': 'https://secure.actblue.com/donate/byron-sigcho-1',
  },
});
