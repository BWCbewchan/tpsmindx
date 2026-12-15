import pool from '@/lib/db';
import { callLmsApi } from '@/lib/lms-api';
import { loginFallbackLmsAccount } from '@/lib/lms-token-helper';
import { clientIpFromRequest, rateLimitOr429Async } from '@/lib/rate-limit-memory';
import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

type LmsCentreRow = {
  id: string;
  name?: string | null;
  shortName?: string | null;
  code?: string | null;
  address?: string | null;
  email?: string | null;
  isActive?: boolean | null;
};

type PublicCenterItem = {
  id: string;
  shortCode: string;
  name: string;
  address: string;
  mapUrl: string;
  mapQuery: string;
  mapSource: 'coordinates' | 'address' | 'name_fallback' | 'none';
  region: string;
  regionCode: '1' | '2' | '3' | '4' | '5' | '';
};

const CACHE_TTL_MS = 10 * 60 * 1000;
let cachedCenters: { items: PublicCenterItem[]; expiresAt: number } | null = null;
const geocodeCache = new Map<string, { lat: number; lng: number } | null>();

/** Verified coordinates for complexes where street geocoders only resolve the district. */
const VERIFIED_COORDINATES: Record<string, { lat: number; lng: number }> = {
  '223NX': { lat: 10.81845, lng: 106.704691 }, // MindX Technology School (Nguyễn Xí), Cầu Đỏ, Bình Thạnh
  'HN-ECP': { lat: 20.95374, lng: 105.93248 }, // Sky Oasis, KĐT Ecopark, Văn Giang, Hưng Yên
  'HCM-VHGP': { lat: 10.84112, lng: 106.83715 }, // Vinhomes Grand Park, Long Thạnh Mỹ, Thủ Đức
  'HN-VHSC': { lat: 21.00568, lng: 105.74195 }, // Vinhomes Smart City, Tây Mỗ, Nam Từ Liêm
  'HN-GL': { lat: 21.052032, lng: 105.778572 }, // KĐT Thành phố Giao Lưu, 234 Phạm Văn Đồng, Bắc Từ Liêm
  'OCEANPARK1': { lat: 20.99495, lng: 105.94362 }, // Hải Đăng 03, Vinhomes Ocean Park 1, Gia Lâm
};

/** Internal / test / non-campus entries to exclude from the public candidate form. */
const EXCLUDED_SHORT_CODES = new Set([
  'TEST',
  'TESTMAIL',
  'HOH',
  'K18-B2B',
  'CTPB',
  'CTPN',
  'HCM-ONLINE 3',
  'DART',
  // Legacy closed / duplicate DB rows (used only if falling back to DB)
  '1564367',
  '10TP',
  '176DC',
  'BD-TA',
  'HN-ONLINE',
]);

