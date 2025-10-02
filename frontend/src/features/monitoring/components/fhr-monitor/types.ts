export interface ChartPoint {
  time: number;
  fetalHeartRate: number;
  uterineContraction: number;
  sqi: number;
}

export type InteractionOrigin = "fhr" | "uc";

export interface InteractionState {
  time: number;
  fetalHeartRate: number;
  uterineContraction: number;
  xProgress: number;
}

export interface InteractionPoint {
  time: number;
  value: number;
}

export interface FigoClassification {
  category: "I" | "II" | "III";
  color: string;
}
