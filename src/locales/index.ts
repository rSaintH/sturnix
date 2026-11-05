import { activity } from "./activity";
import { palette } from "./palette";
import { security } from "./security";
import { root } from "./root";
import { index } from "./index_page";
import { auth } from "./auth";
import { sidebar } from "./sidebar";
import { topbar } from "./topbar";
import { repoPicker } from "./repoPicker";
import { statusBadge } from "./statusBadge";
import { dashboard } from "./dashboard";
import { deployments } from "./deployments";
import { apiKeys } from "./apiKeys";
import { docs } from "./docs";
import { github } from "./github";
import { insights } from "./insights";
import { invite } from "./invite";
import { newSystem } from "./newSystem";
import { newTask } from "./newTask";
import { onboarding } from "./onboarding";
import { org } from "./org";
import { system } from "./system";
import { task } from "./task";
import { route } from "./route";
import { legal } from "./legal";

const namespaces = {
  activity,
  palette,
  security,
  root,
  index,
  auth,
  sidebar,
  topbar,
  repoPicker,
  statusBadge,
  dashboard,
  deployments,
  apiKeys,
  docs,
  github,
  insights,
  invite,
  newSystem,
  newTask,
  onboarding,
  org,
  system,
  task,
  route,
  legal,
} as const;

export type Namespace = keyof typeof namespaces;
export type Locale = "pt" | "en";

type Messages = { [L in Locale]: { [N in Namespace]: (typeof namespaces)[N][L] } };

function buildMessages(): Messages {
  const pt = {} as Messages["pt"];
  const en = {} as Messages["en"];
  for (const key of Object.keys(namespaces) as Namespace[]) {
    // @ts-expect-error índice dinâmico de namespace
    pt[key] = namespaces[key].pt;
    // @ts-expect-error índice dinâmico de namespace
    en[key] = namespaces[key].en;
  }
  return { pt, en };
}

export const messages = buildMessages();
