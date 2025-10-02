import type { ReactNode } from "react";
import type { InterfaceMode } from "../../shared/types";

export type AppView =
  | "dashboard"
  | "patientCard"
  | "patientScreen"
  | "archives"
  | "settings"
  | "help";

export interface AppNavigationItem {
  id: AppView;
  label: string;
  description?: string;
  icon: ReactNode;
  mode: InterfaceMode;
}

export interface DrawerProfile {
  name: string;
  identifier?: string;
  details?: string;
  location?: string;
}
