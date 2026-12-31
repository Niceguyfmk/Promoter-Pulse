export type Store = {
  address: string;
  bonus: number;
  id: string;
  latitude: number | null;
  longitude: number | null;
  name: string;
  radius: number;
  revenueTarget: number;
  revenueToDate: number;
};

export type Product = { id: string; name: string; price: number; rate: number };

export type Target = {
  dailyTarget: number;
  monthlyTarget: number;
  shiftEnd: string;
  shiftStart: string;
};

/** `a` marks a break the app started because the promoter left the store. */
export type Break = { a?: boolean; e: number | null; s: number };

export type Shift = {
  auto: boolean;
  autoReason: string;
  breaks: Break[];
  checkInAt: number;
  checkOutAt: number | null;
  date: string;
  distance: number | null;
  dsr: { submittedAt: number; text: string; units: number; value: number } | null;
  id: string;
  selfieUrl: string | null;
  storeId: string;
  storeName: string;
};

export type Sale = {
  /** Why a manager added this sale. Empty for a sale the promoter logged. */
  addedReason?: string | null;
  date: string;
  id: string;
  name: string;
  price: number;
  qty: number;
  rate: number;
  shiftId: string;
  status: "pending" | "verified" | "rejected";
  time: number;
};

export type VoiceNote = {
  date: string;
  id: string;
  seconds: number;
  shiftId: string;
  time: number;
  url: string;
};

export type AppData = {
  canEdit: boolean;
  consented: boolean;
  gate: boolean;
  isAdmin: boolean;
  me: { email: string; id: string; name: string };
  myStoreIds: string[];
  notes: VoiceNote[];
  products: Product[];
  sales: Sale[];
  shifts: Shift[];
  stores: Store[];
  target: Target;
  today: string;
};

export type Person = {
  email: string;
  id: string;
  name: string;
  sales: Sale[];
  /** Dates on which a DSR was sent. */
  dsrDates: string[];
  notes: VoiceNote[];
  /** Finished shifts in the month, newest first. */
  reports: Shift[];
  storeIds: string[];
  target: Target;
  todayShifts: Shift[];
};

export type StoreInput = Omit<Store, "id" | "revenueToDate"> & { id: string | null };
export type ProductInput = Omit<Product, "id"> & { id: string | null };

export type ImportPlan = {
  products: ProductInput[];
  stores: StoreInput[];
  team: Array<{ storeNames: string[]; target: Partial<Target>; userId: string }>;
};

export type Result<T = AppData> = { data: T; error: null } | { data: null; error: string };

export type ShiftChoice = {
  date: string;
  from: number;
  id: string;
  store: string;
  to: number | null;
};

export const MISSED_SALE_REASONS = [
  "Promoter forgot to add it",
  "App or network problem",
  "Other"
] as const;

export type MissedSale = {
  productId: string;
  promoterId: string;
  qty: number;
  reason: string;
  shiftId: string;
};
