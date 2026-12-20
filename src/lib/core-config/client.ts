/**
 * Settings safe for the browser: the `NEXT_PUBLIC_*` keys plus fixed routes, formats and
 * storage keys. No secrets. Usable in client and server code alike.
 */

import { publicEnvSchema } from "@/lib/data-schemas";

// Each key is written out in full: Next.js only builds in `process.env.NEXT_PUBLIC_*` it can see.
const publicEnv = publicEnvSchema.parse({
  NEXT_PUBLIC_APP_KEY: process.env.NEXT_PUBLIC_APP_KEY,
  NEXT_PUBLIC_CENTRAL_BRANCH: process.env.NEXT_PUBLIC_CENTRAL_BRANCH,
  NEXT_PUBLIC_LOGOUT_TIME: process.env.NEXT_PUBLIC_LOGOUT_TIME,
  NEXT_PUBLIC_LOOKUP_PAGE_SIZE: process.env.NEXT_PUBLIC_LOOKUP_PAGE_SIZE,
  NEXT_PUBLIC_MAX_OPEN_TABS: process.env.NEXT_PUBLIC_MAX_OPEN_TABS,
});

/** Prefix of every cookie and browser-storage key. Changing it signs every user out. */
const APP_PREFIX = publicEnv.NEXT_PUBLIC_APP_KEY;

export const clientConfig = {
  // Deployment settings (NEXT_PUBLIC_*)
  centralBranch: publicEnv.NEXT_PUBLIC_CENTRAL_BRANCH,
  /** Idle minutes before logout, unless the core sends a time for the user. */
  logoutTime: publicEnv.NEXT_PUBLIC_LOGOUT_TIME,
  /** How long the "you will be logged out" warning shows before an idle logout. */
  idleWarningWindowMs: 60 * 1000,
  /** Page size of a lookup (`GET` + `L`) that should return every row, such as branches. */
  lookupPageSize: publicEnv.NEXT_PUBLIC_LOOKUP_PAGE_SIZE,
  workbench: {
    maxOpenTabs: publicEnv.NEXT_PUBLIC_MAX_OPEN_TABS,
  },

  // Number and date formats
  format: {
    currency: "BDT",
    locale: "en-IN",
    dateLocale: "en-GB",
  },

  // Pages and API routes
  routes: {
    dashboard: "/dashboard",
    screen: "/screen",
    login: "/login",
    changePassword: "/change-password",
    api: {
      login: "/api/login",
      logout: "/api/logout",
      session: "/api/session",
      proxy: "/api/proxy",
      changePassword: "/api/change-password",
    },
  },

  // Browser storage, cookie and channel names. Renaming one drops what users have saved under it.
  storage: {
    local: {
      lastActivity: `${APP_PREFIX}:session:last_activity`,
      activeTabInstance: `${APP_PREFIX}:session:active_tab_instance`,
      themeMode: `${APP_PREFIX}:theme:mode`,
    },
    session: {
      tabInstanceId: `${APP_PREFIX}:session:tab_instance_id`,
      sessionState: `${APP_PREFIX}:session:state`,
      workbenchTabs: `${APP_PREFIX}:workbench:tabs`,
      lastWorkbenchUser: `${APP_PREFIX}:workbench:last_user`,
      draft: (tabId: string) => `${APP_PREFIX}:draft:${tabId}`,
      criteria: (tabId: string) => `${APP_PREFIX}:criteria:${tabId}`,
    },
    cookies: {
      /** The session ID (httpOnly, set by `/api/login`). */
      sid: `${APP_PREFIX}_sid`,
      /** Set while a first login must change its password; `src/proxy.ts` sends it there. */
      initLogin: `${APP_PREFIX}_init_login`,
      /** The chosen accent preset (`theme.ts`), read by the root layout before the first paint. */
      themeAccent: `${APP_PREFIX}_theme_accent`,
    },
    broadcast: {
      workbenchBus: `${APP_PREFIX}_workbench_bus`,
    },
  },
};
