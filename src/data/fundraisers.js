// The campaign's fundraisers, in date order, for FundraiserPoster.astro.
// Each slot names its events.json entry (date, start, ActBlue link, address
// all come from there) and carries the poster's words in both languages.
// The home page shows the first slot that is not over; when it ends, the next
// takes its place the following morning, with no redeploy. Add the next
// fundraiser here, then mount it on the home page (src/pages/index.astro).
import en from '../i18n/en.json';
import es from '../i18n/es.json';

// Every key the poster reads, from the fundraiser.* strings (both languages).
const fromI18n = (keys) => Object.fromEntries(keys.map((k) => [k, { en: en.fundraiser[k], es: es.fundraiser[k] }]));

export const FUNDRAISERS = {
  // Sun Dec 20, 2026, 6 PM, 25th Ward IPO. Words: the campaign's invitation on
  // ActBlue (secure.actblue.com/donate/byrondec). No page of its own: the home
  // button goes to its Latest post.
  'holiday-party': {
    id: 'meetup-2026-12-20-holiday-fundraiser-party',
    anchor: 'holiday-party',
    homeHref: '/news/2026-12-20-holiday-fundraiser-party/',
    t: {
      label: { en: 'Holiday Fundraiser', es: 'Recaudación navideña' },
      head_l1: { en: 'Celebrate', es: 'Celebra' },
      head_l2: { en: 'The Season', es: 'Las Fiestas' },
      kick1: { en: 'Food.', es: 'Comida.' },
      kick2: { en: 'Music.', es: 'Música.' },
      kick3: { en: 'Community.', es: 'Comunidad.' },
      date_long: { en: 'Sunday, December 20', es: 'Domingo, 20 de diciembre' },
      time: { en: '6 PM', es: '6 PM' },
      where: { en: 'No one turned away for lack of funds', es: 'Todos son bienvenidos, aunque no puedan donar' },
      venue: { en: '25th Ward IPO · 2102 W Cermak Rd, Chicago', es: '25th Ward IPO · 2102 W Cermak Rd, Chicago' },
      entrance: null,
      how: null,
      mail: { en: en.fundraiser.mail, es: es.fundraiser.mail },
    },
  },
  // Thu Jan 14, 2027, 5 to 8 PM, Marina Bay. The page /fundraiser/ and its
  // share card are this one. Words: fundraiser.* in the i18n files.
  'marina-bay': {
    id: 'meetup-2027-01-14-marina-bay-fundraiser',
    anchor: 'fundraiser',
    homeHref: '/fundraiser/',
    t: {
      label: { en: en.promo.label, es: es.promo.label },
      ...fromI18n(['head_l1', 'head_l2', 'kick1', 'kick2', 'kick3', 'date_long', 'time', 'where', 'venue', 'entrance', 'how', 'mail']),
    },
  },
};
