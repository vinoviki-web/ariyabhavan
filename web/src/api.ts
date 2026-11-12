export type User = {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'STAFF';
  mustChangePassword: boolean;
};

export type Placement = 'WHOLE' | 'A' | 'B';
export type TokenStatus = 'WAITING' | 'HELD' | 'ARRIVED' | 'SEATED' | 'COMPLETED' | 'CANCELLED';

export type TokenView = {
  id: string;
  number: number;
  name: string | null;
  phone: string;
  partySize: number;
  sharing: boolean;
  source: 'WHATSAPP' | 'WALKIN' | 'OFFLINE';
  status: TokenStatus;
  position: number | null;
  waitingMinutes: number | null;
  arrived: boolean;
  paperRef: string | null;
};

export type SeatView = {
  status: 'FREE' | 'SHARING_PENDING' | 'HELD' | 'OCCUPIED';
  token: TokenView | null;
  needsRelease: boolean;
  allocationId: string | null;
};

export type TableStatus =
  | 'AVAILABLE'
  | 'HELD'
  | 'OCCUPIED'
  | 'SHARING_PENDING'
  | 'SHARED'
  | 'RESERVED'
  | 'LOCKED'
  | 'INACTIVE';

export type TableView = {
  id: number;
  number: number;
  capacity: 4 | 6;
  status: TableStatus;
  whole: SeatView | null;
  sides: Record<'A' | 'B', SeatView>;
  needsRelease: boolean;
  heldFor: TokenView | null;
};

export type Suggestion =
  | {
      kind: 'SINGLE';
      tokenId: string;
      tokenNumber: number;
      tableId: number;
      tableNumber: number;
      placement: Placement;
      reason: string;
    }
  | {
      kind: 'PAIR';
      tableId: number;
      tableNumber: number;
      parties: { tokenId: string; tokenNumber: number; placement: 'A' | 'B' }[];
      reason: string;
    };

export type ActivityItem = {
  id: number;
  at: string;
  action: string;
  details: Record<string, unknown> | null;
  actor: string | null;
};

export type ChangeRequest = {
  id: string;
  token: TokenView;
  partySize: number;
  sharing: boolean;
  minutesAgo: number | null;
};

export type DeliveryPolicy = { mode: 'TEST' | 'LIVE'; testRecipients: string[] };
type Checked<T> = ({ ok: true } & T) | { ok: false; error: string };
export type WhatsAppOverview = {
  mode: 'simulator' | 'meta';
  policy: DeliveryPolicy;
  account: Checked<{ phoneNumber: string | null; name: string | null; quality: string | null }> | null;
  templates: Checked<{ list: { name: string; language: string; status: string; rejectedReason: string | null }[] }> | null;
};
/** Whether WhatsApp customers can get a token right now (Q56, Q66). */
export type WhatsAppRegistration = {
  open: boolean;
  reason: 'NO_STAFF_SCREEN' | 'OUTSIDE_HOURS' | 'QUEUE_CLOSED' | 'EMERGENCY' | null;
  hours: { open: string; close: string };
  screensOnline: number;
  pausedSince: string | null;
  graceMinutes: number;
};
export type WaLogEntry = {
  id: number;
  at: string;
  direction: 'IN' | 'OUT';
  phone: string;
  kind: string;
  text: string;
  status: WaMessage['status'];
  deliveryStatus: string | null;
  templateName: string | null;
  error: string | null;
  /** A failed message that will be tried again at this time. */
  retryAt: string | null;
};

export type WaMessage = {
  id: number;
  direction: 'IN' | 'OUT';
  body: {
    text?: string | null;
    replyId?: string | null;
    replyLabel?: string | null;
    buttons?: { id: string; title: string }[];
    list?: { button: string; rows: { id: string; title: string; description?: string }[] };
  };
  kind: string;
  status: 'RECEIVED' | 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
  at: string;
  error: string | null;
  templateName?: string | null;
};

export type OperatingMode = 'OPEN' | 'CLOSED' | 'EMERGENCY';

export type StaffMember = {
  id: string;
  name: string;
  email: string;
  role: 'ADMIN' | 'STAFF';
  active: boolean;
  mustChangePassword: boolean;
  createdAt: string;
};

