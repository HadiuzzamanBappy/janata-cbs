import { z } from "zod";

/* -------------------------------------------------------------------------- */
/* Security Configuration Constants                                           */
/* -------------------------------------------------------------------------- */

/** Global CBS minimum password length invariant (Banking Standard: 8+ chars). */
export const MIN_PASSWORD_LENGTH = 8;

/* -------------------------------------------------------------------------- */
/* User Authentication & Credential Change Schemas (STRICT)                   */
/* -------------------------------------------------------------------------- */

/** Validates operator sign-on credentials submitted on the login screen. */
export const loginSchema = z
  .object({
    username: z.string().trim().min(1, "Username is required"),
    password: z.string().min(1, "Password is required"),
  })
  .strict();

export type LoginInput = z.infer<typeof loginSchema>;

/** Validates password rotation requests ('CPW') ensuring match, length, and complexity. */
export const changePasswordSchema = z
  .object({
    oldPassword: z.string().min(1, "Current password is required"),
    newPassword: z
      .string()
      .min(MIN_PASSWORD_LENGTH, `Minimum ${MIN_PASSWORD_LENGTH} characters required!`)
      .regex(/[A-Z]/, "At least 1 uppercase character required!")
      .regex(/[a-z]/, "At least 1 lowercase character required!")
      .regex(/\d/, "At least 1 digit required!")
      .regex(/[!@#$%^&*(),.?":{}|<>]/, "At least 1 special character required!"),
    confirmPassword: z.string().min(1, "Please confirm your new password"),
  })
  .strict()
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: "New password and confirm password do not match",
    path: ["confirmPassword"],
  });

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/* -------------------------------------------------------------------------- */
/* Universal Authenticated CBS User Profile & Session Contract                */
/* -------------------------------------------------------------------------- */

/**
 * `data` of the REST core's login reply: only the fields the session uses. Plain `z.object`, so
 * every other field the core sends is dropped. `userId` is the token's subject: it goes in the
 * context of every request and is the ID the core stamps as maker, so Four-Eyes compares like with
 * like. `user.signOnName` is only the login name; the core refuses a request that carries it.
 */
const requiredLoginText = (message: string) => z.string({ error: message }).trim().min(1, message);

export const coreLoginDataSchema = z.object({
  userId: requiredLoginText("The core's login reply has no userId"),
  user: z.object({
    userName: z.string().nullish(),
    branchCode: requiredLoginText("The core's login reply has no branchCode"),
    roleId: z.string().nullish(),
    timeOutMinutes: z.number().nullish(),
    txnDate: z.string().nullish(),
    initLogin: z.boolean().nullish(),
    commandLine: z.boolean().nullish(),
  }),
  userActivity: z.object({ isActive: z.boolean() }),
  authenticated: z.boolean(),
  jwtToken: requiredLoginText("The core's login reply has no token"),
});

/**
 * Universal authenticated CBS operator profile and session envelope, persisted in the server
 * session. `commandLine` and `initLogin` have no default here: the login parser sets both.
 */
export const currentUserSchema = z.object({
  userId: z.string().trim().min(1, "User ID is required"),
  branchCode: z.string().trim().min(1, "Branch Code is required"),
  fullName: z.string().default(""),
  userRole: z.array(z.string()).default([]),
  /** The user's record-function rights. The core doesn't send rights yet: the login parser gives every user all of them. */
  accessibility: z.array(z.string()),
  branchName: z.string().default(""),
  txnDate: z.string().default(""),
  commandLine: z.boolean(),
  initLogin: z.boolean(),
  userStatus: z.number().int().default(1),
  idleTimeoutMinutes: z.number().int().positive().optional(),
});

export type CurrentUser = z.infer<typeof currentUserSchema>;

/* -------------------------------------------------------------------------- */
/* Session Branch Update Contract (STRICT)                                    */
/* -------------------------------------------------------------------------- */

/** Validates POST /api/session branch change payload */
export const updateBranchSessionSchema = z
  .object({
    branchCode: z.string().trim().min(1, "Branch code is required"),
  })
  .strict();
