/**
 * Who is signed in, in the order a user meets it: the login form, the core's login reply, the
 * user kept in the session, the branch switch and the password change.
 */

import { z } from "zod";

/** The login form, checked in the browser and again by `/api/login`. */
export const loginSchema = z.strictObject({
  username: z.string().trim().min(1, "Username is required"),
  password: z.string().min(1, "Password is required"),
});
export type LoginInput = z.infer<typeof loginSchema>;

const requiredLoginText = (message: string) => z.string({ error: message }).trim().min(1, message);

/**
 * `data` of the core's login reply: only the fields the session uses; every other field is
 * dropped. `userId` is the token's subject: it goes in the context of every request and is the
 * ID the core stamps as maker, so Four-Eyes compares like with like. `user.signOnName` is only
 * the login name; the core refuses a request that carries it.
 */
export const coreLoginDataSchema = z.object({
  userId: requiredLoginText("The core's login reply has no userId"),
  user: z.object({
    userName: z.string().trim().nullish(),
    branchCode: requiredLoginText("The core's login reply has no branchCode"),
    roleId: z.string().trim().nullish(),
    timeOutMinutes: z.number().nullish(),
    txnDate: z.string().trim().nullish(),
    initLogin: z.boolean().nullish(),
    commandLine: z.boolean().nullish(),
  }),
  userActivity: z.object({ isActive: z.boolean() }),
  authenticated: z.boolean(),
  jwtToken: requiredLoginText("The core's login reply has no token"),
});

/**
 * The signed-in user, kept in the server session. Only active users get one. The login parser
 * fills every field (its defaults live there); the branch switcher reads it back from `/api/session`.
 */
export const currentUserSchema = z.object({
  userId: z.string().trim().min(1, "User ID is required"),
  branchCode: z.string().trim().min(1, "Branch Code is required"),
  /** Empty until a branch switch reads it from the core. */
  branchName: z.string(),
  fullName: z.string(),
  userRole: z.array(z.string()),
  /**
   * The user's record-function rights. The core doesn't send rights yet: the login parser gives
   * every user all of them.
   */
  accessibility: z.array(z.string()),
  txnDate: z.string(),
  /** Whether the user may type commands. */
  commandLine: z.boolean(),
  /** Whether the user must change their password before working. */
  initLogin: z.boolean(),
  /** Idle minutes before logout, from the core; missing = `NEXT_PUBLIC_LOGOUT_TIME`. */
  idleTimeoutMinutes: z.number().int().positive().optional(),
});
export type CurrentUser = z.infer<typeof currentUserSchema>;

/** The branch switcher's request to `/api/session`. */
export const updateBranchSessionSchema = z.strictObject({
  branchCode: z.string().trim().min(1, "Branch code is required"),
});

const MIN_PASSWORD_LENGTH = 8;

/**
 * The rules a new password must pass. `changePasswordSchema` enforces them on submit and the
 * change-password form shows them as a live checklist, so both read this one list.
 */
export const PASSWORD_RULES = [
  {
    id: "length",
    label: `At least ${MIN_PASSWORD_LENGTH} characters`,
    test: (value: string) => value.length >= MIN_PASSWORD_LENGTH,
  },
  {
    id: "upper",
    label: "One uppercase letter (A–Z)",
    test: (value: string) => /[A-Z]/.test(value),
  },
  {
    id: "lower",
    label: "One lowercase letter (a–z)",
    test: (value: string) => /[a-z]/.test(value),
  },
  { id: "digit", label: "One number (0–9)", test: (value: string) => /\d/.test(value) },
  {
    id: "special",
    label: "One special character (anything but a letter or number)",
    test: (value: string) => /[^A-Za-z0-9]/.test(value),
  },
] as const;

/**
 * The change-password form, checked in the browser. `/api/change-password` answers 501 until the
 * core offers a password change; then it checks the body with this schema too.
 */
export const changePasswordSchema = z
  .strictObject({
    oldPassword: z.string().min(1, "Current password is required"),
    newPassword: z.string().superRefine((value, ctx) => {
      for (const rule of PASSWORD_RULES) {
        if (!rule.test(value)) ctx.addIssue({ code: "custom", message: rule.label });
      }
    }),
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New password and confirm password do not match",
    path: ["confirmPassword"],
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
