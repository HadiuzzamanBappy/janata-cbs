/**
 * Master Verification Suite Runner
 * Runs all library verification scripts in sequence and produces a consolidated report.
 *
 * Usage:
 *   pnpm verify:all
 */

import { execSync } from "node:child_process";

interface SuiteResult {
  title: string;
  command: string;
  passed: boolean;
  durationMs: number;
}

const SUITES = [
  {
    title: "1. CBS Access Control & RIDASHL Capabilities (@/lib/cbs-access)",
    command: "pnpm exec tsx scripts/verify/verify-cbs-access.ts",
  },
  {
    title: "2. Form Delta Mutation Engine (@/lib/cbs-record)",
    command: "pnpm exec tsx scripts/verify/verify-cbs-record.ts",
  },
  {
    title: "3. CBS Form Spec & Compiler Engine (@/lib/cbs-form-spec)",
    command: "pnpm exec tsx scripts/verify/verify-cbs-form-spec.ts",
  },
  {
    title: "4. CBS Command Gateway & Alias Parser (@/lib/cbs-command)",
    command: "pnpm exec tsx scripts/verify/verify-cbs-command.ts",
  },
  {
    title: "5. CBS Client Wire Protocol & Payload Factories (@/lib/cbs-client)",
    command: "pnpm exec tsx scripts/verify/verify-cbs-client.ts",
  },
  {
    title: "6. CBS Wire Data Parsers & Serializers (@/lib/data-parsers)",
    command: "pnpm exec tsx scripts/verify/verify-data-parsers.ts",
  },
  {
    title: "7. CBS Domain Schemas (@/lib/data-schemas)",
    command: "pnpm exec tsx scripts/verify/verify-data-schemas.ts",
  },
  {
    title: "8. CBS Core Configuration & Environments (@/lib/core-config)",
    command: "pnpm exec tsx scripts/verify/verify-core-config.ts",
  },
  {
    title: "9. CBS Core Logger & PII Redaction (@/lib/core-logger)",
    command: "pnpm exec tsx scripts/verify/verify-core-logger.ts",
  },
  {
    title: "10. Core Banking Utilities & Localization (@/lib/core-utils)",
    command: "pnpm exec tsx scripts/verify/verify-core-utils.ts",
  },
  {
    title: "11. Infra Core REST Transport (@/lib/infra-core)",
    command: "pnpm exec tsx scripts/verify/verify-infra-core.ts",
  },
  {
    title: "12. Infra Redis & Spec Caching Engine (@/lib/infra-redis)",
    command: "pnpm exec tsx scripts/verify/verify-infra-redis.ts",
  },
  {
    title: "13. In-Memory Mock Core Engine & Database (@mock/db & @mock/core)",
    command: "pnpm exec tsx scripts/verify/verify-mock-core.ts",
  },
  {
    title: "14. CBS Screen Architecture & Capabilities (@/lib/cbs-screen)",
    command: "pnpm exec tsx scripts/verify/verify-cbs-screen.ts",
  },
  {
    title: "15. CBS Inquiry Spec & Compiler Engine (@/lib/cbs-inquiry-spec)",
    command: "pnpm exec tsx scripts/verify/verify-cbs-inquiry-spec.ts",
  },
  {
    title: "16. Architectural Layer & Barrel Boundaries (src/**)",
    command: "pnpm exec tsx scripts/verify/verify-layers.ts",
  },
  {
    title: "17. Client Stores & Providers (@/store)",
    command: "pnpm exec tsx scripts/verify/verify-store.ts",
  },
  {
    title: "18. React Hooks & Record Screens (@/hooks, @/components/cbs-screen)",
    command: "pnpm exec tsx scripts/verify/verify-hooks.ts",
  },
];

console.log("\n================================================================================");
console.log("       JANATA CBS MASTER VERIFICATION RUNNER                                      ");
console.log("================================================================================\n");

const results: SuiteResult[] = [];

for (const suite of SUITES) {
  process.stdout.write(`Executing: ${suite.title}... `);
  const start = Date.now();

  try {
    execSync(suite.command, {
      stdio: "pipe",
      cwd: process.cwd(),
      encoding: "utf-8",
    });
    const duration = Date.now() - start;
    console.log(`[PASS] (${duration}ms)`);
    results.push({
      title: suite.title,
      command: suite.command,
      passed: true,
      durationMs: duration,
    });
  } catch (err: unknown) {
    const duration = Date.now() - start;
    console.log(`[FAIL] (${duration}ms)`);
    const execErr = err as { stdout?: string | Buffer; stderr?: string | Buffer; message?: string };
    if (execErr.stdout) console.log(String(execErr.stdout));
    if (execErr.stderr) console.error(String(execErr.stderr));
    if (!execErr.stdout && !execErr.stderr && execErr.message) console.error(execErr.message);
    results.push({
      title: suite.title,
      command: suite.command,
      passed: false,
      durationMs: duration,
    });
  }
}

console.log("\n================================================================================");
console.log("                           CONSOLIDATED SUMMARY                                 ");
console.log("================================================================================");

let allPassed = true;
for (const r of results) {
  const status = r.passed ? "[PASS]" : "[FAIL]";
  console.log(`${status.padEnd(8)} ${r.title.padEnd(65)} (${r.durationMs}ms)`);
  if (!r.passed) allPassed = false;
}

console.log("================================================================================\n");

if (allPassed) {
  console.log(">>> SUCCESS: ALL CBS LIBRARIES AND PERMUTATIONS VALIDATED 100% CLEAN! <<<\n");
  process.exit(0);
} else {
  console.error(">>> FAILURE: ONE OR MORE SUITES FAILED VALIDATION! <<<\n");
  process.exit(1);
}