/** Verified addresses for active centres whose LMS address field is currently empty. */
const VERIFIED_FALLBACK_ADDRESSES: Record<string, string> = {
  DLLL: 'Tầng 3, Tòa nhà Viettel, Nam Đại Lộ Lê Lợi, Phường Hạc Thành, TP. Thanh Hóa, Thanh Hóa',
  '01TP': 'Tầng 2, Tòa nhà Viettel Vĩnh Phúc, Lô S1, Khu đô thị chùa Hà Tiên, Vĩnh Yên, Vĩnh Phúc',
  '01NVT': 'Số 1 Nguyễn Văn Trỗi, Đình Bảng, Từ Sơn, Bắc Ninh',
  '40LT1': 'Tầng 2, số 40 Lái Thiêu 1, Phường Lái Thiêu, Thuận An, Bình Dương',
  'HN-VHRS': 'Số 8, Shophouse Nguyệt Quế 25, Khu đô thị Vinhomes Riverside, Phúc Lợi, Long Biên, Hà Nội',
  'HCM-VHCP': 'SH_07, Park 1, Vinhomes Central Park, Bình Thạnh, TP HCM',
  'HCM-VHGP': 'Khu đô thị Vinhomes Grand Park, Phường Long Thạnh Mỹ, TP. Thủ Đức, TP HCM',
  'HN-VHSC': 'Khu đô thị Vinhomes Smart City, Phường Tây Mỗ, Quận Nam Từ Liêm, Hà Nội',
  'HN-ECP': 'Tầng 2, Tòa SP, Chung cư Sky Oasis, Khu đô thị Ecopark, Văn Giang, Hưng Yên',
  'HN-NGĐ': 'Biệt thự 2.10 Nguyễn Xuân Khoát, Khu Ngoại Giao Đoàn, Phường Xuân Đỉnh, Quận Bắc Từ Liêm, Hà Nội',
  'HN-CL': 'Số 224A ngõ 137 Cao Lỗ, Đông Anh, Hà Nội',
  'HN-GL': 'Biệt thự 93-94 KĐT Thành phố Giao Lưu, 234 Phạm Văn Đồng, Quận Bắc Từ Liêm, Hà Nội',
  'MN-HCM-CTLGV': '57-59 Đường số 3, KDC Cityland Park Hills, Phường 10, Quận Gò Vấp, TP HCM',
  '182NTMK': '182 Nguyễn Thị Minh Khai, TP. Bắc Giang, Bắc Giang',
  '169BĐ': 'Tầng 2, Tòa nhà Viettel Hải Dương, 169 Bạch Đằng, Phường Trần Phú, TP. Hải Dương, Hải Dương',
  '162VNG': '162 Võ Nguyên Giáp, TP. Nam Định, Nam Định',
  '106LD': 'Tầng 1, số 106 Lê Duẩn, TP. Bà Rịa, Bà Rịa - Vũng Tàu',
  '309LTK': '309 Lý Thường Kiệt, Phường Trần Lãm, TP. Thái Bình, Thái Bình',
  '45QL62': '45 Quốc lộ 62, Phường 2, TP. Tân An, Long An',
};

const GET_ACTIVE_LMS_CENTRES_QUERY = /* graphql */ `
  query GetPublicApplicationActiveCentres($pageIndex: Int!, $itemsPerPage: Int!) {
    centres(payload: {
      isActive_eq: true,
      pageIndex: $pageIndex,
      itemsPerPage: $itemsPerPage
    }) {
      pagination { total }
      data {
        id
        name
        shortName
        code
        address
        email
        isActive
      }
    }
  }
`;

