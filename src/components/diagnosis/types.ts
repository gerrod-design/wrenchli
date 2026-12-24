import type { DtcCategory } from "@/data/dtcCodes";
import type { ToolItem } from "@/data/toolsLibrary";

export interface Diagnosis {
  title: string;
  code: string;
  urgency: "low" | "medium" | "high";
  whats_happening: string;
  common_causes: string[];
  diy_feasibility: "easy" | "moderate" | "advanced";
  diy_cost: string;
  diy_time?: string;
  shop_parts_cost?: string;
  shop_labor_cost?: string;
  shop_cost: string;
  shop_time?: string;
  diy_parts?: string[];
  diy_steps_by_part?: { part_name: string; steps: string[] }[];
  /**
   * R-68 book-only pricing signal, emitted by the assessment functions.
   * rate_source is the book stamp ("wrenchli_editorial_rate_table_v1") on a
   * match and null on a miss; price_status is "book" | "not_in_book".
   * Renderers show prices only when pinned; absent/miss → honest state.
   */
  rate_source?: string | null;
  price_status?: "book" | "not_in_book";
  category?: DtcCategory;
  tools_required?: ToolItem[];
}

export interface DiagnosisResultProps {
  codes?: string;
  symptom?: string;
  /** The form no longer says what was sent last time, so "Try Again" would send old words. */
  formChanged?: boolean;
  year?: string;
  make?: string;
  model?: string;
  onSwitchToDtc?: () => void;
  /** Called before "Add More Detail" focuses the text box, so the page can show it. */
  onAddDetail?: () => void;
}
