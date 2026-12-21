export const GEN_REGION_OPTIONS = [
  { value: 'HCM', label: 'HCM', searchText: 'hcm ho chi minh' },
  { value: 'HN', label: 'HN', searchText: 'hn ha noi' },
  { value: 'TINH', label: 'Tỉnh', searchText: 'tinh tỉnh' },
] as const;

export type GenType = 'GEN' | typeof GEN_REGION_OPTIONS[number]['value'];

export interface ParsedGenName {
  type: GenType;
  number: number | null;
  canonicalName: string;
  displayLabel: string;
  dedupeKey: string;
}

function stripVietnameseDiacritics(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function normalizeGenNumberInput(raw: string | number | null | undefined): number | null {
  const str = String(raw ?? '').trim();
  if (!/^\d+$/.test(str)) return null;
  const num = Number.parseInt(str, 10);
  if (!Number.isSafeInteger(num) || num <= 0 || num > 999999) return null;
  return num;
}

export function buildGenName(type: GenType, rawNumber: string | number | null | undefined): string | null {
  const num = normalizeGenNumberInput(rawNumber);
  if (num === null) return null;
  return `${type === 'TINH' ? 'Tỉnh' : type} ${num}`;
}

export function parseGenName(raw: string | null | undefined): ParsedGenName {
  const trimmed = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return {
      type: 'GEN',
      number: null,
      canonicalName: '',
      displayLabel: '',
      dedupeKey: '',
    };
  }

  const asciiUpper = stripVietnameseDiacritics(trimmed).toUpperCase();

  // Case 1: Pure number (legacy sheet rows like "138") -> treat as GEN 138
  if (/^\d+$/.test(asciiUpper)) {
    const num = Number.parseInt(asciiUpper, 10);
    return {
      type: 'GEN',
      number: num,
      canonicalName: `GEN ${num}`,
      displayLabel: `GEN ${num}`,
      dedupeKey: `GEN:${num}`,
    };
  }

  // Case 2: Standard GEN <number> (e.g. "GEN 138", "gen138", "GEN-138")
  const genMatch = asciiUpper.match(/^GEN[\s\-_]*(\d+)$/);
  if (genMatch) {
    const num = Number.parseInt(genMatch[1], 10);
    return {
      type: 'GEN',
      number: num,
      canonicalName: `GEN ${num}`,
      displayLabel: `GEN ${num}`,
      dedupeKey: `GEN:${num}`,
    };
  }

  const regionalMatch = asciiUpper.match(/^(HCM|HN)[\s\-_]*(?:GEN[\s\-_]*)?(\d+)$/);
  if (regionalMatch) {
    const type = regionalMatch[1] as 'HCM' | 'HN';
    const num = Number.parseInt(regionalMatch[2], 10);
    const label = `${type} ${num}`;
    return { type, number: num, canonicalName: label, displayLabel: label, dedupeKey: `${type}:${num}` };
  }

  // Case 3: Standard Tỉnh <number> (e.g. "Tỉnh 12", "Tỉnh-22", "TINH 12", "tinh12")
  const tinhMatch = asciiUpper.match(/^TINH[\s\-_]*(\d+)$/);
  if (tinhMatch) {
    const num = Number.parseInt(tinhMatch[1], 10);
    return {
      type: 'TINH',
      number: num,
      canonicalName: `Tỉnh ${num}`,
      displayLabel: `Tỉnh ${num}`,
      dedupeKey: `TINH:${num}`,
    };
  }

  // Fallback: custom non-standard GEN/Tỉnh label
  const isTinhPrefix = /^TINH\b/.test(asciiUpper);
  const firstNumMatch = asciiUpper.match(/\d+/);
  const extractedNum = firstNumMatch ? Number.parseInt(firstNumMatch[0], 10) : null;

  return {
    type: isTinhPrefix ? 'TINH' : 'GEN',
    number: extractedNum,
    canonicalName: trimmed,
    displayLabel: trimmed,
    dedupeKey: `OTHER:${asciiUpper}`,
  };
}

export function formatGenDisplayLabel(raw: string | null | undefined): string {
  const parsed = parseGenName(raw);
  return parsed.displayLabel;
}

export function getGenDedupeKey(raw: string | null | undefined): string {
  return parseGenName(raw).dedupeKey;
}

export function getGenType(raw: string | null | undefined): GenType {
  return parseGenName(raw).type;
}

export function suggestNextGenNumber(existingNames: string[], type: GenType): number {
  const usedNumbers = new Set<number>();
  let maxNumber = 0;

  for (const name of existingNames) {
    const parsed = parseGenName(name);
    if (parsed.type === type && parsed.number !== null && parsed.number > 0) {
      usedNumbers.add(parsed.number);
      if (parsed.number > maxNumber) {
        maxNumber = parsed.number;
      }
    }
  }

  let next = maxNumber + 1;
  while (usedNumbers.has(next)) {
    next += 1;
  }
  return next;
}

