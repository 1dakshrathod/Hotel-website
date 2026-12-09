import {
  BREAKFAST_PLANS,
  ROOM_CATEGORIES,
  parseDateISO,
} from '../../shared/hotelData';

export type AppSectionId = 'top' | 'suites' | 'breakfast' | 'availability' | 'my-stays';

export interface ParsedAppUrl {
  section: AppSectionId;
  canonicalPath: string;
  suiteId?: string;
  breakfastId?: string;
  checkIn?: string;
  checkOut?: string;
  guestsCount?: number;
  bookingRef?: string;
}

const VALID_SUITE_IDS = new Set(ROOM_CATEGORIES.map((r) => r.id));
const VALID_BREAKFAST_IDS = new Set(BREAKFAST_PLANS.map((b) => b.id));

function isValidBookingRef(value: string): boolean {
  return /^SAT-\d{4,8}$/i.test(value.trim());
}

export function normalizePathname(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  return pathname.replace(/\/+$/, '') || '/';
}

export function parseAppUrl(
  pathnameInput: string,
  searchInput: string,
  hashInput = '',
): ParsedAppUrl {
  const pathname = normalizePathname(pathnameInput);
  const params = new URLSearchParams(searchInput);

  const suiteParam = params.get('suite') ?? params.get('room') ?? '';
  const breakfastParam = params.get('breakfast') ?? '';
  const checkInParam = params.get('checkIn') ?? '';
  const checkOutParam = params.get('checkOut') ?? '';
  const guestsParam = Number(params.get('guests'));
  const refParam = params.get('ref') ?? '';

  const validSuiteFromQuery = VALID_SUITE_IDS.has(suiteParam) ? suiteParam : undefined;
  const validBreakfastFromQuery = VALID_BREAKFAST_IDS.has(breakfastParam)
    ? breakfastParam
    : undefined;
  const validCheckIn = parseDateISO(checkInParam) ? checkInParam : undefined;
  const validCheckOut =
    parseDateISO(checkOutParam) && (!validCheckIn || checkOutParam > validCheckIn)
      ? checkOutParam
      : undefined;
  const validGuests =
    Number.isInteger(guestsParam) && guestsParam >= 1 && guestsParam <= 16
      ? guestsParam
      : undefined;
  const validRefFromQuery = isValidBookingRef(refParam)
    ? refParam.trim().toUpperCase()
    : undefined;

  const segments = pathname.split('/').filter(Boolean);
  const head = segments[0]?.toLowerCase() ?? '';
  const sub = segments[1]?.toLowerCase() ?? '';

  if (head === 'suites') {
    const suiteId = VALID_SUITE_IDS.has(sub) ? sub : validSuiteFromQuery;
    return {
      section: 'suites',
      canonicalPath: suiteId ? `/suites/${suiteId}` : '/suites',
      suiteId,
      breakfastId: validBreakfastFromQuery,
      checkIn: validCheckIn,
      checkOut: validCheckOut,
      guestsCount: validGuests,
    };
  }

  if (head === 'pure-veg-breakfast' || head === 'breakfast') {
    const breakfastId = VALID_BREAKFAST_IDS.has(sub) ? sub : validBreakfastFromQuery;
    return {
      section: 'breakfast',
      canonicalPath: breakfastId ? `/pure-veg-breakfast/${breakfastId}` : '/pure-veg-breakfast',
      suiteId: validSuiteFromQuery,
      breakfastId,
      checkIn: validCheckIn,
      checkOut: validCheckOut,
      guestsCount: validGuests,
    };
  }

  if (head === 'availability' || head === 'reserve' || head === 'book') {
    return {
      section: 'availability',
      canonicalPath: '/availability',
      suiteId: validSuiteFromQuery,
      breakfastId: validBreakfastFromQuery,
      checkIn: validCheckIn,
      checkOut: validCheckOut,
      guestsCount: validGuests,
    };
  }

  if (head === 'my-stays' || head === 'folio') {
    const bookingRefFromPath = segments[1] && isValidBookingRef(segments[1])
      ? segments[1].trim().toUpperCase()
      : undefined;
    const bookingRef = bookingRefFromPath ?? validRefFromQuery;
    return {
      section: 'my-stays',
      canonicalPath: bookingRef ? `/my-stays/${bookingRef}` : '/my-stays',
      bookingRef,
    };
  }

  // Upgrade legacy hash URLs (#suites, #breakfast, #availability, #my-stays)
  const cleanHash = hashInput.replace(/^#/, '').toLowerCase();
  if (cleanHash === 'suites') {
    return {
      section: 'suites',
      canonicalPath: '/suites',
      suiteId: validSuiteFromQuery,
      breakfastId: validBreakfastFromQuery,
    };
  }
  if (cleanHash === 'breakfast') {
    return {
      section: 'breakfast',
      canonicalPath: '/pure-veg-breakfast',
      suiteId: validSuiteFromQuery,
      breakfastId: validBreakfastFromQuery,
    };
  }
  if (cleanHash === 'availability') {
    return {
      section: 'availability',
      canonicalPath: '/availability',
      suiteId: validSuiteFromQuery,
      breakfastId: validBreakfastFromQuery,
      checkIn: validCheckIn,
      checkOut: validCheckOut,
      guestsCount: validGuests,
    };
  }
  if (cleanHash === 'my-stays') {
    return {
      section: 'my-stays',
      canonicalPath: validRefFromQuery ? `/my-stays/${validRefFromQuery}` : '/my-stays',
      bookingRef: validRefFromQuery,
    };
  }

  return {
    section: 'top',
    canonicalPath: '/',
    suiteId: validSuiteFromQuery,
    breakfastId: validBreakfastFromQuery,
    checkIn: validCheckIn,
    checkOut: validCheckOut,
    guestsCount: validGuests,
    bookingRef: validRefFromQuery,
  };
}

export function buildAvailabilityPath(options: {
  suiteId?: string;
  breakfastId?: string;
  checkIn?: string;
  checkOut?: string;
  guestsCount?: number;
}): string {
  const params = new URLSearchParams();
  if (options.suiteId && VALID_SUITE_IDS.has(options.suiteId)) {
    params.set('suite', options.suiteId);
  }
  if (options.checkIn && parseDateISO(options.checkIn)) {
    params.set('checkIn', options.checkIn);
  }
  if (options.checkOut && parseDateISO(options.checkOut)) {
    params.set('checkOut', options.checkOut);
  }
  if (options.breakfastId && VALID_BREAKFAST_IDS.has(options.breakfastId)) {
    params.set('breakfast', options.breakfastId);
  }
  if (options.guestsCount && options.guestsCount > 0) {
    params.set('guests', String(options.guestsCount));
  }
  const qs = params.toString();
  return qs ? `/availability?${qs}` : '/availability';
}

export function buildFolioPath(bookingRef: string): string {
  if (!isValidBookingRef(bookingRef)) return '/my-stays';
  return `/my-stays/${bookingRef.trim().toUpperCase()}`;
}

export function syncHeadMetadata(parsed: ParsedAppUrl): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  const baseTitle = 'Sattvika House — Night Stays & Pure Veg Kitchen';
  let title = baseTitle;
  let description =
    'Boutique courtyard hotel for quiet night stays and 100% pure vegetarian morning breakfasts, featuring a real-time room availability calendar and online booking payment.';

  if (parsed.section === 'suites') {
    const room = parsed.suiteId
      ? ROOM_CATEGORIES.find((r) => r.id === parsed.suiteId)
      : undefined;
    if (room) {
      title = `${room.name} | Sattvika House`;
      description = `${room.name} (${room.subtitle}). ${room.description}`;
    } else {
      title = 'Courtyard Suites & Night Stays | Sattvika House';
      description =
        'Explore ten quiet limestone courtyard suites paired with our 100% pure vegetarian morning kitchen.';
    }
  } else if (parsed.section === 'breakfast') {
    const plan = parsed.breakfastId
      ? BREAKFAST_PLANS.find((b) => b.id === parsed.breakfastId)
      : undefined;
    if (plan) {
      title = `${plan.name} | Sattvika House Pure Veg Kitchen`;
      description = `${plan.kitchenGuarantee}. ${plan.description}`;
    } else {
      title = '100% Pure Veg Breakfast Kitchen | Sattvika House';
      description =
        'Dedicated pure vegetarian morning breakfast table with Sattvic and strict no-onion, no-garlic Jain menus.';
    }
  } else if (parsed.section === 'availability') {
    title = 'Live Room Availability & Instant Booking | Sattvika House';
    description =
      'Check live night-by-night courtyard suite availability, select your pure veg breakfast plan, and confirm online.';
  } else if (parsed.section === 'my-stays') {
    title = parsed.bookingRef
      ? `Stay Folio ${parsed.bookingRef} | Sattvika House`
      : 'Manage Your Stay Folio | Sattvika House';
    description =
      'Retrieve your Sattvika House reservation folio, payment verification signature, or release reserved nights.';
  }

  document.title = title;

  const canonicalHref = `${window.location.origin}${parsed.canonicalPath}`;

  let canonicalEl = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonicalEl) {
    canonicalEl = document.createElement('link');
    canonicalEl.rel = 'canonical';
    document.head.appendChild(canonicalEl);
  }
  canonicalEl.href = canonicalHref;

  const updateMeta = (selector: string, content: string, attr?: { name?: string; property?: string }) => {
    let el = document.querySelector<HTMLMetaElement>(selector);
    if (!el && attr) {
      el = document.createElement('meta');
      if (attr.name) el.name = attr.name;
      if (attr.property) el.setAttribute('property', attr.property);
      document.head.appendChild(el);
    }
    if (el) {
      el.content = content;
    }
  };

  updateMeta('meta[name="description"]', description, { name: 'description' });
  updateMeta('meta[property="og:title"]', title, { property: 'og:title' });
  updateMeta('meta[property="og:description"]', description, { property: 'og:description' });
  updateMeta('meta[property="og:url"]', canonicalHref, { property: 'og:url' });
  updateMeta('meta[name="twitter:title"]', title, { name: 'twitter:title' });
  updateMeta('meta[name="twitter:description"]', description, { name: 'twitter:description' });
}
