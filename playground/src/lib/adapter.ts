import { memoryAdapter } from '@mattthehat/astro-cms/adapters/memory'

// Module-level singleton so rows survive across requests in the dev server.
// Restarting the process (or a dev-server module reload) reseeds the data.
export const adapter = memoryAdapter({
  // Lookup table for gigs.city, which stores the code. Leeds is inactive, so not offered
  cities: [
    { code: 'BRS', name: 'Bristol', active: 1 },
    { code: 'EDI', name: 'Edinburgh', active: 1 },
    { code: 'GLA', name: 'Glasgow', active: 1 },
    { code: 'LDS', name: 'Leeds', active: 0 },
    { code: 'LIV', name: 'Liverpool', active: 1 },
    { code: 'LDN', name: 'London', active: 1 },
    { code: 'MAN', name: 'Manchester', active: 1 },
  ],
  gigs: [
    { id: 1, artist: 'Slowdive', venue_id: 1, poster: null, city: 'LDN', date: new Date('2026-09-01T20:00:00'), price: 38.5, sold_out: 1, notes: 'Souvlaki 30th anniversary tour' },
    { id: 2, artist: 'Mogwai', venue_id: 2, poster: null, city: 'GLA', date: new Date('2026-08-14T19:30:00'), price: 32, sold_out: 0, notes: null },
    { id: 3, artist: 'Ride', venue_id: 3, poster: null, city: 'MAN', date: new Date('2026-07-22T19:00:00'), price: 29, sold_out: 0, notes: 'With special guests' },
    { id: 4, artist: 'Beach House', venue_id: 4, poster: null, city: 'EDI', date: new Date('2026-10-03T20:00:00'), price: 41, sold_out: 1, notes: null },
    { id: 5, artist: 'Spiritualized', venue_id: 5, poster: null, city: 'MAN', date: new Date('2026-11-19T19:30:00'), price: 36, sold_out: 0, notes: 'Ladies and Gentlemen in full' },
    { id: 6, artist: 'Low', venue_id: 6, poster: null, city: 'LDN', date: new Date('2026-06-30T20:00:00'), price: 27.5, sold_out: 1, notes: null },
    { id: 7, artist: 'Godspeed You! Black Emperor', venue_id: 7, poster: null, city: 'GLA', date: new Date('2026-09-27T19:00:00'), price: 33, sold_out: 0, notes: null },
    { id: 8, artist: 'Yo La Tengo', venue_id: 8, poster: null, city: 'LDN', date: new Date('2026-08-05T19:30:00'), price: 30, sold_out: 0, notes: 'Two-night residency' },
    { id: 9, artist: 'Stereolab', venue_id: 9, poster: null, city: 'LIV', date: new Date('2026-10-17T19:30:00'), price: 28, sold_out: 0, notes: null },
    { id: 10, artist: 'Explosions in the Sky', venue_id: 10, poster: null, city: 'LDN', date: new Date('2026-11-02T19:00:00'), price: 35, sold_out: 0, notes: null },
    { id: 11, artist: 'Slint', venue_id: 11, poster: null, city: 'BRS', date: new Date('2026-07-29T20:00:00'), price: 26, sold_out: 1, notes: 'Spiderland anniversary' },
    { id: 12, artist: 'Cocteau Twins', venue_id: 12, poster: null, city: 'LDN', date: new Date('2026-12-05T20:00:00'), price: 55, sold_out: 1, notes: 'Reunion show' },
  ],
  // Manually ordered — positions are sparse on purpose; the CMS only needs them distinct
  menu: [
    { id: 1, label: 'Home', href: '/', visible: 1, position: 10 },
    { id: 2, label: 'Tour dates', href: '/gigs', visible: 1, position: 20 },
    { id: 3, label: 'News', href: '/news', visible: 1, position: 30 },
    { id: 4, label: 'Shop', href: '/shop', visible: 0, position: 40 },
    { id: 5, label: 'About', href: '/about', visible: 1, position: 50 },
    { id: 6, label: 'Mailing list', href: '/newsletter', visible: 1, position: 60 },
    { id: 7, label: 'Contact', href: '/contact', visible: 1, position: 70 },
  ],
  // Related to gigs through gigs.venue_id. Union Chapel is closed, so new gigs can't pick it
  venues: [
    { id: 1, name: 'Roundhouse', city: 'London', open: 1 },
    { id: 2, name: 'Barrowland Ballroom', city: 'Glasgow', open: 1 },
    { id: 3, name: 'O2 Ritz', city: 'Manchester', open: 1 },
    { id: 4, name: 'Usher Hall', city: 'Edinburgh', open: 1 },
    { id: 5, name: 'Albert Hall', city: 'Manchester', open: 1 },
    { id: 6, name: 'Union Chapel', city: 'London', open: 0 },
    { id: 7, name: 'SWG3', city: 'Glasgow', open: 1 },
    { id: 8, name: 'EartH', city: 'London', open: 1 },
    { id: 9, name: 'Invisible Wind Factory', city: 'Liverpool', open: 1 },
    { id: 10, name: 'Troxy', city: 'London', open: 1 },
    { id: 11, name: 'The Fleece', city: 'Bristol', open: 1 },
    { id: 12, name: 'Royal Albert Hall', city: 'London', open: 1 },
  ],
  // Parent resource
  accounts: [
    { id: 1, name: 'Acme Ltd', plan: 'pro', created_at: new Date('2026-01-05T09:00:00') },
    { id: 2, name: 'Globex', plan: 'free', created_at: new Date('2026-02-11T09:00:00') },
    { id: 3, name: 'Initech', plan: 'enterprise', created_at: new Date('2026-03-20T09:00:00') },
  ],
  // Child resource — each user belongs to an account via account_id
  users: [
    { id: 1, account_id: 1, name: 'Ada Lovelace', email: 'ada@acme.test', role: 'admin', active: 1 },
    { id: 2, account_id: 1, name: 'Alan Turing', email: 'alan@acme.test', role: 'member', active: 1 },
    { id: 3, account_id: 1, name: 'Grace Hopper', email: 'grace@acme.test', role: 'member', active: 0 },
    { id: 4, account_id: 2, name: 'Katherine Johnson', email: 'katherine@globex.test', role: 'admin', active: 1 },
    { id: 5, account_id: 2, name: 'Dorothy Vaughan', email: 'dorothy@globex.test', role: 'member', active: 1 },
    { id: 6, account_id: 3, name: 'Margaret Hamilton', email: 'margaret@initech.test', role: 'admin', active: 1 },
  ],
})
