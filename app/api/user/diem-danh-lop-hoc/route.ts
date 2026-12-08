import { requireBearerOrSessionCookie } from '@/lib/datasource-api-auth';
import { callLmsApiAllowPartial, type GraphQLRequest } from '@/lib/lms-api';
import { getOrRefreshLmsToken, applyRefreshedCookies, LmsTokenSession } from '@/lib/lms-token-helper';
import { NextRequest, NextResponse } from 'next/server';

const SESSION_COUNT = 14;
const ITEMS_PER_PAGE = 200;
const MAX_PAGES = 30;
const PAGE_READ_CONCURRENCY = 5;
const CLASS_SITE_READ_CONCURRENCY = 32;
const WRITE_TIMEOUT_MS = 12_000;
const ATTENDANCE_CLOSE_GRACE_MS = 30 * 60 * 1000;
const LMS_API_URL = process.env.LMS_API_URL || 'https://lms-api.mindx.edu.vn/';
const inFlightWrites = new Set<string>();
const LEADER_ROLE_CODES = new Set(['CL', 'AL', 'RL', 'TC', 'TE']);

const CLASS_ROLE_BY_ID: Record<string, { code: string; shortName: string; name: string }> = {
  '60cb67982e223b30e9a60f45': { code: 'JUDGE', shortName: 'Judge', name: 'Judge' },
  '5f0da6560f97e350313d70e9': { code: 'LEC', shortName: 'LEC', name: 'Lecturer' },
  '68771dba22a1df001226f0bf': { code: 'MENTOR', shortName: 'Mentor', name: 'Mentor' },
  '6362278adb534f76821be89e': { code: 'ST_18_PLUS', shortName: 'ST 18+', name: 'Super Teacher 18+' },
  '661f5728c74b9b0012de6857': { code: 'SUPPLY', shortName: 'Supply', name: 'Supply teacher' },
  '5f0feb1f4b95513f51219a9d': { code: 'TA', shortName: 'TA', name: 'Teacher Assisstant' },
};

const TEACHER_ASSIGNMENT_FIELDS = /* graphql */ `
  _id
  isActive
  teacher { id user fullName username code email imageUrl }
  role { id name shortName }
`;

const ATTENDANCE_CLASS_FIELDS = /* graphql */ `
  id
  name
  status
  startDate
  endDate
  numberOfSessions
  operationMethod { id name }
  operator { id email username displayName firstName middleName lastName }
  course { id name shortName courseLine { id name } }
  centre { id name shortName }
  teachers { ${TEACHER_ASSIGNMENT_FIELDS} }
  students {
    _id
    note
    activeInClass
    createdAt
    classSite { _id name }
    student {
      id
      fullName
      phoneNumber
      email
      gender
      imageUrl
      customer { fullName phoneNumber email facebook zalo }
    }
  }
  classSites {
    _id
    name
    operator { id email username displayName firstName middleName lastName }
    teachers { ${TEACHER_ASSIGNMENT_FIELDS} }
    classSiteSlots {
      classSlotId
      teachers { ${TEACHER_ASSIGNMENT_FIELDS} }
    }
  }
  slots {
    _id
    index
    date
    startTime
    endTime
    sessionHour
    summary
    homework
    teachers { ${TEACHER_ASSIGNMENT_FIELDS} }
    teacherAttendance {
      _id
      status
      note
      teacher { id user fullName username code email imageUrl }
    }
    studentAttendance {
      _id
      status
      comment
      sendCommentStatus
      commentByAreas {
        content
        grade
        commentAreaId
        type
        courseProcessFinalEvaluationTitle
      }
      student {
        id
        fullName
        phoneNumber
        email
        gender
        imageUrl
        customer { fullName phoneNumber email facebook zalo }
      }
    }
  }
`;

const GET_ATTENDANCE_CLASSES_QUERY = /* graphql */ `
  query GetAllClasses(
    $search: String,
    $statusIn: [String],
    $haveSlotFrom: Date,
    $haveSlotTo: Date,
    $pageIndex: Int,
    $itemsPerPage: Int
  ) {
    classes(payload: {
      filter_textSearch: $search,
      haveSlot_from: $haveSlotFrom,
      haveSlot_to: $haveSlotTo,
      status_in: $statusIn,
      pageIndex: $pageIndex,
      itemsPerPage: $itemsPerPage,
      orderBy: "startDate_desc"
    }) {
      pagination { total }
      data { ${ATTENDANCE_CLASS_FIELDS} }
    }
  }
`;

const GET_ATTENDANCE_CLASS_BY_ID_QUERY = /* graphql */ `
  query GetAttendanceClassById($id: ID!) {
    classesById(id: $id) { ${ATTENDANCE_CLASS_FIELDS} }
  }
`;

const FIND_PAGINATION_CLASS_SITE_QUERY = /* graphql */ `
query FindPaginationClassSite($classId: String!) {
  findPaginationClassSite(payload: {filter: {classId: $classId}}) {
    total
    data {
      _id
      name
      centre {
        id
        name
        __typename
      }
      createdAt
      lastModifiedAt
      operator {
        id
        username
        displayName
        __typename
      }
      operationMethodId
      studentIds
      teachers {
        _id
        teacher {
          id
          username
          fullName
          __typename
        }
        role {
          id
          name
          shortName
          description
          isActive
          __typename
        }
        isActive
        __typename
      }
      __typename
    }
    __typename
  }
}
`;

const UPDATE_SLOT_ATTENDANCE_MUTATION = /* graphql */ `
  mutation UpdateSlotAttendance($payload: SlotAttendanceCommand!) {
    classes {
      updateSlotAttendance(payload: $payload) { id }
    }
  }
`;

type LmsGraphqlError = {
  message?: unknown;
  path?: unknown;
};

function isLegacyClassRoleCastError(error: LmsGraphqlError): boolean {
  const message = String(error?.message || '');
  return message.includes('Cast to ObjectId failed for value "main"') &&
    message.includes('model "classRoles"');
}

function graphqlErrorMessage(errors: LmsGraphqlError[]): string {
  return errors
    .map((error) => String(error?.message || '').trim())
    .filter(Boolean)
    .join('; ');
}

async function callAttendanceRead<T>(request: GraphQLRequest, authHeader: string): Promise<T> {
  const result = await callLmsApiAllowPartial<T & {
    data?: unknown;
    errors?: LmsGraphqlError[];
  }>(request, authHeader);
  const errors = Array.isArray(result?.errors) ? result.errors : [];

  if (errors.length > 0) {
    const blockingErrors = errors.filter((error) => !isLegacyClassRoleCastError(error));
    if (blockingErrors.length > 0 || !result?.data) {
      throw new Error(`GraphQL error: ${graphqlErrorMessage(blockingErrors.length > 0 ? blockingErrors : errors)}`);
    }

    console.warn(
      `[diem-danh-lop-hoc] LMS returned ${errors.length} legacy classRoles/main error(s); using the available class data.`,
    );
  }

  return result;
}

function normalizeEmail(value: unknown): string {
  return String(value ?? '').trim().toLowerCase();
}

function normalizeStatus(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

function normalizeLookupText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function lookupTokensMatch(left: unknown, right: unknown): boolean {
  const a = normalizeLookupText(left);
  const b = normalizeLookupText(right);
  if (!a || !b) return false;
  if (a === b) return true;
  return a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a));
}