export function hasHrOrSuperAdminRole(
  user: { role?: string | null; userRoles?: string[] | null } | null | undefined,
): boolean {
  if (!user) return false;
  const primaryRole = String(user.role || '').trim().toLowerCase();
  if (primaryRole === 'super_admin' || primaryRole === 'hr') {
    return true;
  }
  const roles = Array.isArray(user.userRoles) ? user.userRoles : [];
  return roles.some((role) => {
    const normalized = String(role || '').trim().toUpperCase();
    return normalized === 'HR' || normalized === 'SUPER_ADMIN';
  });
}

const REGION_SHORT_PREFIX: Record<string, string> = {
  '1': 'HCM',
  '2': 'HN',
  '3': 'Tỉnh Nam',
  '4': 'Tỉnh Bắc',
  '5': 'Tỉnh Trung',
};

const KNOWN_CAMPUS_PREFIX_PATTERNS: Array<{ regex: RegExp; normalized?: string }> = [
  { regex: /^(?:tp\.?\s*hcm|tphcm|hcm|ho\s*chi\s*minh)\s*[-–—:]\s*(.+)$/i, normalized: 'HCM' },
  { regex: /^(?:hn|ha\s*noi)\s*[-–—:]\s*(.+)$/i, normalized: 'HN' },
  { regex: /^(?:dn|da\s*nang)\s*[-–—:]\s*(.+)$/i, normalized: 'ĐN' },
  { regex: /^(?:hp|hai\s*phong)\s*[-–—:]\s*(.+)$/i, normalized: 'HP' },
  { regex: /^(?:ct|can\s*tho)\s*[-–—:]\s*(.+)$/i, normalized: 'CT' },
  { regex: /^(?:bd|binh\s*duong)\s*[-–—:]\s*(.+)$/i, normalized: 'BD' },
  { regex: /^(?:bh|bien\s*hoa)\s*[-–—:]\s*(.+)$/i, normalized: 'BH' },
  { regex: /^(?:vt|vung\s*tau|ba\s*ria)\s*[-–—:]\s*(.+)$/i },
  { regex: /^(?:nt|nha\s*trang)\s*[-–—:]\s*(.+)$/i, normalized: 'NT' },
  { regex: /^(?:qn|quang\s*ninh)\s*[-–—:]\s*(.+)$/i, normalized: 'QN' },
  { regex: /^(?:na|nghe\s*an)\s*[-–—:]\s*(.+)$/i, normalized: 'NA' },
  { regex: /^(?:th|thanh\s*hoa)\s*[-–—:]\s*(.+)$/i, normalized: 'TH' },
  { regex: /^tinh\s*nam\s*[-–—:]\s*(.+)$/i, normalized: 'Tỉnh Nam' },
  { regex: /^tinh\s*bac\s*[-–—:]\s*(.+)$/i, normalized: 'Tỉnh Bắc' },
  { regex: /^tinh\s*trung\s*[-–—:]\s*(.+)$/i, normalized: 'Tỉnh Trung' },
];

function inferPrefixFromAddress(addressPart: string): string {
  const normalized = stripVietnameseDiacritics(addressPart).toLowerCase();
  if (!normalized) return '';
  if (/(?:tp\.?\s*hcm|tphcm|ho\s*chi\s*minh)/.test(normalized)) return 'HCM';
  if (/ha\s*noi/.test(normalized)) return 'HN';
  if (/da\s*nang/.test(normalized)) return 'ĐN';
  if (/hai\s*phong/.test(normalized)) return 'HP';
  if (/can\s*tho/.test(normalized)) return 'CT';
  if (/binh\s*duong/.test(normalized)) return 'BD';
  if (/dong\s*nai|bien\s*hoa/.test(normalized)) return 'ĐNai';
  return '';
}

/**
 * Rút gọn tên cơ sở mong muốn khi hiển thị trên danh sách / GEN Planner
 * theo định dạng "<HCM/HN/...> - <Tên cơ sở>", bỏ phần địa chỉ chi tiết sau dấu "|".
 */
export function formatDesiredCampusDisplay(
  rawCampus: string | null | undefined,
  regionCode?: string | null,
): string {
  const trimmed = String(rawCampus ?? '').trim().replace(/\s+/g, ' ');
  if (!trimmed) return '';

  const pipeIdx = trimmed.indexOf('|');
  const campusName = (pipeIdx >= 0 ? trimmed.slice(0, pipeIdx) : trimmed).trim();
  const addressPart = pipeIdx >= 0 ? trimmed.slice(pipeIdx + 1).trim() : '';

  if (!campusName) return trimmed;

  const asciiCampus = stripVietnameseDiacritics(campusName);
  for (const entry of KNOWN_CAMPUS_PREFIX_PATTERNS) {
    if (entry.regex.test(asciiCampus)) {
      if (!entry.normalized) return campusName;
      const sepMatch = campusName.match(/^[^-–—:]+[-–—:]\s*(.+)$/);
      const rest = sepMatch?.[1]?.trim();
      return rest ? `${entry.normalized} - ${rest}` : campusName;
    }
  }

  const normalizedRegion = String(regionCode ?? '').trim();
  const prefix = REGION_SHORT_PREFIX[normalizedRegion] || inferPrefixFromAddress(addressPart);

  if (prefix) {
    return `${prefix} - ${campusName}`;
  }

  return campusName;
}

