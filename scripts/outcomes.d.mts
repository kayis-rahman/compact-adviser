export interface SummaryRow {
  host: string;
  shown: number;
  accepted: number;
  ignored: number;
  unknown: number;
  note: string;
}
export interface CheckRow {
  host: string;
  status: "fresh" | "stale" | "missing";
  logs: number;
  mode: string;
  detail: string;
}
type Env = Record<string, string | undefined>;
export function summary(home: string, now: number, days?: number, env?: Env): SummaryRow[];
export function check(home: string, now: number, env?: Env): CheckRow[];