function classMatchesCentre(cls: any, centre: { full_name?: unknown; short_code?: unknown }): boolean {
  const classValues = [cls?.centre?.name, cls?.centre?.shortName, cls?.centre?.id];
  const allowedValues = [centre?.full_name, centre?.short_code];
  return classValues.some((classValue) =>
    allowedValues.some((allowedValue) => lookupTokensMatch(classValue, allowedValue)),
  );
}

function classMatchesCentreFilter(cls: any, centreFilter: string): boolean {
  if (!centreFilter) return true;
  return [cls?.centre?.name, cls?.centre?.shortName, cls?.centre?.id]
    .some((value) => lookupTokensMatch(value, centreFilter));
}

async function fetchClassSitesByClassId(
  classId: string,
  authHeader: string,
): Promise<any[]> {
  const normalizedClassId = String(classId || '').trim();
  if (!normalizedClassId) return [];

  try {
    const result = await callAttendanceRead<{
      data?: {
        findPaginationClassSite?: {
          total?: number;
          data?: any[];
        };
      };
    }>(
      {
        query: FIND_PAGINATION_CLASS_SITE_QUERY,
        operationName: 'FindPaginationClassSite',
        variables: { classId: normalizedClassId },
      },
      authHeader,
    );
    const data = result?.data?.findPaginationClassSite?.data;
    return Array.isArray(data) ? data : [];
  } catch (error) {
    console.warn(`[diem-danh-lop-hoc] Failed to fetch class sites for class ${normalizedClassId}:`, error);
    return [];
  }
}