function cleanText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function stripDiacritics(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function isExcludedCentre(name: string, shortCode: string, code: string, email: string): boolean {
  const upperShort = shortCode.toUpperCase();
  const upperCode = code.toUpperCase();
  if (EXCLUDED_SHORT_CODES.has(upperShort) || EXCLUDED_SHORT_CODES.has(upperCode)) {
    return true;
  }

  const normalized = stripDiacritics(`${name} ${shortCode} ${code} ${email}`);
  if (
    normalized.includes('testmail') ||
    normalized.includes('co so test') ||
    normalized.includes('ho-hotline') ||
    normalized.includes('k18-b2b') ||
    normalized.includes('online 3') ||
    normalized.includes('digital art')
  ) {
    return true;
  }

  return false;
}

function inferRegionInfo(
  name: string,
  shortCode: string,
  address: string,
  dbRegion?: string | null,
): { regionCode: PublicCenterItem['regionCode']; region: string } {
  const upperDbRegion = cleanText(dbRegion).toUpperCase();
  const normName = stripDiacritics(name);
  const normShort = stripDiacritics(shortCode);
  const normAddr = stripDiacritics(address);

  if (normName.includes('online') || normShort.includes('online') || upperDbRegion === 'ONLINE') {
    return { regionCode: '', region: 'Online' };
  }

  if (
    normName.startsWith('hcm') ||
    normName.startsWith('thu duc') ||
    normShort.startsWith('hcm-') ||
    normShort.startsWith('mn-hcm-') ||
    upperDbRegion.startsWith('HCM')
  ) {
    return { regionCode: '1', region: 'Hồ Chí Minh' };
  }

  if (
    normName.startsWith('hn ') ||
    normName.startsWith('hn-') ||
    normShort.startsWith('hn-') ||
    upperDbRegion.startsWith('HN')
  ) {
    return { regionCode: '2', region: 'Hà Nội' };
  }

  if (
    normName.includes('da nang') ||
    normName.includes('nghe an') ||
    normName.includes('thanh hoa') ||
    upperDbRegion === 'TỈNH TRUNG'
  ) {
    return { regionCode: '5', region: 'Tỉnh Trung' };
  }

  if (
    normName.includes('can tho') ||
    normName.includes('binh duong') ||
    normName.includes('di an') ||
    normName.includes('thuan an') ||
    normName.includes('thu dau mot') ||
    normName.includes('dong nai') ||
    normName.includes('vung tau') ||
    normName.includes('ba ria') ||
    normName.includes('tay ninh') ||
    normName.includes('long an') ||
    upperDbRegion === 'TỈNH NAM'
  ) {
    return { regionCode: '3', region: 'Tỉnh Nam' };
  }

  if (
    normName.includes('bac ninh') ||
    normName.includes('bac giang') ||
    normName.includes('tu son') ||
    normName.includes('hai phong') ||
    normName.includes('hai duong') ||
    normName.includes('quang ninh') ||
    normName.includes('phu tho') ||
    normName.includes('thai nguyen') ||
    normName.includes('vinh phuc') ||
    normName.includes('ninh binh') ||
    normName.includes('nam dinh') ||
    normName.includes('hung yen') ||
    normName.includes('thai binh') ||
    upperDbRegion === 'TỈNH BẮC'
  ) {
    return { regionCode: '4', region: 'Tỉnh Bắc' };
  }

  if (normAddr.includes('tp hcm') || normAddr.includes('ho chi minh') || normAddr.includes('thu duc')) {
    return { regionCode: '1', region: 'Hồ Chí Minh' };
  }
  if (normAddr.includes('ha noi')) {
    return { regionCode: '2', region: 'Hà Nội' };
  }

  return { regionCode: '', region: cleanText(dbRegion) || 'Khác' };
}

const REGION_SORT_ORDER: Record<string, number> = {
  '1': 1,
  '2': 2,
  '3': 3,
  '4': 4,
  '5': 5,
  '': 6,
};

function sortPublicCenters(items: PublicCenterItem[]): PublicCenterItem[] {
  return [...items].sort((a, b) => {
    const orderA = REGION_SORT_ORDER[a.regionCode] ?? 9;
    const orderB = REGION_SORT_ORDER[b.regionCode] ?? 9;
    if (orderA !== orderB) return orderA - orderB;
    return a.name.localeCompare(b.name, 'vi', { numeric: true });
  });
}

const PAIRED_PROVINCE_TARGETS: Record<string, string> = {
  'bac ninh - bac giang': 'Bắc Giang, Việt Nam',
  'hai phong - hai duong': 'Hải Dương, Việt Nam',
  'hung yen - thai binh': 'Thái Bình, Việt Nam',
  'ninh binh - nam dinh': 'Nam Định, Việt Nam',
  'vung tau - ba ria': 'Bà Rịa, Bà Rịa - Vũng Tàu, Việt Nam',
  'tay ninh - long an': 'Long An, Việt Nam',
};

function cleanAddressForGoogleMaps(address: string): string {
  let cleaned = address
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\bQ\.\s*BìnhTân\b/gi, 'Quận Bình Tân')
    .replace(/\bQ\.\s*Thủ Đức,\s*TP\.?\s*Thủ Đức\b/gi, 'Thủ Đức, TP Hồ Chí Minh')
    .replace(/\bTP\.?\s*HCM\b/gi, 'TP Hồ Chí Minh')
    .replace(/\s+/g, ' ')
    .trim();

  // Strip leading floor/unit/lot descriptors so Google Maps geocodes the street/building accurately
  cleaned = cleaned
    .replace(
      /^(?:(?:tầng|lầu|căn|lô(?:\s+thương\s+mại)?|sh_\d+|biệt\s+thự)\b[^,]*,\s*)+/i,
      '',
    )
    .replace(/^(?:khu\s+[a-z0-9]+,\s*)+/i, '')
    .replace(/^(?:tòa\s+sp,\s*)+/i, '')
    .replace(/^dự\s+án\s+[^,]+,\s*/i, '')
    .replace(/^số\s+8,\s*shophouse\s+/i, 'Shophouse ')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();

  const finalQuery = cleaned.length >= 10 ? cleaned : address.trim();
  return finalQuery.toLowerCase().includes('việt nam')
    ? finalQuery
    : `${finalQuery}, Việt Nam`;
}

