const TPS_CALENDAR_API = 'https://www.googleapis.com/calendar/v3/calendars';
const TPS_EVENT_OWNER = 'tps-hr-calendar';
const TPS_REQUEST_WINDOW_MS = 60 * 1000;

function verifyCalendarAccess() {
  const config = readTpsCalendarConfig();
  if (!config) throw new Error('Set TPS_HR_CALENDAR_ID and TPS_HR_CALENDAR_SECRET in Script Properties.');
  const response = UrlFetchApp.fetch(
    TPS_CALENDAR_API + '/' + encodeURIComponent(config.calendarId) + '/events?maxResults=1&fields=kind',
    {
      headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
      followRedirects: false,
    }
  );
  if (response.getResponseCode() !== 200) {
    throw new Error('Calendar API returned HTTP ' + response.getResponseCode());
  }
}

function doPost(e) {
  try {
    const config = readTpsCalendarConfig();
    if (!config) return tpsResponse(503);
    const contents = e && e.postData && e.postData.contents;
    if (typeof contents !== 'string' || contents.length > 20000) return tpsResponse(400);

    const envelope = JSON.parse(contents);
    if (!envelope || typeof envelope.payload !== 'string' ||
        !hasValidTpsSignature(envelope.payload, envelope.signature, config.secret)) {
      return tpsResponse(403);
    }

    const request = JSON.parse(envelope.payload);
    if (!request || !Number.isSafeInteger(request.timestamp) ||
        Math.abs(Date.now() - request.timestamp) > TPS_REQUEST_WINDOW_MS ||
        request.calendarId !== config.calendarId) {
      return tpsResponse(403);
    }

    return handleTpsCalendarEvent(request, config.calendarId);
  } catch (error) {
    return tpsResponse(error instanceof SyntaxError ? 400 : 502);
  }
}

function readTpsCalendarConfig() {
  const properties = PropertiesService.getScriptProperties();
  const calendarId = properties.getProperty('TPS_HR_CALENDAR_ID');
  const secret = properties.getProperty('TPS_HR_CALENDAR_SECRET');
  return calendarId && secret && /^[a-f0-9]{64}$/i.test(secret) ? { calendarId, secret } : null;
}

function hasValidTpsSignature(payload, signature, secret) {
  if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const expected = Utilities.computeHmacSha256Signature(payload, secret, Utilities.Charset.UTF_8)
    .map(byte => (byte & 255).toString(16).padStart(2, '0')).join('');
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  }
  return difference === 0;
}

function handleTpsCalendarEvent(request, calendarId) {
  const base = TPS_CALENDAR_API + '/' + encodeURIComponent(calendarId) + '/events';
  if (request.method === 'VERIFY') {
    const check = callTpsCalendar(base + '?maxResults=1&fields=kind', 'get');
    return tpsResponse(check.status);
  }
  if (request.method === 'POST') {
    if (request.eventId || !request.body || !isTpsEventId(request.body.id)) return tpsResponse(400);
    const body = {
      ...tpsEventFields(request.body),
      id: request.body.id,
      extendedProperties: { private: { managedBy: TPS_EVENT_OWNER } },
    };
    const result = callTpsCalendar(base + '?conferenceDataVersion=1&sendUpdates=all', 'post', body);
    return tpsResponse(result.status, result.event);
  }

  if (!['GET', 'PATCH', 'DELETE'].includes(request.method) || !isTpsEventId(request.eventId)) {
    return tpsResponse(400);
  }

  const url = base + '/' + encodeURIComponent(request.eventId);
  const existing = callTpsCalendar(url, 'get');
  if (existing.status !== 200) return tpsResponse(existing.status);
  if (existing.event.status === 'cancelled') return tpsResponse(410);
  if (existing.event.extendedProperties?.private?.managedBy !== TPS_EVENT_OWNER) return tpsResponse(403);
  if (request.method === 'GET') return tpsResponse(200, existing.event);
  if (request.method === 'DELETE') {
    const result = callTpsCalendar(url + '?sendUpdates=all', 'delete');
    return tpsResponse(result.status);
  }
  if (!request.body || typeof request.body !== 'object') return tpsResponse(400);
  const result = callTpsCalendar(url + '?conferenceDataVersion=1&sendUpdates=all', 'patch', tpsEventFields(request.body));
  return tpsResponse(result.status, result.event);
}

function isTpsEventId(id) {
  return typeof id === 'string' && /^[a-f0-9]{32}$/.test(id);
}

function tpsEventFields(source) {
  const allowed = ['summary', 'description', 'start', 'end', 'location', 'attendees', 'guestsCanInviteOthers', 'visibility', 'conferenceData'];
  return Object.fromEntries(allowed.filter(key => Object.prototype.hasOwnProperty.call(source, key)).map(key => [key, source[key]]));
}

function callTpsCalendar(url, method, body) {
  const options = {
    method,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() },
    muteHttpExceptions: true,
    followRedirects: false,
  };
  if (body) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(body);
  }
  const response = UrlFetchApp.fetch(url, options);
  const status = response.getResponseCode();
  const event = status === 200 || status === 201 ? JSON.parse(response.getContentText()) : undefined;
  return { status, event };
}

function tpsResponse(status, event) {
  const summary = event ? {
    id: event.id,
    htmlLink: event.htmlLink,
    hangoutLink: event.hangoutLink,
    conferenceData: event.conferenceData,
    status: event.status,
    start: event.start,
    end: event.end,
  } : undefined;
  return ContentService.createTextOutput(JSON.stringify({ status, event: summary }))
    .setMimeType(ContentService.MimeType.JSON);
}
