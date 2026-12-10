import {
  CBS_EDIT_MODE,
  CBS_FUNCTION_CODES,
  CBS_IDLE_MODE,
  CBS_VIEW_MODE,
  type CbsCommandLetter,
  CbsRecordFunction,
  type CbsScreenMode,
  openFunctionOfLetter,
} from "@/types";
import { resolveCommandAlias, resolveCommandTitle } from "../registry/alias";
import type { CommandHandler, ParsedCommand } from "../types";

export class FormCommandHandler implements CommandHandler {
  readonly type = "FORM" as const;

  canHandle(): boolean {
    return true; // Default fallback for all forms and screens
  }

  parse(raw: string, _upper: string): ParsedCommand {
    const trimmed = raw.trim();

    // Whitespace tokenization
    const rawTokens = trimmed.split(/\s+/);
    const firstToken = rawTokens[0].toUpperCase();
    const remainingTokens = rawTokens.slice(1);

    // 1. Resolve Application, Version, and Comma Auto-Auth Mode (Level 0)
    let app = firstToken;
    let version: string | undefined;
    let authLevel = 1;

    if (firstToken.endsWith(",")) {
      // Trailing comma indicates Level 0 (zero-auth)
      authLevel = 0;
      const withoutComma = firstToken.slice(0, -1);
      if (withoutComma.includes(",")) {
        const parts = withoutComma.split(",");
        app = parts[0];
        version = parts.slice(1).join(",");
      } else {
        app = withoutComma;
        version = "";
      }
    } else if (firstToken.includes(",")) {
      // Comma without trailing comma indicates Version under standard Level 1 (e.g. "USERS,VIP", "USERS,I")
      const parts = firstToken.split(",");
      app = parts[0];
      version = parts.slice(1).join(",");
    }

    if (!app || app.startsWith(",") || firstToken.includes(",,")) {
      return {
        raw: trimmed,
        isValid: false,
        error: `Invalid application or command syntax: "${firstToken}"`,
        type: "FORM",
        application: "",
        title: "",
        authLevel: 1,
        screenMode: CBS_IDLE_MODE,
      };
    }

    const resolvedApp = resolveCommandAlias(app);
    const baseTitle = resolveCommandTitle(resolvedApp) || resolvedApp;
    const appTitle = version ? `${baseTitle},${version}` : baseTitle;

    // 2. Parse Function Code and Record ID from remaining arguments
    let functionCode: CbsCommandLetter | undefined;
    let recordId: string | undefined;

    if (remainingTokens.length > 0) {
      const token1 = remainingTokens[0].toUpperCase();
      if (CBS_FUNCTION_CODES.includes(token1 as CbsCommandLetter)) {
        functionCode = token1 as CbsCommandLetter;
        recordId = remainingTokens.slice(1).join(" ").trim() || undefined;
      } else if (token1.length === 1 && /^[A-Z]$/.test(token1)) {
        // Single letter argument that is NOT a valid CBS function code (e.g. 'X', 'Z')
        return {
          raw: trimmed,
          isValid: false,
          error: `Unrecognized function code "${token1}". Valid CBS function codes are: ${CBS_FUNCTION_CODES.join(", ")}.`,
          type: "FORM",
          application: resolvedApp,
          title: appTitle,
          authLevel,
          screenMode: CBS_IDLE_MODE,
        };
      } else {
        // Standard command without function code: arguments represent the record ID
        recordId = remainingTokens.join(" ").trim();
      }
    }

    // Screen state asked for: with a record ID, `I` opens EDIT (`GET` + `I`) and any other letter,
    // or none, opens VIEW with the letter's open function; without one (bare model, zero-auth
    // comma, or a letter only) the form opens in IDLE on the record lookup.
    const screenMode: CbsScreenMode = !recordId
      ? CBS_IDLE_MODE
      : openFunctionOfLetter(functionCode) === CbsRecordFunction.INSERT
        ? CBS_EDIT_MODE
        : CBS_VIEW_MODE;
    const displayTitle = recordId ? `${appTitle} #${recordId}` : appTitle;

    return {
      raw: trimmed,
      isValid: true,
      type: "FORM",
      application: resolvedApp,
      title: displayTitle,
      target: resolvedApp,
      version,
      authLevel,
      functionCode,
      recordId,
      screenMode,
    };
  }
}
