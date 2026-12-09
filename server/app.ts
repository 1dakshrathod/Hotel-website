import express from 'express';
import {
  BREAKFAST_PLANS,
  BREAKFAST_TIME_SLOTS,
  ROOM_CATEGORIES,
  SUPPORTED_NETBANKING_BANKS,
  TAX_RATE,
  formatDateISO,
} from '../shared/hotelData.ts';
import {
  cancelBooking,
  createConfirmedBooking,
  getAvailabilityForRange,
  lookupBooking,
  subscribeAvailability,
  type CheckoutPayload,
} from './store.ts';

function resolveSiteOrigin(req: express.Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const vercelUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() || process.env.VERCEL_URL?.trim();
  if (vercelUrl && /^[a-zA-Z0-9.-]+$/.test(vercelUrl)) {
    return `https://${vercelUrl}`;
  }
  const rawHost = req.get('host') ?? '';
  const safeHost = /^[a-zA-Z0-9.:-]+$/.test(rawHost) ? rawHost : 'localhost:3000';
  const proto = req.protocol === 'https' ? 'https' : 'http';
  return `${proto}://${safeHost}`;
}

export function createHotelApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '100kb' }));

  // Normalize trailing slashes on page routes for canonical URLs
  app.use((req, res, next) => {
    if (
      req.method === 'GET' &&
      req.path.length > 1 &&
      req.path.endsWith('/') &&
      !req.path.startsWith('/api/')
    ) {
      const cleanPath = req.path.replace(/\/+$/, '');
      if (cleanPath.startsWith('/') && !cleanPath.startsWith('//')) {
        const queryIdx = req.originalUrl.indexOf('?');
        const query = queryIdx >= 0 ? req.originalUrl.slice(queryIdx) : '';
        res.redirect(301, `${cleanPath}${query}`);
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, serverDate: formatDateISO(new Date()) });
  });

  // Catalog metadata (rooms, pure veg breakfast plans, tax rate, banks)
  app.get('/api/catalog', (_req, res) => {
    res.json({
      serverDate: formatDateISO(new Date()),
      rooms: ROOM_CATEGORIES,
      breakfastPlans: BREAKFAST_PLANS,
      breakfastTimeSlots: BREAKFAST_TIME_SLOTS,
      supportedBanks: SUPPORTED_NETBANKING_BANKS,
      taxRate: TAX_RATE,
      stripeConfigured: Boolean(
        process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().startsWith('sk_'),
      ),
    });
  });

  // Real-time availability snapshot for a date range
  app.get('/api/availability', (req, res) => {
    try {
      const startParam =
        typeof req.query.start === 'string' && req.query.start.length > 0
          ? req.query.start
          : formatDateISO(new Date());
      const daysParam = typeof req.query.days === 'string' ? Number(req.query.days) : 45;
      const days = Number.isFinite(daysParam) ? daysParam : 45;

      const availability = getAvailabilityForRange(startParam, days);
      res.json({
        start: startParam,
        days: availability.length,
        generatedAt: new Date().toISOString(),
        availability,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to fetch room availability.';
      res.status(400).json({ error: message });
    }
  });

  // Real-time Server-Sent Events stream for instant calendar synchronization
  app.get('/api/availability/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: 'connected', updatedAt: new Date().toISOString() })}\n\n`);

    const unsubscribe = subscribeAvailability((payload) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    });

    const heartbeat = setInterval(() => {
      res.write(`: heartbeat\n\n`);
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  // Atomic checkout + online payment processing
  app.post('/api/bookings/checkout', async (req, res) => {
    try {
      const body = req.body as CheckoutPayload;
      if (!body || typeof body !== 'object' || !body.payment || typeof body.payment !== 'object') {
        res.status(400).json({ error: 'Invalid booking checkout request.' });
        return;
      }
      const booking = await createConfirmedBooking(body);
      res.status(201).json({ booking });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to process payment and booking.';
      res.status(400).json({ error: message });
    }
  });

  // Verified booking lookup (requires matching bookingRef + guestEmail)
  app.get('/api/bookings/lookup', (req, res) => {
    const ref = typeof req.query.ref === 'string' ? req.query.ref : '';
    const email = typeof req.query.email === 'string' ? req.query.email : '';
    if (!ref.trim() || !email.trim()) {
      res.status(400).json({ error: 'Both booking reference and guest email are required.' });
      return;
    }
    const booking = lookupBooking(ref, email);
    if (!booking) {
      res.status(404).json({ error: 'No matching reservation found for that reference and email.' });
      return;
    }
    res.json({ booking });
  });

  // Verified cancellation & instant room release
  app.post('/api/bookings/:ref/cancel', async (req, res) => {
    try {
      const ref = req.params.ref ?? '';
      const email = typeof req.body?.email === 'string' ? req.body.email : '';
      if (!ref.trim() || !email.trim()) {
        res.status(400).json({ error: 'Booking reference and guest email are required to cancel.' });
        return;
      }
      const booking = await cancelBooking(ref, email);
      res.json({ booking });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to cancel reservation.';
      res.status(400).json({ error: message });
    }
  });

  app.get(['/robots.txt', '/api/robots'], (req, res) => {
    const origin = resolveSiteOrigin(req);
    res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`);
  });

  app.get(['/sitemap.xml', '/api/sitemap'], (req, res) => {
    const origin = resolveSiteOrigin(req)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
    const urls = [
      '/',
      '/suites',
      ...ROOM_CATEGORIES.map((room) => `/suites/${room.id}`),
      '/pure-veg-breakfast',
      ...BREAKFAST_PLANS.map((plan) => `/pure-veg-breakfast/${plan.id}`),
      '/availability',
      '/my-stays',
    ];
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls.map((route) => `  <url><loc>${origin}${route}</loc></url>`),
      '</urlset>',
    ].join('\n');
    res.type('application/xml').send(xml);
  });

  return app;
}