function buildMapQueryInfo(params: {
  name: string;
  address: string;
  region: string;
  regionCode: PublicCenterItem['regionCode'];
}): { mapQuery: string; mapSource: PublicCenterItem['mapSource'] } {
  const { name, address, region, regionCode } = params;

  if (region === 'Online' || stripDiacritics(name).includes('online') || stripDiacritics(address) === 'hoc online') {
    return { mapQuery: '', mapSource: 'none' };
  }

  // Primary: use exact verified street + district + city address for pinpoint accuracy
  if (address) {
    return {
      mapQuery: cleanAddressForGoogleMaps(address),
      mapSource: 'address',
    };
  }

  // Fallback for any future centre missing an address
  const normalizedKey = stripDiacritics(name).replace(/\s*-\s*/g, ' - ');
  if (PAIRED_PROVINCE_TARGETS[normalizedKey]) {
    return { mapQuery: PAIRED_PROVINCE_TARGETS[normalizedKey], mapSource: 'name_fallback' };
  }

  if (/^HN\s*-\s*/i.test(name)) {
    const place = name.replace(/^HN\s*-\s*/i, '').trim();
    return { mapQuery: `${place}, Hà Nội, Việt Nam`, mapSource: 'name_fallback' };
  }

  if (/^HCM\s*-\s*/i.test(name)) {
    const place = name.replace(/^HCM\s*-\s*/i, '').trim();
    return { mapQuery: `${place}, TP Hồ Chí Minh, Việt Nam`, mapSource: 'name_fallback' };
  }

  if (/^Thủ Đức\s*-\s*/i.test(name)) {
    const place = name.replace(/^Thủ Đức\s*-\s*/i, '').trim();
    return { mapQuery: `${place}, Thủ Đức, TP Hồ Chí Minh, Việt Nam`, mapSource: 'name_fallback' };
  }

  const firstDash = name.indexOf(' - ');
  if (firstDash > 0) {
    const first = name.slice(0, firstDash).trim();
    const second = name.slice(firstDash + 3).trim();
    if (/\d/.test(second) || stripDiacritics(second).includes('dai lo') || stripDiacritics(second).includes('hung vuong')) {
      return { mapQuery: `${second}, ${first}, Việt Nam`, mapSource: 'name_fallback' };
    }
    return { mapQuery: `${first}, ${second}, Việt Nam`, mapSource: 'name_fallback' };
  }

  const cityHint =
    regionCode === '1'
      ? 'TP Hồ Chí Minh'
      : regionCode === '2'
        ? 'Hà Nội'
        : '';

  const fallbackParts = [name, cityHint, 'Việt Nam'].filter(Boolean);
  return { mapQuery: fallbackParts.join(', '), mapSource: 'name_fallback' };
}

async function fetchDbCenterMetadataMap() {
  const result = await pool.query(
    `SELECT
       id,
       full_name,
       display_name,
       short_code,
       region,
       COALESCE(full_address, address) AS address,
       COALESCE(map_url, map_link) AS map_url,
       latitude,
       longitude
     FROM centers
     WHERE COALESCE(status, 'Active') = 'Active'`,
  );

  const byShortCode = new Map<
    string,
    {
      id: number;
      fullName: string;
      region: string;
      address: string;
      mapUrl: string;
      latitude: number | null;
      longitude: number | null;
    }
  >();
  for (const row of result.rows) {
    const sc = cleanText(row.short_code).toUpperCase();
    if (!sc) continue;
    byShortCode.set(sc, {
      id: Number(row.id),
      fullName: cleanText(row.full_name || row.display_name),
      region: cleanText(row.region),
      address: cleanText(row.address),
      mapUrl: cleanText(row.map_url),
      latitude: row.latitude !== null && row.latitude !== undefined ? Number(row.latitude) : null,
      longitude: row.longitude !== null && row.longitude !== undefined ? Number(row.longitude) : null,
    });
  }
  return { rows: result.rows, byShortCode };
}

