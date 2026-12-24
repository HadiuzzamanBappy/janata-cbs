"use client";

import * as React from "react";
import { cbsCommand } from "@/lib/cbs-command";
import { DEFAULT_AUTH_LEVEL } from "@/lib/data-schemas";

const CbsAuthLevelContext = React.createContext<number>(DEFAULT_AUTH_LEVEL);

/**
 * Publishes the screen's authorization level, parsed once from its command. A trailing comma
 * (`FC,`, `CUSTOMER,KYC,`) is level 0 (zero-auth); any other value only says "not zero-auth", as the
 * level is then the form's or the model's. `ScreenLoader` mounts this around every screen, so tabs,
 * popups, bespoke and dynamic screens all read the same value.
 */
export function CbsAuthLevelProvider({
  command,
  children,
}: {
  command: string;
  children: React.ReactNode;
}) {
  const authLevel = React.useMemo(() => cbsCommand.parse(command).authLevel, [command]);
  return <CbsAuthLevelContext.Provider value={authLevel}>{children}</CbsAuthLevelContext.Provider>;
}

/** The current screen's level: 0 on a zero-auth screen, else 1 (also outside a screen). */
export function useCbsAuthLevel(): number {
  return React.useContext(CbsAuthLevelContext);
}