export type Settings = {
  restaurantName: string;
  openingHours: { open: string; close: string };
  operatingMode: OperatingMode;
  sharingEnabled: boolean;
};

export type DaySummary = {
  tokens: number;
  completed: number;
  peopleServed: number;
  cancelled: number;
  whatsapp: number;
  walkIn: number;
  offline: number;
};

export type DayStatus = {
  date: string;
  closed: { closedAt: string; summary: DaySummary } | null;
  unresolved: { id: string; number: number; status: TokenStatus; partySize: number; businessDate: string }[];
  summary: DaySummary;
};

export type AuditEvent = {
  id: number;
  at: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  details: Record<string, unknown> | null;
  actor: string | null;
};

type Stats = { count: number; avg: number | null; median: number | null; max: number | null };
type Headline = { parties: number; people: number; cancelled: number; avgWait: number | null; seatUsePct: number };

export type ReportKind = 'day' | 'week' | 'month';

export type PaperEntryInput = {
  paperRef: string;
  arrivedAt: string;
  phone: string;
  partySize: number;
  sharing: boolean;
  name?: string;
  outcome:
    | { kind: 'WAITING' }
    | { kind: 'SEATED'; placements: PlacementInput[]; seatedAt: string }
    | { kind: 'LEFT'; placements: PlacementInput[]; seatedAt: string; leftAt: string }
    | { kind: 'CANCELLED'; at?: string };
  resolveDuplicate?: 'KEEP_EXISTING' | 'KEEP_PAPER';
};

/** A day, week or month report (Q62–Q64); same shape as the server's. */
export type Report = {
  kind: 'DAY' | 'WEEK' | 'MONTH';
  start: string;
  end: string;
  generatedAt: string;
  hours: { open: string; close: string };
  customers: { parties: number; people: number; byChannel: Record<'WHATSAPP' | 'WALKIN' | 'OFFLINE', { parties: number; people: number; registered: number }> };
  tokens: {
    registered: number;
    completed: number;
    cancelled: number;
    cancelledByCustomer: number;
    cancelledByStaff: number;
    noShows: number;
    stillActive: number;
    cancelReasons: { reason: string; count: number }[];
  };
  waits: { overall: Stats; bySize: (Stats & { group: string })[] };
  tables: {
    openMinutes: number;
    activeTables: number;
    seats: number;
    seatUsePct: number;
    tableUsePct: number;
    perTable: { number: number; capacity: number; parties: number; minutesInUse: number; usePct: number }[];
  };
  sharing: { smallGroups: number; agreed: number; agreedPct: number; seatedOnSide: number; extraParties: number };
  queue: { peakLength: number; peakAt: string | null; peakDate: string | null; timeline: { time: string; waiting: number }[] };
  arrivalsByHour: { hour: number; arrivals: number }[];
  staff: { name: string; registered: number; confirmed: number; manual: number; skipped: number; seated: number; cancelled: number; moved: number; freed: number; overrides: number }[];
  daily: { date: string; parties: number; people: number; cancelled: number; avgWait: number | null }[];
  busiest: { hour: { hour: number; arrivals: number } | null; day: { date: string; parties: number } | null };
  previous: { start: string; end: string; headline: Headline } | null;
};

export type CancelledToken = {
  id: string;
  number: number;
  name: string | null;
  phone: string;
  partySize: number;
  sharing: boolean;
  source: TokenView['source'];
  paperRef: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  /** Staff member who cancelled; null when the customer cancelled on WhatsApp. */
  cancelledBy: string | null;
  /** Seats still held by this cancelled token, waiting for staff to release them. */
  stillHolds: { table: number; placement: Placement; allocationId: string }[];
};

export type FloorView = {
  version: number;
  whatsappMode: 'simulator' | 'meta';
  operatingMode: OperatingMode;
  changeRequests: ChangeRequest[];
  businessDate: string;
  sharingEnabled: boolean;
  tables: TableView[];
  queue: TokenView[];
  atTables: TokenView[];
  /** Today's cancelled tokens, newest first. */
  cancelled: CancelledToken[];
  suggestions: Suggestion[];
  activity: ActivityItem[];
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly body: Record<string, unknown>,
  ) {
    super(message);
  }
  get warnings(): string[] {
    return Array.isArray(this.body.warnings) ? (this.body.warnings as string[]) : [];
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'REQUEST_FAILED', data.message ?? data.error ?? 'Request failed', data);
  return data as T;
}