async function fetchLiveLmsActiveCenters(): Promise<LmsCentreRow[] | null> {
  try {
    const session = await loginFallbackLmsAccount();
    if (!session.token) return null;

    const authHeader = `Bearer ${session.token}`;
    const collected: LmsCentreRow[] = [];
    let pageIndex = 0;
    let total = Infinity;

    while (collected.length < total && pageIndex < 10) {
      const response = await callLmsApi<{
        data?: {
          centres?: {
            pagination?: { total?: number };
            data?: LmsCentreRow[];
          };
        };
      }>(
        {
          query: GET_ACTIVE_LMS_CENTRES_QUERY,
          operationName: 'GetPublicApplicationActiveCentres',
          variables: { pageIndex, itemsPerPage: 100 },
        },
        authHeader,
      );

      const page = response?.data?.centres;
      const rows = Array.isArray(page?.data) ? page.data : [];
      total = Number(page?.pagination?.total ?? rows.length);
      collected.push(...rows);
      if (rows.length === 0) break;
      pageIndex += 1;
    }

    return collected.length > 0 ? collected : null;
  } catch (error) {
    console.warn('[public/hr-candidate-application/centers] LMS fetch failed, falling back to DB:', error);
    return null;
  }
}

async function loadActiveCenters(): Promise<PublicCenterItem[]> {
  if (cachedCenters && Date.now() < cachedCenters.expiresAt) {
    return cachedCenters.items;
  }

  const [lmsRows, dbMeta] = await Promise.all([
    fetchLiveLmsActiveCenters(),
    fetchDbCenterMetadataMap(),
  ]);

  let items: PublicCenterItem[];

  if (lmsRows && lmsRows.length > 0) {
    const seen = new Set<string>();
    items = [];

    for (const row of lmsRows) {
      if (row.isActive === false) continue;

      const name = cleanText(row.name);
      const shortCode = cleanText(row.shortName || row.code);
      const code = cleanText(row.code);
      const email = cleanText(row.email);
      if (!name || isExcludedCentre(name, shortCode, code, email)) continue;

      const dedupeKey = (shortCode || name).toUpperCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);

      const dbMatch = shortCode ? dbMeta.byShortCode.get(shortCode.toUpperCase()) : undefined;
      const verifiedFallbackAddr = VERIFIED_FALLBACK_ADDRESSES[shortCode.toUpperCase()] || '';
      const lmsAddress = cleanText(row.address);
      const address = lmsAddress || verifiedFallbackAddr || '';
      const { regionCode, region } = inferRegionInfo(name, shortCode, address, dbMatch?.region);
      const { mapQuery, mapSource } = buildMapQueryInfo({
        name,
        address,
        region,
        regionCode,
      });

      items.push({
        id: row.id,
        shortCode,
        name,
        address,
        mapUrl: dbMatch?.mapUrl || '',
        mapQuery,
        mapSource,
        region,
        regionCode,
      });
    }
  } else {
    // Fallback to DB centers if LMS is temporarily unreachable
    items = [];
    for (const row of dbMeta.rows) {
      const name = cleanText(row.full_name || row.display_name);
      const shortCode = cleanText(row.short_code);
      if (!name || isExcludedCentre(name, shortCode, shortCode, '')) continue;

      const verifiedFallbackAddr = VERIFIED_FALLBACK_ADDRESSES[shortCode.toUpperCase()] || '';
      const address = verifiedFallbackAddr || cleanText(row.address);
      const { regionCode, region } = inferRegionInfo(name, shortCode, address, row.region);
      const { mapQuery, mapSource } = buildMapQueryInfo({
        name,
        address,
        region,
        regionCode,
      });

      items.push({
        id: String(row.id),
        shortCode,
        name,
        address,
        mapUrl: cleanText(row.map_url),
        mapQuery,
        mapSource,
        region,
        regionCode,
      });
    }
  }

  const sorted = sortPublicCenters(items);
  cachedCenters = { items: sorted, expiresAt: Date.now() + CACHE_TTL_MS };
  return sorted;
}

