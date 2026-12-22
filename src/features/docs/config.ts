import { Shield } from "lucide-react";
import type { NavGroup } from "./types";

/**
 * Developer portal navigation. Every `href` must resolve to an existing
 * `docs/devs/<path>.md` file (see `readDocFile`); add an entry only when its page exists.
 */
export const DEV_NAV_GROUPS: NavGroup[] = [
  {
    id: "01-engineering",
    title: "01. Engineering Reference",
    icon: Shield,
    items: [
      {
        label: "Project Tree",
        href: "/devs/PROJECT_TREE",
        keywords: ["tree", "folder", "structure", "layers", "modules"],
      },
      {
        label: "Project Roadmap",
        href: "/devs/PROJECT_ROADMAP",
        keywords: ["roadmap", "onboarding", "walkthrough", "learning", "levels", "request path"],
      },
      {
        label: "Layer-by-Layer Code Review",
        href: "/devs/LAYER_REVIEW",
        keywords: [
          "review",
          "audit",
          "checklist",
          "layers",
          "scalable",
          "maintainable",
          "quality",
          "security",
        ],
      },
      {
        label: "Core Contract",
        href: "/devs/CORE_CONTRACT",
        keywords: ["core", "contract", "wire", "status code", "record status", "audit", "finxcore"],
      },
      {
        label: "Production Operations",
        href: "/devs/PRODUCTION_OPERATIONS",
        keywords: [
          "production",
          "cache",
          "redis",
          "clear",
          "api",
          "token",
          "lockout",
          "outage",
          "deploy",
        ],
      },
    ],
  },
];

/**
 * Officer manual navigation. Every `href` must resolve to an existing
 * `docs/manual/<path>.md` file. No manual pages beyond the portal README exist yet.
 */
export const MANUAL_NAV_GROUPS: NavGroup[] = [];