export type PlacementInput = { tableId: number; placement: Placement };
type Ok = { ok: true };

export const api = {
  me: () => request<{ user: User }>('GET', '/auth/me'),
  login: (email: string, password: string) => request<{ user: User }>('POST', '/auth/login', { email, password }),
  logout: () => request<Ok>('POST', '/auth/logout'),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<Ok>('POST', '/auth/change-password', { currentPassword, newPassword }),

  floor: () => request<FloorView>('GET', '/floor'),
  registerWalkIn: (body: {
    phone: string;
    partySize: number;
    sharing: boolean;
    name?: string;
    offline?: { arrivedAt: string; paperRef?: string };
    whatsappUpdates?: { language: 'ta' | 'en' };
  }) => request<{ token: { id: string; number: number } }>('POST', '/tokens', body),
  allocate: (
    items: { tokenId: string; placements: PlacementInput[] }[],
    opts: { acknowledgeWarnings?: boolean; fromSuggestion?: boolean } = {},
  ) => request<{ warnings: string[] }>('POST', '/allocations', { items, ...opts }),
  rejectSuggestion: (tokenIds: string[], tableId: number, reason: string) =>
    request<Ok>('POST', '/suggestions/reject', { tokenIds, tableId, reason }),

  arrive: (id: string) => request<Ok>('POST', `/tokens/${id}/arrive`),
  seat: (id: string) => request<Ok>('POST', `/tokens/${id}/seat`),
  release: (id: string, reason: string) => request<Ok>('POST', `/tokens/${id}/release`, { reason }),
  cancel: (id: string, reason: string) => request<Ok>('POST', `/tokens/${id}/cancel`, { reason }),
  changeParty: (id: string, changes: { partySize?: number; sharing?: boolean }, reason: string) =>
    request<Ok>('POST', `/tokens/${id}/change`, { changes, reason }),
  move: (
    id: string,
    placements: PlacementInput[],
    changes: { partySize?: number; sharing?: boolean },
    reason: string,
    acknowledgeWarnings = false,
  ) => request<Ok>('POST', `/tokens/${id}/move`, { placements, changes, reason, acknowledgeWarnings }),

  markAvailable: (tableId: number) => request<Ok>('POST', `/tables/${tableId}/available`),
  /** One group finished eating: frees only its own seats; another group at a shared table stays seated. */
  completeDining: (tokenId: string) => request<Ok>('POST', `/tokens/${tokenId}/complete`),
  occupy: (tableId: number) => request<Ok>('POST', `/tables/${tableId}/occupy`),
  lock: (tableId: number, reason: string) => request<Ok>('POST', `/tables/${tableId}/lock`, { reason }),
  unlock: (tableId: number) => request<Ok>('POST', `/tables/${tableId}/unlock`),
  hold: (tableId: number, tokenId: string) => request<Ok>('POST', `/tables/${tableId}/hold`, { tokenId }),
  releaseHold: (tableId: number) => request<Ok>('POST', `/tables/${tableId}/release-hold`),
  releaseOrphan: (allocationId: string) => request<Ok>('POST', `/allocations/${allocationId}/release`),
  approveRequest: (id: string) => request<Ok>('POST', `/change-requests/${id}/approve`),
  declineRequest: (id: string, reason: string) => request<Ok>('POST', `/change-requests/${id}/decline`, { reason }),

  forgotPassword: (email: string) => request<Ok>('POST', '/auth/forgot', { email }),
  resetPassword: (token: string, newPassword: string) => request<Ok>('POST', '/auth/reset', { token, newPassword }),

  staff: () => request<{ staff: StaffMember[] }>('GET', '/admin/staff'),
  createStaff: (body: { name: string; email: string; role: 'ADMIN' | 'STAFF'; temporaryPassword: string }) =>
    request<{ staff: { id: string } }>('POST', '/admin/staff', body),
  updateStaff: (id: string, changes: { name?: string; role?: 'ADMIN' | 'STAFF'; active?: boolean }) =>
    request<Ok>('PATCH', `/admin/staff/${id}`, changes),
  resetStaffPassword: (id: string, temporaryPassword: string) =>
    request<Ok>('POST', `/admin/staff/${id}/reset-password`, { temporaryPassword }),
  settings: () => request<{ settings: Settings }>('GET', '/admin/settings'),
  updateSettings: (changes: Partial<Pick<Settings, 'restaurantName' | 'openingHours' | 'sharingEnabled'>>) =>
    request<Ok>('PATCH', '/admin/settings', changes),
  closeQueue: () => request<Ok>('POST', '/admin/queue/close'),
  openQueue: () => request<Ok>('POST', '/admin/queue/open'),
  startEmergency: (reason: string) => request<{ notified: number }>('POST', '/admin/emergency', { reason }),
  reopen: () => request<Ok>('POST', '/admin/reopen'),
  addTable: (number: number, capacity: 4 | 6) => request<{ table: { id: number } }>('POST', '/admin/tables', { number, capacity }),
  setTableActive: (id: number, active: boolean) => request<Ok>('POST', `/admin/tables/${id}/active`, { active }),
  day: (date?: string) => request<DayStatus>('GET', `/admin/day${date ? `?date=${date}` : ''}`),
  closeDay: (date: string) => request<{ summary: DaySummary }>('POST', '/admin/day/close', { date }),
  audit: (q: { action?: string; tokenNumber?: number; actorId?: string; from?: string; to?: string; before?: number }) => {
    const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
    return request<{ events: AuditEvent[]; more: boolean }>('GET', `/admin/audit?${params}`);
  },
  paperSheetUrl: (start = 1, rows = 40) => `/api/paper-sheet?start=${start}&rows=${rows}`,
  enterPaper: (body: PaperEntryInput) =>
    request<{ skipped: true; keptTokenNumber: number } | { skipped: false; token: { id: string; number: number }; outcome: string }>(
      'POST',
      '/offline-entries',
      body,
    ),
  paperEntries: () =>
    request<{ entries: { id: string; number: number; paperRef: string | null; partySize: number; status: TokenStatus; queuedAt: string }[] }>(
      'GET',
      '/offline-entries',
    ),
  report: (kind: ReportKind, date?: string) =>
    request<{ report: Report; saved: boolean }>('GET', `/admin/reports?kind=${kind}${date ? `&date=${date}` : ''}`),
  reportDownloadUrl: (kind: ReportKind, date: string, format: 'pdf' | 'xlsx') => `/api/admin/reports/export?kind=${kind}&date=${date}&format=${format}`,
  connections: () =>
    request<{ whatsapp: 'simulator' | 'meta'; graphVersion: string | null; mail: 'dev' | 'smtp'; appUrl: string; lastBackupAt: string | null }>('GET', '/admin/connections'),
  whatsappOverview: () => request<WhatsAppOverview>('GET', '/admin/whatsapp/overview'),
  whatsappRegistration: () => request<WhatsAppRegistration>('GET', '/admin/whatsapp/registration'),
  setWhatsAppDelivery: (policy: DeliveryPolicy) => request<{ policy: DeliveryPolicy }>('PUT', '/admin/whatsapp/delivery', policy),
  whatsappMessages: () => request<{ messages: WaLogEntry[] }>('GET', '/admin/whatsapp/messages?limit=100'),
  testWhatsApp: (phone: string) => request<{ ok: true; providerMessageId: string | null }>('POST', '/admin/whatsapp/test', { phone }),
  testMail: (to: string) => request<{ ok: true }>('POST', '/admin/mail/test', { to }),
  devMail: () => request<{ mail: { id: number; to: string; subject: string; body: string; createdAt: string }[] }>('GET', '/admin/dev-mail'),

  simConversations: () =>
    request<{ conversations: { phone: string; lastAt: string; name: string | null }[] }>('GET', '/simulator/conversations'),
  simMessages: (phone: string) => request<{ messages: WaMessage[] }>('GET', `/simulator/messages?phone=${encodeURIComponent(phone)}`),
  simSend: (body: { phone: string; profileName?: string; text?: string; replyId?: string; replyLabel?: string }) =>
    request<Ok>('POST', '/simulator/messages', body),
};