function simplifyQueryForGeocoder(rawQuery: string): string {
  return rawQuery
    .replace(
      /^(?:(?:tòa\s+nhà|toà\s+nhà|tòa|toà|tttm|chung\s+cư|shophouse|biệt\s+thự)\b[^,-]*(?:,\s*|\s*-\s*))+?/i,
      '',
    )
    .replace(/(?:^|,\s*)số\s+(?=\d)/gi, (match) => (match.startsWith(',') ? ', ' : ''))
    .replace(/\bđường\s+3\/2\b/gi, 'Đường Ba Tháng Hai')
    .replace(/,\s*(?:phường|p\.)\s*\d+\b/gi, '')
    .replace(/,\s*(?:quận|q\.)\s+(?!\d)/gi, ', ')
    .replace(/,\s*việt nam$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function geocodeViaArcGis(query: string): Promise<{ lat: number; lng: number; score: number } | null> {
  const url =
    'https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&countryCode=VNM&maxLocations=1&singleLine=' +
    encodeURIComponent(query);
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) return null;
  const data = (await response.json().catch(() => null)) as {
    candidates?: Array<{ score?: number; location?: { x?: number; y?: number } }>;
  } | null;
  const best = data?.candidates?.[0];
  if (
    !best?.location ||
    typeof best.location.y !== 'number' ||
    typeof best.location.x !== 'number'
  ) {
    return null;
  }
  return {
    lat: best.location.y,
    lng: best.location.x,
    score: Number(best.score ?? 0),
  };
}

function haversineKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

async function geocodeViaGoogleMaps(
  query: string,
): Promise<{ lat: number; lng: number; camAlt: number } | null> {
  const url =
    'https://maps.google.com/maps?hl=vi&q=' +
    encodeURIComponent(query) +
    '&z=16&output=embed';
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) return null;

  const html = await response.text();
  // Google Maps embed viewport tuple: [[[cameraAltitude, lng, lat], ...]]
  const viewMatch = html.match(
    /\[\[\[(\d+(?:\.\d+)?),(10\d\.\d+),(1\d\.\d+|2\d\.\d+)\]/,
  );
  if (!viewMatch) return null;

  const camAlt = Number(viewMatch[1]);
  const lng = Number(viewMatch[2]);
  const lat = Number(viewMatch[3]);
  if (!Number.isFinite(camAlt) || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return null;
  }

  return {
    lat: Number(lat.toFixed(6)),
    lng: Number(lng.toFixed(6)),
    camAlt,
  };
}

function simplifyForGoogleMapsRetry(rawQuery: string): string {
  return rawQuery
    .replace(
      /^(?:(?:tòa\s+nhà|toà\s+nhà|tòa|toà|tttm|chung\s+cư|shophouse|biệt\s+thự)\b[^,-]*(?:,\s*|\s*-\s*))+?/i,
      '',
    )
    .replace(/^(\d+)-\d+\s+/, '$1 ')
    .replace(/\bđường\s+(\d+)\b/gi, 'Đường số $1')
    .replace(/\bKDC\s+/gi, '')
    .replace(/\bP\.\s*/g, 'Phường ')
    .replace(/\bTP\.\s*(?!Hồ Chí Minh)/gi, '')
    .replace(/\bQuận\s+(?!\d)/gi, '')
    .replace(/,\s*việt nam$/i, '')
    .replace(/\s+,/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildMindxBusinessQuery(centerName: string, rawQuery: string): string {
  const strippedName = centerName
    .replace(/^(?:HCM|HN|Thủ Đức)\s*-\s*/i, '')
    .trim();
  if (!strippedName) return '';

  const addressTail = rawQuery
    .replace(/,\s*việt nam$/i, '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(-2)
    .join(', ');

  return addressTail
    ? `MindX ${strippedName}, ${addressTail}`
    : `MindX ${strippedName}, Việt Nam`;
}

async function resolveCenterCoordinates(
  rawQuery: string,
  shortCode?: string,
  centerName?: string,
): Promise<{ lat: number; lng: number } | null> {
  const normalizedCode = cleanText(shortCode).toUpperCase();
  if (normalizedCode && VERIFIED_COORDINATES[normalizedCode]) {
    return VERIFIED_COORDINATES[normalizedCode];
  }

  const normalizedQuery = cleanText(rawQuery);
  const normalizedName = cleanText(centerName);
  if (!normalizedQuery && !normalizedName) return null;

  const cacheKey = `${normalizedCode}::${normalizedName.toLowerCase()}::${normalizedQuery.toLowerCase()}`;
  if (geocodeCache.has(cacheKey)) {
    return geocodeCache.get(cacheKey) ?? null;
  }

  try {
    const mindxQuery = normalizedName
      ? buildMindxBusinessQuery(normalizedName, normalizedQuery)
      : '';

    const [addrHit, mindxHit] = await Promise.all([
      normalizedQuery ? geocodeViaGoogleMaps(normalizedQuery) : Promise.resolve(null),
      mindxQuery ? geocodeViaGoogleMaps(mindxQuery) : Promise.resolve(null),
    ]);

    let chosen: { lat: number; lng: number } | null = null;

    // 1. If the exact street/building address resolves to a single pinpoint hit on Google Maps (camAlt < 4500), trust it!
    if (addrHit && addrHit.camAlt < 4500) {
      chosen = { lat: addrHit.lat, lng: addrHit.lng };
    }
    // 2. Otherwise, if Google has a verified MindX Business pin (camAlt < 4500) close to the address (<= 2.5km), use it!
    else if (
      mindxHit &&
      mindxHit.camAlt < 4500 &&
      (!addrHit || addrHit.camAlt >= 50000 || haversineKm(mindxHit, addrHit) <= 2.5)
    ) {
      chosen = { lat: mindxHit.lat, lng: mindxHit.lng };
    }
    // 3. Retry Google Maps with a cleaned street query (without "P.", "TP.", house-number ranges, etc.)
    else if (normalizedQuery) {
      const retryQuery = simplifyForGoogleMapsRetry(normalizedQuery);
      const retryHit =
        retryQuery && retryQuery.toLowerCase() !== normalizedQuery.toLowerCase()
          ? await geocodeViaGoogleMaps(retryQuery)
          : null;

      if (retryHit && retryHit.camAlt < 4500) {
        chosen = { lat: retryHit.lat, lng: retryHit.lng };
      } else if (retryHit && retryHit.camAlt < 50000 && (!addrHit || retryHit.camAlt < addrHit.camAlt)) {
        chosen = { lat: retryHit.lat, lng: retryHit.lng };
      } else if (addrHit && addrHit.camAlt < 50000) {
        chosen = { lat: addrHit.lat, lng: addrHit.lng };
      } else {
        // 4. Last fallback: ArcGIS geocoder
        const simplified = simplifyQueryForGeocoder(normalizedQuery);
        const arcHit = await geocodeViaArcGis(simplified || normalizedQuery);
        if (arcHit && arcHit.score >= 70) {
          chosen = {
            lat: Number(arcHit.lat.toFixed(6)),
            lng: Number(arcHit.lng.toFixed(6)),
          };
        }
      }
    }

    geocodeCache.set(cacheKey, chosen);
    return chosen;
  } catch (error) {
    console.warn('[public/hr-candidate-application/centers] Geocode error:', error);
  }

  geocodeCache.set(cacheKey, null);
  return null;
}

export async function GET(request: NextRequest) {
  const limited = await rateLimitOr429Async(
    `public-candidate-centers:${clientIpFromRequest(request)}`,
    60,
    60_000,
  );
  if (limited) return limited;

  try {
    const geocodeQuery = request.nextUrl.searchParams.get('geocode');
    if (geocodeQuery !== null) {
      const shortCode = request.nextUrl.searchParams.get('shortCode') || '';
      const centerName = request.nextUrl.searchParams.get('name') || '';
      const coords = await resolveCenterCoordinates(geocodeQuery, shortCode, centerName);
      return NextResponse.json({
        success: true,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
      });
    }

    const centers = await loadActiveCenters();
    return NextResponse.json({
      success: true,
      centers,
    });
  } catch (error) {
    console.error('Public HR candidate centers error:', error);
    return NextResponse.json(
      { success: false, error: 'Không thể tải danh sách cơ sở.' },
      { status: 500 },
    );
  }
}
