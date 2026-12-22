// Shared between server (zod schemas) and view (form options).
// Keep free of Node-only imports: this file is bundled into the view.

export const CATEGORIES = [
  "Hardware",
  "Zugänge/ Accounts",
  "Lizenzen",
  "Störungen",
  "Sonstiges",
] as const;

export const URGENCIES = ["Niedrig", "Medium", "Hoch", "Kritisch"] as const;

export type Category = (typeof CATEGORIES)[number];
export type Urgency = (typeof URGENCIES)[number];

export const DEFAULT_CATEGORY: Category = "Sonstiges";
export const DEFAULT_URGENCY: Urgency = "Medium";

// Max. field lengths: enforced server-side (zod) and mirrored in the view.
export const LIMITS = {
  categoryDetail: 200,
  subject: 200,
  description: 5000,
  contact: 254,
} as const;
