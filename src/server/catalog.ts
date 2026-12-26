import type { LiveChat } from "@/domain/live-chat";
import { DEFAULT_ADJUST_LIMITS } from "@/core/rules/adjust";

/** Defaults of the settings staff edit on /settings (stored in `settings`, merged over these). */

export interface WalletSettings {
  depositMin: number;
  depositMax: number;
  withdrawMin: number;
  withdrawMax: number;
  withdrawPerDay: number;
  /** Credit deposits as soon as the member confirms. Only for demos: real money needs a human or a bank feed. */
  depositAutoApprove: boolean;
  /** Members must attach the transfer slip before confirming a deposit. */
  slipRequired: boolean;
  depositWindowMin: number;
  /** Before bank_accounts (migration 3) receiving accounts lived here; kept only so old settings still parse. */
  receivingAccounts: { bank: string; account: string; name: string }[];
  /** Size limits of one staff balance adjustment, in satang (see core/rules/adjust). */
  adjustMin: number;
  adjustMax: number;
}

/** Production-safe defaults: nothing is credited without review, and no receiving account until one is set. */
export const DEFAULT_WALLET: WalletSettings = {
  depositMin: 100_00,
  depositMax: 100_000_00,
  withdrawMin: 100_00,
  withdrawMax: 50_000_00,
  withdrawPerDay: 5,
  depositAutoApprove: false,
  slipRequired: true,
  depositWindowMin: 15,
  receivingAccounts: [],
  ...DEFAULT_ADJUST_LIMITS,
};

/** Percent values in basis points: 500 = 5.00%. */
export interface RewardSettings {
  cashbackBp: number;
  aff1Bp: number;
  aff2Bp: number;
  /** withdrawal caps (อั้นถอน, domain/credit-guard): claimed cashback / referral earnings times this; 0 for none */
  cashbackCapX: number;
  affiliateCapX: number;
}

export const DEFAULT_REWARDS: RewardSettings = { cashbackBp: 500, aff1Bp: 80, aff2Bp: 20, cashbackCapX: 0, affiliateCapX: 0 };

export interface SiteSettings {
  /** Shows demo accounts and OTP codes on screen. Never on for real money. */
  demoMode: boolean;
  /** Registration and password reset need an SMS code (needs an SMS provider in the environment). */
  otpRequired: boolean;
  registrationOpen: boolean;
  /** the admin's Telegram members chat with: "@name" or a https://t.me/+… link, empty while none is set */
  telegram: string;
  /** a member must say where they heard of the site (a sign-up source) to sign up, while there are any */
  sourceRequired: boolean;
  phone: string;
  announcement: string;
  /** The announcement in other languages; empty falls back to the Thai text. */
  announcementI18n: Partial<Record<"en" | "lo" | "my" | "km", string>>;
  /** Every staff member must turn on 2-step sign-in before using the back office. */
  staffTotpRequired: boolean;
  /** Kept from the pussy888 days (an app to download); AMB's games open on the site, so these are no longer shown. */
  gameAndroidUrl: string;
  gameIosUrl: string;
  /** the chat provider's widget on the member site (domain/live-chat.ts), null for none */
  liveChat: LiveChat | null;
}

export const DEFAULT_SITE: SiteSettings = {
  demoMode: false,
  otpRequired: false,
  registrationOpen: true,
  telegram: "",
  sourceRequired: true,
  phone: "",
  announcement: "ยอดฝากที่อนุมัติแล้วเข้าเครดิตเกมส์ของคุณอัตโนมัติ เลือกเกมส์แล้วเล่นได้ทันทีบนเว็บ",
  announcementI18n: {
    en: "Approved deposits go straight into your game credit. Pick a game and play right away on the site.",
    lo: "ຍອດຝາກທີ່ອະນຸມັດແລ້ວເຂົ້າເຄຣດິດເກມຂອງທ່ານອັດຕະໂນມັດ ເລືອກເກມແລ້ວຫຼິ້ນໄດ້ທັນທີໃນເວັບ",
    my: "အတည်ပြုပြီးသော ငွေသွင်းမှုများသည် သင့်ဂိမ်းခရက်ဒစ်ထဲသို့ အလိုအလျောက် ဝင်ပါသည်။ ဂိမ်းရွေးပြီး ဝက်ဘ်ဆိုက်ပေါ်တွင် ချက်ချင်း ကစားနိုင်ပါသည်။",
    km: "ប្រាក់បញ្ញើដែលបានអនុម័តចូលក្រេឌីតហ្គេមរបស់អ្នកដោយស្វ័យប្រវត្តិ។ ជ្រើសហ្គេមហើយលេងបានភ្លាមៗលើគេហទំព័រ។",
  },
  staffTotpRequired: false,
  // Unused since games open on the site (AMB SuperAPI).
  gameAndroidUrl: "",
  gameIosUrl: "",
  liveChat: null,
};