async function fetchClassSitesMapForClasses(
  classIds: string[],
  authHeader: string,
): Promise<Map<string, any[]>> {
  const map = new Map<string, any[]>();
  const uniqueIds = Array.from(new Set(classIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return map;

  let nextIndex = 0;
  await Promise.all(Array.from({ length: Math.min(CLASS_SITE_READ_CONCURRENCY, uniqueIds.length) }, async () => {
    while (nextIndex < uniqueIds.length) {
      const id = uniqueIds[nextIndex++];
      map.set(id, await fetchClassSitesByClassId(id, authHeader));
    }
  }));

  return map;
}

function extractTeachersFromClassSites(sites: any[]): any[] {
  if (!Array.isArray(sites)) return [];
  const assignments: any[] = [];
  sites.forEach((site) => {
    const teachers: any[] = Array.isArray(site?.teachers) ? site.teachers : [];
    teachers.forEach((t) => {
      if (t && t.isActive !== false && t.teacher) {
        assignments.push(t);
      }
    });
  });
  return assignments;
}

function teacherAssignmentsForClass(cls: any, classSitesFromQuery?: any[]): any[] {
  const slots = Array.isArray(cls?.slots) ? cls.slots : [];
  const effectiveClassSites = Array.isArray(classSitesFromQuery) && classSitesFromQuery.length > 0
    ? classSitesFromQuery
    : (Array.isArray(cls?.classSites) ? cls.classSites : []);

  return [
    ...(cls?.teachers || []),
    ...slots.flatMap((slot: any) => slot?.teachers || []),
    ...slots.flatMap((slot: any) => slot?.teacherAttendance || []),
    ...effectiveClassSites.flatMap((classSite: any) => classSite?.teachers || []),
    ...effectiveClassSites.flatMap((classSite: any) =>
      (classSite?.classSiteSlots || []).flatMap((slot: any) => slot?.teachers || []),
    ),
  ];
}

function classMatchesTeacherFilter(cls: any, teacherFilter: string, classSitesFromQuery?: any[]): boolean {
  const target = normalizeLookupText(teacherFilter);
  if (!target) return true;

  return teacherAssignmentsForClass(cls, classSitesFromQuery).some((assignment: any) => {
    if (assignment?.isActive === false) return false;
    const teacher = assignment?.teacher || {};
    const exactValues = [teacher?.id, teacher?.user, teacher?.email, teacher?.code, teacher?.username];
    if (exactValues.some((value) => normalizeLookupText(value) === target)) return true;

    const searchable = normalizeLookupText([
      teacher?.fullName,
      teacher?.code,
      teacher?.username,
      teacher?.email,
    ].filter(Boolean).join(' '));
    return Boolean(searchable && searchable.includes(target));
  });
}

function normalizeRoleText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

function roleValues(assignment: any): string[] {
  return [
    assignment?.role?.shortName,
    assignment?.role?.name,
    assignment?.role?.code,
  ].map(normalizeRoleText);
}

function classRoleForAssignment(
  assignment: any,
): { id: string; code: string; shortName: string; name: string } {
  const roleId = String(assignment?.role?.id || assignment?.role?._id || '').trim();
  const rawShortName = String(assignment?.role?.shortName || '').trim();
  const rawName = String(assignment?.role?.name || '').trim();

  const values = roleValues(assignment);
  let code = '';

  if (values.some((role) => role === 'JUDGE' || role === 'BGK' || role.includes('GIAM KHAO'))) {
    code = 'JUDGE';
  } else if (values.some((role) => role === 'LEC' || role.includes('LECTURER') || role.includes('GIANG VIEN'))) {
    code = 'LEC';
  } else if (values.some((role) => role === 'SUPPLY' || role.includes('SUPPLY TEACHER') || role.includes('DAY THAY'))) {
    code = 'SUPPLY';
  } else if (values.some((role) => role === 'MENTOR' || role.includes('NGUOI HUONG DAN'))) {
    code = 'MENTOR';
  } else if (values.some((role) => role === 'ST 18+' || role.includes('SUPER TEACHER 18'))) {
    code = 'ST_18_PLUS';
  } else if (values.some((role) =>
    role === 'TA' ||
    role === 'TG' ||
    role === 'TUTOR' ||
    role.includes('TRO GIANG') ||
    role.includes('TEACHING ASSISTANT') ||
    role.includes('TEACHER ASSISSTANT') ||
    role.includes('ASSISTANT') ||
    role.includes('SUPPORTER')
  )) {
    code = 'TA';
  } else if (roleId && CLASS_ROLE_BY_ID[roleId]) {
    code = CLASS_ROLE_BY_ID[roleId].code;
  }

  // Lấy chính xác shortName và name từ LMS payload, chỉ fallback khi trường đó rỗng
  const shortName = rawShortName || (roleId && CLASS_ROLE_BY_ID[roleId]?.shortName) || rawName || code;
  const name = rawName || (roleId && CLASS_ROLE_BY_ID[roleId]?.name) || rawShortName || code;

  return {
    id: roleId,
    code,
    shortName,
    name,
  };
}

function teacherMatches(assignment: any, userEmail: string): boolean {
  if (assignment?.isActive === false) return false;

  const normalizedUserEmail = normalizeEmail(userEmail);
  const teacherEmail = normalizeEmail(assignment?.teacher?.email);
  if (teacherEmail && teacherEmail === normalizedUserEmail) return true;

  const username = String(assignment?.teacher?.username || '').trim().toLowerCase();
  if (username && normalizedUserEmail) {
    const userPrefix = normalizedUserEmail.split('@')[0];
    if (username === userPrefix || normalizedUserEmail === `${username}@mindx.edu.vn`) {
      return true;
    }
  }

  return false;
}

function hasMatchingTeacherAttendance(slot: any, userEmail: string): boolean {
  return (slot?.teacherAttendance || []).some((attendance: any) => {
    return teacherMatches(attendance, userEmail);
  });
}

function isJudgeAssignment(assignment: any, userEmail: string): boolean {
  if (!teacherMatches(assignment, userEmail)) return false;
  return classRoleForAssignment(assignment).code === 'JUDGE';
}

function sortedSlots(cls: any): any[] {
  return (cls?.slots || []).slice().sort(compareDateLike);
}

function teacherAccountFromAssignment(assignment: any) {
  const teacher = assignment?.teacher || {};
  const role = classRoleForAssignment(assignment);
  const fullName = String(teacher?.fullName || '').trim();
  const username = String(teacher?.username || '').trim();
  const email = String(teacher?.email || '').trim() || (username ? `${username}@mindx.edu.vn` : '');
  const code = String(teacher?.code || '').trim();
  const id = String(teacher?.id || '').trim();
  const directShortName = String(assignment?.role?.shortName || '').trim();
  const directName = String(assignment?.role?.name || '').trim();

  if (!fullName && !email && !username && !code && !id) return null;

  return {
    id,
    fullName: fullName || username || code || email,
    email,
    username,
    code,
    roleId: role.id,
    roleCode: role.code,
    roleShortName: directShortName || role.shortName || directName,
    roleName: directName || role.name || directShortName,
  };
}

function normalizeRole(role: string): string {
  const trimmed = String(role || '').trim();
  const upper = trimmed.toUpperCase();
  if (upper === 'SUPPLY' || upper === 'SUPPLY TEACHER' || upper.includes('SUPPLY')) return 'Supply';
  if (upper === 'JUDGE' || upper === 'BGK' || upper.includes('GIÁM KHẢO') || upper.includes('GIAM KHAO') || upper.includes('JUDGE')) return 'Judge';
  if (upper === 'LEC' || upper === 'LECTURER' || upper.includes('GIẢNG VIÊN') || upper.includes('GIANG VIEN')) return 'LEC';
  if (upper === 'TA' || upper === 'TEACHING ASSISTANT' || upper.includes('TRỢ GIẢNG') || upper.includes('TRO GIANG')) return 'TA';
  if (upper === 'CM' || upper === 'CLASS MANAGEMENT' || upper.includes('QUẢN LÝ')) return 'CM';
  if (upper === 'OPERATOR' || upper.includes('VẬN HÀNH') || upper.includes('VAN HANH')) return 'Operator';
  return trimmed;
}

function uniqueTeacherAccounts(assignments: any[]) {
  const map = new Map<string, {
    id: string;
    fullName: string;
    email: string;
    username: string;
    code: string;
    roleId: string;
    roleCode: string;
    roleShortName: string;
    roleName: string;
    roleShortNames?: string[];
  }>();

  assignments.forEach((assignment) => {
    if (assignment?.isActive === false) return;
    const account = teacherAccountFromAssignment(assignment);
    if (!account) return;
    const key = account.id || account.username || account.email || account.code || account.fullName;
    if (!key) return;

    const chosenRole = account.roleShortName || account.roleName;
    const normalizedChosen = chosenRole ? normalizeRole(chosenRole) : '';

    const existing = map.get(key);
    if (!existing) {
      const initialRoles = normalizedChosen ? [normalizedChosen] : [];
      map.set(key, {
        ...account,
        roleShortName: normalizedChosen,
        roleName: normalizedChosen,
        roleShortNames: initialRoles,
      });
    } else {
      if (!existing.roleShortNames) {
        existing.roleShortNames = (existing.roleShortName || existing.roleName)
          ? (existing.roleShortName || existing.roleName).split(',').map((s) => normalizeRole(s))
          : [];
      }
      if (normalizedChosen && !existing.roleShortNames.includes(normalizedChosen)) {
        existing.roleShortNames.push(normalizedChosen);
        existing.roleShortName = existing.roleShortNames.join(', ');
        existing.roleName = existing.roleShortNames.join(', ');
      }
      if ((!existing.fullName || existing.fullName === existing.username) && account.fullName) {
        existing.fullName = account.fullName;
      }
      if (!existing.email && account.email) {
        existing.email = account.email;
      }
      if (!existing.username && account.username) {
        existing.username = account.username;
      }
      if (!existing.id && account.id) {
        existing.id = account.id;
      }
    }
  });

  return Array.from(map.values());
}

function teacherDisplayName(
  account: { fullName: string; username: string; email: string; code: string },
): string {
  return account.fullName || account.username || account.email || account.code;
}

function userRolesForClass(cls: any, userEmail: string, classSitesFromQuery?: any[]): string[] {
  const roles = new Set<string>();
  const slots = sortedSlots(cls);
  const session14 = slots[SESSION_COUNT - 1];
  const queryClassSites = Array.isArray(classSitesFromQuery) && classSitesFromQuery.length > 0
    ? classSitesFromQuery
    : (cls?.classSites || []);
  const classSiteAssignments = queryClassSites.flatMap((classSite: any) =>
    classSite?.teachers || [],
  );
  const classSiteSlotAssignments = queryClassSites.flatMap((classSite: any) =>
    (classSite?.classSiteSlots || []).flatMap((slot: any) => slot?.teachers || []),
  );
  const assignments = [
    ...(cls?.teachers || []),
    ...slots.flatMap((slot: any) => slot?.teachers || []),
    ...classSiteAssignments,
    ...classSiteSlotAssignments,
  ];
  const matchingAssignments = assignments.filter((teacher: any) => teacherMatches(teacher, userEmail));
  const hasAttendedSlot = slots.some((slot: any) => hasMatchingTeacherAttendance(slot, userEmail));

  matchingAssignments.forEach((assignment: any) => {
    const roleCode = classRoleForAssignment(assignment).code;
    if (roleCode) roles.add(roleCode);
  });

  const session14Id = String(session14?._id || '');
  const session14SiteAssignments = queryClassSites.flatMap((classSite: any) =>
    (classSite?.classSiteSlots || [])
      .filter((slot: any) => String(slot?.classSlotId || '') === session14Id)
      .flatMap((slot: any) => slot?.teachers || []),
  );
  const session14Assignments = [
    ...(session14?.teachers || []),
    ...session14SiteAssignments,
  ];
  if (session14Assignments.some((teacher: any) => isJudgeAssignment(teacher, userEmail))) {
    roles.add('JUDGE_SESSION_14');
  }

  if (matchingAssignments.length > 0 && roles.size === 0) {
    roles.add('ASSIGNED_TEACHER');
  }

  if (hasAttendedSlot) {
    roles.add('TEACHER_ATTENDANCE');
  }

  return Array.from(roles);
}

function hasTeacherAccessToClass(cls: any, userEmail: string, classSitesFromQuery?: any[]): boolean {
  const email = normalizeEmail(userEmail);
  return Boolean(email) && userRolesForClass(cls, email, classSitesFromQuery).length > 0;
}

function dateInputToIso(value: string | null, endOfDay: boolean): string | undefined {
  if (!value) return undefined;
  return new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}+07:00`).toISOString();
}

function toDateKey(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const date = new Date(text);
  if (Number.isNaN(date.getTime())) return text.split('T')[0] || text;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

function compareDateLike(a: any, b: any): number {
  return (
    new Date(a?.date || a?.startTime || 0).getTime() -
    new Date(b?.date || b?.startTime || 0).getTime()
  );
}

function slotTimestamp(slot: any): number | null {
  const time = new Date(slot?.startTime || slot?.date || 0).getTime();
  return Number.isFinite(time) && time > 0 ? time : null;
}

function slotEndTimestamp(slot: any): number | null {
  const explicitEnd = new Date(slot?.endTime || 0).getTime();
  if (Number.isFinite(explicitEnd) && explicitEnd > 0) return explicitEnd;

  const startTime = slotTimestamp(slot);
  if (startTime === null) return null;
  const sessionHours = Number(slot?.sessionHour);
  const durationHours = Number.isFinite(sessionHours) && sessionHours > 0 ? sessionHours : 2;
  return startTime + durationHours * 60 * 60 * 1000;
}

function attendanceWindowForSlot(slot: any): { startTime: number | null; closeTime: number | null } {
  const startTime = slotTimestamp(slot);
  const endTime = slotEndTimestamp(slot);
  return {
    startTime,
    closeTime: endTime === null ? null : endTime + ATTENDANCE_CLOSE_GRACE_MS,
  };
}

function progressSessionForClass(cls: any, slots: any[]): { progressSession: number; progressTotal: number } {
  const progressTotal = Number(cls?.numberOfSessions || SESSION_COUNT) || SESSION_COUNT;
  const datedSlots = slots
    .map((slot) => ({ slot, time: slotTimestamp(slot) }))
    .filter((entry): entry is { slot: any; time: number } => entry.time !== null)
    .sort((a, b) => a.time - b.time);

  if (datedSlots.length === 0) {
    return { progressSession: 0, progressTotal };
  }

  const status = normalizeStatus(cls?.status);
  if (status === 'FINISHED') {
    return {
      progressSession: Math.min(progressTotal, datedSlots.length || progressTotal),
      progressTotal,
    };
  }

  const now = Date.now();
  const startedSessionCount = datedSlots.filter((entry) => entry.time <= now).length;

  return {
    progressSession: Math.min(progressTotal, startedSessionCount),
    progressTotal,
  };
}

function mapStudent(studentRow: any) {
  const student = studentRow?.student || {};
  return {
    id: String(student.id || studentRow?._id || ''),
    fullName: String(student.fullName || '').trim() || 'Học viên',
    phoneNumber: student.phoneNumber || null,
    email: student.email || null,
    gender: student.gender || null,
    customer: student.customer || null,
    imageUrl: student.imageUrl || null,
    activeInClass: studentRow?.activeInClass !== false,
    classSiteId: String(studentRow?.classSite?._id || ''),
    classSiteName: String(studentRow?.classSite?.name || ''),
  };
}

function mapAttendance(attendance: any) {
  const student = attendance?.student || {};
  return {
    id: attendance?._id || null,
    status: normalizeStatus(attendance?.status) || 'NOT_RECORDED',
    comment: attendance?.comment || '',
    sendCommentStatus: attendance?.sendCommentStatus || null,
    commentByAreas: Array.isArray(attendance?.commentByAreas) ? attendance.commentByAreas : [],
    student: {
      id: String(student.id || ''),
      fullName: student.fullName || '',
      phoneNumber: student.phoneNumber || null,
      email: student.email || null,
      gender: student.gender || null,
      imageUrl: student.imageUrl || null,
      customer: student.customer || null,
    },
  };
}

function mapSlot(slot: any, index: number, studentsCount: number) {
  const attendances = Array.isArray(slot?.studentAttendance)
    ? slot.studentAttendance.map(mapAttendance)
    : [];
  const recordedCount = attendances.filter(
    (attendance: { status: string }) => attendance.status && attendance.status !== 'NOT_RECORDED',
  ).length;

  return {
    id: String(slot?._id || `session-${index + 1}`),
    sessionNumber: index + 1,
    date: slot?.date || slot?.startTime || null,
    dateKey: toDateKey(slot?.date || slot?.startTime),
    startTime: slot?.startTime || null,
    endTime: slot?.endTime || null,
    sessionHour: slot?.sessionHour ?? null,
    summary: slot?.summary || '',
    homework: slot?.homework || '',
    teacherAttendance: Array.isArray(slot?.teacherAttendance) ? slot.teacherAttendance : [],
    teachers: uniqueTeacherAccounts([
      ...(slot?.teachers || []),
      ...(slot?.teacherAttendance || []),
    ]),
    studentAttendance: attendances,
    recordedCount,
    studentsCount,
  };
}

function mapClass(
  cls: any,
  userEmail: string,
  isSuperAdmin = false,
  hasScopedManagerAccess = false,
  classSitesFromQuery?: any[],
) {
  const students = (cls?.students || [])
    .filter((row: any) => row?.activeInClass !== false)
    .map(mapStudent)
    .filter((student: { id: string }) => Boolean(student.id))
    .sort((a: { fullName: string }, b: { fullName: string }) =>
      a.fullName.localeCompare(b.fullName, 'vi'),
    );

  const rawSortedSlots = sortedSlots(cls);
  const rawClassSites = Array.isArray(cls?.classSites) ? cls.classSites : [];
  const querySites = Array.isArray(classSitesFromQuery) && classSitesFromQuery.length > 0
    ? classSitesFromQuery
    : [];

  const effectiveClassSites = querySites.length > 0
    ? querySites.map((site: any) => {
        const existing = rawClassSites.find(
          (raw: any) => String(raw?._id || '') === String(site?._id || ''),
        );
        return {
          ...site,
          classSiteSlots: existing?.classSiteSlots || [],
        };
      })
    : rawClassSites;

  const siteTeacherAssignments = extractTeachersFromClassSites(effectiveClassSites);
  const rawClassSiteTeachers = rawClassSites.flatMap((classSite: any) => classSite?.teachers || []);
  const rawClassSiteSlotTeachers = effectiveClassSites.flatMap((classSite: any) =>
    (classSite?.classSiteSlots || []).flatMap((slot: any) => slot?.teachers || []),
  );
  const classSiteTeachersBySlot = new Map<string, any[]>();
  effectiveClassSites.forEach((classSite: any) => {
    (classSite?.classSiteSlots || []).forEach((classSiteSlot: any) => {
      const slotId = String(classSiteSlot?.classSlotId || '');
      if (!slotId) return;
      classSiteTeachersBySlot.set(slotId, [
        ...(classSiteTeachersBySlot.get(slotId) || []),
        ...(classSiteSlot?.teachers || []),
      ]);
    });
  });
  const rawSlotTeacherAssignments = rawSortedSlots.flatMap((slot: any) => slot?.teachers || []);
  const rawSlotTeacherAttendance = rawSortedSlots.flatMap((slot: any) => slot?.teacherAttendance || []);
  const allRawTeacherAssignments = [
    ...siteTeacherAssignments,
    ...(cls?.teachers || []),
    ...rawSlotTeacherAssignments,
    ...rawClassSiteTeachers,
    ...rawClassSiteSlotTeachers,
  ];
  const { progressSession, progressTotal } = progressSessionForClass(cls, rawSortedSlots);
  const numberOfSessions = Number(cls?.numberOfSessions || rawSortedSlots.length || SESSION_COUNT) || SESSION_COUNT;
  const slots = rawSortedSlots
    .slice(0, numberOfSessions)
    .map((slot: any, index: number) => mapSlot({
      ...slot,
      teachers: [
        ...(slot?.teachers || []),
        ...(classSiteTeachersBySlot.get(String(slot?._id || '')) || []),
      ],
    }, index, students.length));

  const classTeachers = uniqueTeacherAccounts([
    ...siteTeacherAssignments,
    ...(cls?.teachers || []),
  ]);
  const slotTeachers = uniqueTeacherAccounts([
    ...rawSlotTeacherAssignments,
    ...rawSlotTeacherAttendance,
  ]);
  const allTeachers = uniqueTeacherAccounts([
    ...siteTeacherAssignments,
    ...allRawTeacherAssignments,
    ...rawSlotTeacherAttendance,
  ]);

  const lecTeachers = allRawTeacherAssignments
    .filter((teacher: any) => teacher?.isActive !== false)
    .filter((teacher: any) => {
      const role = classRoleForAssignment(teacher);
      return role.code === 'LEC' || role.shortName.toUpperCase() === 'LEC';
    })
    .map((teacher: any) => teacherDisplayName(teacherAccountFromAssignment(teacher) || {
      fullName: '',
      username: '',
      email: '',
      code: '',
    }))
    .filter(Boolean);

  const operator = cls?.operator || effectiveClassSites[0]?.operator || {};
  const operatorName = String(operator?.displayName || '').trim() || [
    operator?.firstName,
    operator?.middleName,
    operator?.lastName,
  ]
    .filter(Boolean)
    .join(' ')
    .trim() || operator?.username || '';

  return {
    id: String(cls?.id || ''),
    name: String(cls?.name || '').trim() || 'Lớp học',
    status: normalizeStatus(cls?.status) || 'UNKNOWN',
    startDate: cls?.startDate || null,
    endDate: cls?.endDate || null,
    sessionCount: numberOfSessions,
    numberOfSessions,
    progressSession,
    progressTotal,
    operationMethodName: cls?.operationMethod?.name || '',
    operatorName,
    centreId: cls?.centre?.id || null,
    courseId: cls?.course?.id || null,
    courseName: cls?.course?.name || '',
    courseShortName: cls?.course?.shortName || '',
    courseLineName: cls?.course?.courseLine?.name || '',
    centreName: cls?.centre?.name || '',
    centreShortName: cls?.centre?.shortName || cls?.centre?.name || '',
    classSites: effectiveClassSites
      .map((classSite: any) => ({
        id: String(classSite?._id || ''),
        name: String(classSite?.name || '').trim() || 'Default',
        slotTeacherIds: Object.fromEntries(
          (classSite?.classSiteSlots || []).map((classSiteSlot: any) => [
            String(classSiteSlot?.classSlotId || ''),
            uniqueAssignments(classSiteSlot?.teachers || [])
              .map((assignment) => String(assignment?.teacher?.id || ''))
              .filter(Boolean),
          ]).filter(([slotId]: [string, string[]]) => Boolean(slotId)),
        ),
      }))
      .filter((classSite: { id: string }) => Boolean(classSite.id)),
    classTeachers,
    slotTeachers,
    allTeachers,
    allTeacherNames: allTeachers.map(teacherDisplayName).filter(Boolean),
    lecTeachers: Array.from(new Set(lecTeachers)),
    accessRoles: isSuperAdmin
      ? Array.from(new Set(['MANAGER', 'SUPER_ADMIN', ...userRolesForClass(cls, userEmail, effectiveClassSites)]))
      : hasScopedManagerAccess
        ? Array.from(new Set(['MANAGER', ...userRolesForClass(cls, userEmail, effectiveClassSites)]))
        : userRolesForClass(cls, userEmail, effectiveClassSites),
    students,
    slots,
  };
}

function getClassRecencyScore(cls: any, todayMs: number): number {
  const slotDates: number[] = [];
  if (Array.isArray(cls.slots)) {
    for (const slot of cls.slots) {
      if (slot.isPlaceholder) continue;
      const rawDate = slot.date || slot.startTime;
      if (rawDate) {
        const d = new Date(rawDate);
        if (!isNaN(d.getTime())) {
          slotDates.push(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime());
        }
      }
    }
  }

  if (slotDates.length === 0) {
    if (cls.startDate) {
      const d = new Date(cls.startDate);
      if (!isNaN(d.getTime())) {
        slotDates.push(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime());
      }
    }
    if (cls.endDate) {
      const d = new Date(cls.endDate);
      if (!isNaN(d.getTime())) {
        slotDates.push(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime());
      }
    }
  }

  if (slotDates.length === 0) {
    return 999999999;
  }

  const oneDayMs = 24 * 60 * 60 * 1000;

  // 1. Kiểm tra nếu có slot đúng hôm nay (chênh lệch < 12h so với 00:00 hôm nay)
  const hasToday = slotDates.some((time) => Math.abs(time - todayMs) < 12 * 60 * 60 * 1000);
  if (hasToday) {
    return 0; // Ưu tiên cao nhất
  }

  // 2. Tìm slot tương lai gần nhất (>= todayMs)
  const futureSlots = slotDates.filter((time) => time >= todayMs).sort((a, b) => a - b);
  const nextFutureSlot = futureSlots.length > 0 ? futureSlots[0] : null;

  // 3. Tìm slot quá khứ gần nhất (< todayMs)
  const pastSlots = slotDates.filter((time) => time < todayMs).sort((a, b) => b - a);
  const lastPastSlot = pastSlots.length > 0 ? pastSlots[0] : null;

  if (nextFutureSlot !== null && lastPastSlot !== null) {
    const futureDiffDays = (nextFutureSlot - todayMs) / oneDayMs;
    const pastDiffDays = (todayMs - lastPastSlot) / oneDayMs;
    if (futureDiffDays <= pastDiffDays) {
      return futureDiffDays;
    } else {
      return pastDiffDays + 0.05;
    }
  } else if (nextFutureSlot !== null) {
    return (nextFutureSlot - todayMs) / oneDayMs;
  } else if (lastPastSlot !== null) {
    return (todayMs - lastPastSlot) / oneDayMs + 0.05;
  }

  return 999999999;
}

function compareClassesByRecency(a: any, b: any, todayMs: number): number {
  const scoreA = getClassRecencyScore(a, todayMs);
  const scoreB = getClassRecencyScore(b, todayMs);

  if (Math.abs(scoreA - scoreB) > 0.001) {
    return scoreA - scoreB;
  }

  if (a.status === 'RUNNING' && b.status !== 'RUNNING') return -1;
  if (b.status === 'RUNNING' && a.status !== 'RUNNING') return 1;

  return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
}

type SubmittedAttendance = {
  personId: string;
  status: string;
  note?: string;
};

type SaveAttendanceBody = {
  classId?: unknown;
  classSiteId?: unknown;
  slotId?: unknown;
  expectedStartTime?: unknown;
  students?: unknown;
  teachers?: unknown;
};

class LmsRequestError extends Error {
  constructor(
    message: string,
    readonly status = 502,
    readonly ambiguous = false,
  ) {
    super(message);
    this.name = 'LmsRequestError';
  }
}

function safeIdentifier(value: unknown): string {
  const text = String(value ?? '').trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(text) ? text : '';
}

function parseSubmittedAttendance(value: unknown): SubmittedAttendance[] | null {
  if (!Array.isArray(value) || value.length > 200) return null;

  const parsed: SubmittedAttendance[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    const personId = safeIdentifier(row.personId);
    const status = normalizeStatus(row.status);
    const note = String(row.note ?? '').trim().slice(0, 1_000);
    if (!personId || !['PRESENT', 'LATE', 'EXCUSED', 'ABSENT'].includes(status) || seen.has(personId)) {
      return null;
    }
    seen.add(personId);
    parsed.push({ personId, status, ...(note ? { note } : {}) });
  }
  return parsed;
}

function toLmsAttendanceStatus(status: string): string {
  if (status === 'PRESENT') return 'ATTENDED';
  if (status === 'LATE') return 'LATE_ARRIVED';
  if (status === 'EXCUSED') return 'ABSENT_WITH_NOTICE';
  return 'ABSENT';
}

function sameInstant(a: unknown, b: unknown): boolean {
  if (!a || !b) return true;
  const left = new Date(String(a)).getTime();
  const right = new Date(String(b)).getTime();
  return Number.isFinite(left) && Number.isFinite(right) && Math.abs(left - right) < 1_000;
}

function uniqueAssignments(assignments: any[]): any[] {
  const seen = new Set<string>();
  return assignments.filter((assignment) => {
    if (assignment?.isActive === false) return false;
    const id = String(assignment?.teacher?.id || '');
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}

function assignmentsForSlot(cls: any, classSite: any, slot: any): any[] {
  const classSiteSlot = (classSite?.classSiteSlots || []).find(
    (item: any) => String(item?.classSlotId || '') === String(slot?._id || ''),
  );
  if (classSiteSlot) return uniqueAssignments(classSiteSlot?.teachers || []);
  return uniqueAssignments(slot?.teachers || []);
}

function studentsForClassSite(cls: any, classSiteId: string): any[] {
  const classSiteCount = Array.isArray(cls?.classSites) ? cls.classSites.length : 0;
  return (cls?.students || []).filter((row: any) => {
    if (row?.activeInClass === false) return false;
    const rowClassSiteId = String(row?.classSite?._id || '');
    return rowClassSiteId === classSiteId || (!rowClassSiteId && classSiteCount <= 1);
  });
}

function attendanceMatches(
  cls: any,
  slotId: string,
  students: SubmittedAttendance[],
  teachers: SubmittedAttendance[],
): boolean {
  const slot = (cls?.slots || []).find((item: any) => String(item?._id || '') === slotId);
  if (!slot) return false;

  const studentStatuses = new Map(
    (slot?.studentAttendance || []).map((row: any) => [
      String(row?.student?.id || ''),
      normalizeStatus(row?.status),
    ]),
  );
  const teacherStatuses = new Map(
    (slot?.teacherAttendance || []).map((row: any) => [
      String(row?.teacher?.id || ''),
      normalizeStatus(row?.status),
    ]),
  );

  return students.every(
    (row) => studentStatuses.get(row.personId) === toLmsAttendanceStatus(row.status),
  ) && teachers.every(
    (row) => teacherStatuses.get(row.personId) === toLmsAttendanceStatus(row.status),
  );
}

async function callLmsOnce<T>(
  request: { query: string; variables?: Record<string, unknown>; operationName?: string },
  authHeader: string,
  timeoutMs = WRITE_TIMEOUT_MS,
  options: { allowLegacyClassRoleErrors?: boolean } = {},
): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(LMS_API_URL, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
        'X-API-KEY': process.env.LMS_API_KEY || '',
      },
      body: JSON.stringify(request),
      cache: 'no-store',
    });
    const result = await response.json().catch(() => null) as {
      data?: unknown;
      errors?: Array<{ message?: string }>;
    } | null;

    if (!response.ok) {
      throw new LmsRequestError(
        response.status === 429
          ? 'LMS đang giới hạn tần suất. TPS chưa gửi lại để tránh ghi trùng.'
          : `LMS từ chối yêu cầu lưu (HTTP ${response.status}).`,
        response.status === 429 ? 429 : 502,
      );
    }
    if (!result) throw new LmsRequestError('LMS trả về dữ liệu không hợp lệ.');
    if (result.errors?.length) {
      const canUsePartialData = Boolean(
        options.allowLegacyClassRoleErrors &&
        result.data &&
        result.errors.every(isLegacyClassRoleCastError),
      );
      if (!canUsePartialData) {
        const message = result.errors.map((error) => error.message).filter(Boolean).join('; ');
        throw new LmsRequestError(message || 'LMS không chấp nhận dữ liệu điểm danh.');
      }

      console.warn(
        `[diem-danh-lop-hoc] LMS returned ${result.errors.length} legacy classRoles/main error(s) while verifying attendance; using the available class data.`,
      );
    }
    return result as T;
  } catch (error: unknown) {
    if (error instanceof LmsRequestError) throw error;
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    throw new LmsRequestError(
      isTimeout
        ? 'LMS phản hồi quá thời gian. TPS không tự gửi lại để tránh ghi trùng.'
        : 'Mất kết nối khi ghi LMS. TPS không tự gửi lại để tránh ghi trùng.',
      502,
      true,
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchAttendanceClassById(classId: string, authHeader: string): Promise<any> {
  const result = await callLmsOnce<any>({
    query: GET_ATTENDANCE_CLASS_BY_ID_QUERY,
    operationName: 'GetAttendanceClassById',
    variables: { id: classId },
  }, authHeader, WRITE_TIMEOUT_MS, { allowLegacyClassRoleErrors: true });
  return result?.data?.classesById || null;
}

export async function GET(request: NextRequest) {
  const auth = await requireBearerOrSessionCookie(request);
  if (!auth.ok) return auth.response;

  const isSuperAdmin = auth.privileged || auth.resolvedAccess?.role === 'super_admin';
  const accessRoleCodes = [
    auth.resolvedAccess?.role,
    ...(auth.resolvedAccess?.userRoles || []),
  ]
    .map((role) => String(role || '').trim().toUpperCase())
    .filter(Boolean);
  const isLeaderRole = accessRoleCodes.some((role) => LEADER_ROLE_CODES.has(role));
  const hasScopedLeaderAccess = !isSuperAdmin && auth.accessibleCenters.length > 0 && (
    isLeaderRole || auth.resolvedAccess?.role === 'manager'
  );
  const userEmail = normalizeEmail(auth.sessionEmail);

  let tokenSession: LmsTokenSession | null = null;
  let firebaseToken = request.cookies.get('lms_firebase_token')?.value || '';

  if (isSuperAdmin || hasScopedLeaderAccess) {
    // Quyền đọc rộng vẫn được giới hạn lại bằng phạm vi cơ sở TPS ở phía dưới.
    tokenSession = await getOrRefreshLmsToken(request);
    firebaseToken = tokenSession.token || firebaseToken;
  } else if (!firebaseToken) {
    tokenSession = await getOrRefreshLmsToken(request);
    if (!tokenSession.isFallback && tokenSession.token) {
      firebaseToken = tokenSession.token;
    }
  }

  if (!firebaseToken) {
    return NextResponse.json({
      success: false,
      noLmsToken: true,
      classes: [],
      message: 'Tài khoản này chưa có kết nối LMS.',
    });
  }

  try {
    const searchParam = request.nextUrl.searchParams.get('q')?.trim() || undefined;
    const statusParam = request.nextUrl.searchParams.get('status')?.trim().toUpperCase();
    const statusIn = statusParam && statusParam !== 'ALL' && statusParam !== 'TAT_CA'
      ? [statusParam]
      : ['RUNNING', 'FINISHED', 'PREPARING'];
    const classIdParam = request.nextUrl.searchParams.get('classId')?.trim();
    const centreParam = request.nextUrl.searchParams.get('centre')?.trim() || '';
    const teacherParam = request.nextUrl.searchParams.get('teacher')?.trim() || '';
    const fromParam = request.nextUrl.searchParams.get('from');
    const toParam = request.nextUrl.searchParams.get('to');
    const haveSlotFrom = dateInputToIso(fromParam, false);
    const haveSlotTo = dateInputToIso(toParam, true);
    const authHeader = `Bearer ${firebaseToken}`;

    if (
      hasScopedLeaderAccess &&
      centreParam &&
      !auth.accessibleCenters.some((centre) =>
        lookupTokensMatch(centre.full_name, centreParam) ||
        lookupTokensMatch(centre.short_code, centreParam),
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          classes: [],
          message: 'Bạn không được phân công phụ trách cơ sở đã chọn.',
        },
        { status: 403 },
      );
    }

    const firstResult = await callAttendanceRead<any>(
      {
        query: GET_ATTENDANCE_CLASSES_QUERY,
        operationName: 'GetAllClasses',
        variables: {
          haveSlotFrom,
          haveSlotTo,
          search: searchParam,
          statusIn,
          pageIndex: 0,
          itemsPerPage: ITEMS_PER_PAGE,
        },
      },
      authHeader,
    );

    const firstPage = firstResult.data?.classes;
    const allClasses = Array.isArray(firstPage?.data) ? [...firstPage.data] : [];
    const total = Number(firstPage?.pagination?.total || allClasses.length);
    const totalPages = Math.ceil(total / ITEMS_PER_PAGE);

    const maxPagesToFetch = isSuperAdmin && !searchParam && !classIdParam ? 10 : MAX_PAGES;

    const remainingPages = Array.from(
      { length: Math.max(0, Math.min(totalPages, maxPagesToFetch) - 1) },
      (_, index) => index + 1,
    );
    for (let index = 0; index < remainingPages.length; index += PAGE_READ_CONCURRENCY) {
      const pageResults = await Promise.all(remainingPages.slice(index, index + PAGE_READ_CONCURRENCY).map((pageIndex) =>
        callAttendanceRead<any>({
          query: GET_ATTENDANCE_CLASSES_QUERY,
          operationName: 'GetAllClasses',
          variables: {
            haveSlotFrom,
            haveSlotTo,
            search: searchParam,
            statusIn,
            pageIndex,
            itemsPerPage: ITEMS_PER_PAGE,
          },
        }, authHeader),
      ));
      for (const pageResult of pageResults) {
        const pageData = pageResult.data?.classes?.data;
        if (Array.isArray(pageData)) allClasses.push(...pageData);
      }
    }

    const ALLOWED_STATUSES = new Set(['RUNNING', 'FINISHED', 'PREPARING']);
    const candidateClasses = Array.from(
      new Map(
        allClasses
          .filter((cls: any) => ALLOWED_STATUSES.has(normalizeStatus(cls?.status)))
          .filter((cls: any) => classMatchesCentreFilter(cls, centreParam))
          .filter((cls: any) => !classIdParam || String(cls?.id || '') === classIdParam)
          .map((cls: any) => [String(cls.id), cls]),
      ).values(),
    );

    // Truy vấn FindPaginationClassSite từ LMS theo classId để lấy chính xác fullName trong teacher và shortName trong role
    const candidateClassIds = candidateClasses.map((cls: any) => String(cls?.id || '')).filter(Boolean);
    const classSitesMap = await fetchClassSitesMapForClasses(candidateClassIds, authHeader);

    // Lọc lại các lớp mà người dùng có quyền truy cập hoặc khớp bộ lọc giảng viên
    const uniqueClasses = candidateClasses.filter((cls: any) => {
      const sites = classSitesMap.get(String(cls.id)) || [];
      const hasAccess = isSuperAdmin ||
        (hasScopedLeaderAccess && auth.accessibleCenters.some((centre) => classMatchesCentre(cls, centre))) ||
        hasTeacherAccessToClass(cls, userEmail, sites);

      if (!hasAccess) return false;
      return classMatchesTeacherFilter(cls, teacherParam, sites);
    });

    const nowVn = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const todayMs = new Date(nowVn.getFullYear(), nowVn.getMonth(), nowVn.getDate()).getTime();

    const classes = uniqueClasses
      .map((cls) => mapClass(
        cls,
        userEmail,
        isSuperAdmin,
        hasScopedLeaderAccess,
        classSitesMap.get(String(cls.id)),
      ))
      .filter((cls) => cls.id)
      .sort((a, b) => compareClassesByRecency(a, b, todayMs));

    const response = NextResponse.json({
      success: true,
      classes,
      meta: {
        from: haveSlotFrom,
        to: haveSlotTo,
        totalFetched: allClasses.length,
        totalMatched: classes.length,
        sessionCount: SESSION_COUNT,
      },
    });

    if (tokenSession && (!tokenSession.isFallback || isSuperAdmin)) {
      applyRefreshedCookies(response, tokenSession);
    }

    return response;
  } catch (error: unknown) {
    console.error('[diem-danh-lop-hoc] Error:', error);
    const message = error instanceof Error ? error.message : 'Không thể kết nối LMS API.';
    return NextResponse.json(
      {
        success: false,
        classes: [],
        message,
      },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireBearerOrSessionCookie(request);
  if (!auth.ok) return auth.response;

  const contentLength = Number(request.headers.get('content-length') || 0);
  if (contentLength > 64 * 1024) {
    return NextResponse.json({ success: false, message: 'Dữ liệu điểm danh quá lớn.' }, { status: 413 });
  }

  const firebaseToken = request.cookies.get('lms_firebase_token')?.value || '';
  if (!firebaseToken) {
    return NextResponse.json(
      { success: false, noLmsToken: true, message: 'Phiên TPS chưa có token LMS cá nhân.' },
      { status: 401 },
    );
  }

  let body: SaveAttendanceBody;
  try {
    body = await request.json() as SaveAttendanceBody;
  } catch {
    return NextResponse.json({ success: false, message: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ success: false, message: 'Dữ liệu gửi lên không hợp lệ.' }, { status: 400 });
  }

  const classId = safeIdentifier(body.classId);
  const classSiteId = safeIdentifier(body.classSiteId);
  const slotId = safeIdentifier(body.slotId);
  const expectedStartTime = String(body.expectedStartTime ?? '').trim();
  const students = parseSubmittedAttendance(body.students);
  const teachers = parseSubmittedAttendance(body.teachers);

  if (!classId || !classSiteId || !slotId || !students || !teachers) {
    return NextResponse.json(
      { success: false, message: 'Thiếu hoặc sai định dạng dữ liệu điểm danh.' },
      { status: 400 },
    );
  }

  const writeKey = `${classId}:${classSiteId}:${slotId}`;
  if (inFlightWrites.has(writeKey)) {
    return NextResponse.json(
      { success: false, message: 'Buổi học này đang được lưu. Vui lòng chờ kết quả hiện tại.' },
      { status: 409 },
    );
  }

  inFlightWrites.add(writeKey);
  const authHeader = `Bearer ${firebaseToken}`;
  const userEmail = normalizeEmail(auth.sessionEmail);

  try {
    const [freshClass, freshClassSites] = await Promise.all([
      fetchAttendanceClassById(classId, authHeader),
      fetchClassSitesByClassId(classId, authHeader),
    ]);
    if (!freshClass || String(freshClass.id || '') !== classId) {
      return NextResponse.json({ success: false, message: 'Không tìm thấy lớp trên LMS.' }, { status: 404 });
    }
    if (normalizeStatus(freshClass.status) !== 'RUNNING') {
      return NextResponse.json(
        { success: false, message: 'Chỉ có thể điểm danh lớp đang Running.' },
        { status: 409 },
      );
    }

    const allSites = (freshClassSites && freshClassSites.length > 0)
      ? freshClassSites
      : (freshClass.classSites || []);
    const classSite = allSites.find(
      (item: any) => String(item?._id || '') === classSiteId,
    );
    const slot = (freshClass.slots || []).find(
      (item: any) => String(item?._id || '') === slotId,
    );
    if (!classSite || !slot) {
      return NextResponse.json(
        { success: false, message: 'Lớp, class site hoặc buổi học đã thay đổi trên LMS. Hãy tải lại.' },
        { status: 409 },
      );
    }
    if (!sameInstant(expectedStartTime, slot.startTime)) {
      return NextResponse.json(
        { success: false, message: 'Giờ học đã thay đổi trên LMS. Hãy tải lại trước khi điểm danh.' },
        { status: 409 },
      );
    }

    const attendanceWindow = attendanceWindowForSlot(slot);
    if (attendanceWindow.startTime === null || Date.now() < attendanceWindow.startTime) {
      return NextResponse.json(
        { success: false, message: 'Buổi học chưa bắt đầu nên chưa thể mở điểm danh.' },
        { status: 409 },
      );
    }
    if (attendanceWindow.closeTime === null || Date.now() > attendanceWindow.closeTime) {
      return NextResponse.json(
        {
          success: false,
          message: 'Đã hết thời gian điểm danh. TPS chỉ cho phép cập nhật đến 30 phút sau giờ kết thúc buổi học.',
        },
        { status: 409 },
      );
    }

    const slotAssignments = assignmentsForSlot(freshClass, classSite, slot);
    const userTeacherAssignments = slotAssignments.filter(
      (assignment) => normalizeEmail(assignment?.teacher?.email) === userEmail,
    );
    const isOperator = [freshClass?.operator, classSite?.operator].some(
      (operator) => normalizeEmail(operator?.email) === userEmail,
    );
    if (!isOperator && userTeacherAssignments.length === 0) {
      return NextResponse.json(
        { success: false, message: 'Bạn không được phân công ở buổi học hoặc class site này.' },
        { status: 403 },
      );
    }

    const activeStudentRows = studentsForClassSite(freshClass, classSiteId);
    const activeStudentIds = new Set(
      activeStudentRows.map((row) => String(row?.student?.id || '')).filter(Boolean),
    );
    if (
      activeStudentIds.size === 0 ||
      students.length !== activeStudentIds.size ||
      students.some((row) => !activeStudentIds.has(row.personId))
    ) {
      return NextResponse.json(
        { success: false, message: 'Cần ghi nhận đầy đủ học viên đang học trong class site này.' },
        { status: 400 },
      );
    }

    const currentTeacherIds = new Set(
      userTeacherAssignments.map((assignment) => String(assignment?.teacher?.id || '')).filter(Boolean),
    );
    if (teachers.some((row) => currentTeacherIds.has(row.personId))) {
      return NextResponse.json(
        { success: false, message: 'Giáo viên không thể tự điểm danh cho chính mình.' },
        { status: 400 },
      );
    }

    const requiredTeacherIds = new Set(
      slotAssignments
        .map((assignment) => String(assignment?.teacher?.id || ''))
        .filter((id) => id && !currentTeacherIds.has(id)),
    );
    if (
      teachers.length !== requiredTeacherIds.size ||
      teachers.some((row) => !requiredTeacherIds.has(row.personId))
    ) {
      return NextResponse.json(
        { success: false, message: 'Cần ghi nhận đầy đủ giáo viên còn lại của buổi học.' },
        { status: 400 },
      );
    }

    if (attendanceMatches(freshClass, slotId, students, teachers)) {
      return NextResponse.json({
        success: true,
        unchanged: true,
        message: 'Dữ liệu trên LMS đã trùng với nội dung điểm danh.',
        class: mapClass(freshClass, userEmail, false, false, freshClassSites),
      });
    }

    const payload = {
      classId,
      classSiteId,
      slotId,
      studentAttendance: students.map((row) => ({
        student: row.personId,
        status: toLmsAttendanceStatus(row.status),
      })),
      teacherAttendance: teachers.map((row) => ({
        teacher: row.personId,
        status: toLmsAttendanceStatus(row.status),
        note: row.note || '',
      })),
    };

    let mutationError: LmsRequestError | null = null;
    try {
      await callLmsOnce({
        query: UPDATE_SLOT_ATTENDANCE_MUTATION,
        operationName: 'UpdateSlotAttendance',
        variables: { payload },
      }, authHeader);
    } catch (error: unknown) {
      mutationError = error instanceof LmsRequestError
        ? error
        : new LmsRequestError('Không thể ghi điểm danh lên LMS.', 502, true);
    }

    let verifiedClass: any = null;
    try {
      verifiedClass = await fetchAttendanceClassById(classId, authHeader);
    } catch (readbackError: unknown) {
      console.error('[diem-danh-lop-hoc] LMS readback failed:', readbackError);
    }

    if (verifiedClass && attendanceMatches(verifiedClass, slotId, students, teachers)) {
      return NextResponse.json({
        success: true,
        verified: true,
        message: mutationError
          ? 'LMS phản hồi không rõ ràng nhưng TPS đã đọc lại và xác nhận dữ liệu được lưu.'
          : 'Đã lưu và xác nhận dữ liệu điểm danh trên LMS.',
        class: mapClass(verifiedClass, userEmail, false, false, freshClassSites),
      });
    }

    return NextResponse.json(
      {
        success: false,
        ambiguous: Boolean(mutationError?.ambiguous),
        message: mutationError?.message || 'LMS chưa xác nhận dữ liệu. TPS không tự gửi lại để tránh ghi trùng.',
      },
      { status: mutationError?.status || 502 },
    );
  } catch (error: unknown) {
    console.error('[diem-danh-lop-hoc] Save error:', error);
    const message = error instanceof Error ? error.message : 'Không thể lưu điểm danh lên LMS.';
    return NextResponse.json({ success: false, message }, { status: 502 });
  } finally {
    inFlightWrites.delete(writeKey);
  }
}
