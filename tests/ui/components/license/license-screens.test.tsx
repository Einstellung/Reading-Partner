// The license gate's screens (src/ui/components/license): the skippable
// welcome/sign-in screen, Email OTP form, dismissible upgrade dialog, and the
// suspended account lock screen. Rendered against a fake gate; the live one is
// never started here. Run: bun test.

import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { useDom } from "../../../support/dom";
import type { ActionResult, LicenseGate } from "../../../../src/platform/license/gate";
import type { PurchasePath } from "../../../../src/platform/license/purchase-path";

const { cleanup, fireEvent, render, waitFor } = await useDom();
afterEach(cleanup);

const { EmailOtpForm } = await import("../../../../src/ui/components/license/EmailOtpForm");
const { LockScreen } = await import("../../../../src/ui/components/license/LockScreen");
const { SignInScreen } = await import("../../../../src/ui/components/license/SignInScreen");
const { UpgradeDialog } = await import("../../../../src/ui/components/license/UpgradeDialog");
const { OVERLAY_Z } = await import("../../../../src/ui/components/ui/overlay");
const { actionErrorKey, lockBodyKey, lockTitleKey } = await import(
  "../../../../src/ui/components/license/license-text"
);

function fakeGate(result: ActionResult = { ok: true }, path: PurchasePath = "store") {
  const pressed: string[] = [];
  const action = (name: string) => async () => {
    pressed.push(name);
    return result;
  };
  const gate: LicenseGate = {
    get: () => ({ view: "open", tier: "free", userId: "u1" }),
    upgradeOpen: () => true,
    openUpgrade: () => {
      pressed.push("openUpgrade");
    },
    closeUpgrade: () => {
      pressed.push("closeUpgrade");
    },
    purchasePath: () => path,
    refresh: action("refresh"),
    subscribe: () => () => {},
    start: () => () => {},
    recheck: async () => ({ view: "open", tier: "free", userId: "u1" }),
    retry: action("retry"),
    dismissWelcome: async () => {
      pressed.push("dismissWelcome");
    },
    requireImportSlot: async () => false,
    signIn: action("signIn"),
    requestEmailOtp: async (email) => {
      pressed.push(`otp:${email}`);
      return { ok: true };
    },
    verifyEmailOtp: async (email, code) => {
      pressed.push(`verify:${email}:${code}`);
      return { ok: true };
    },
    signOut: action("signOut"),
    deleteAccount: action("deleteAccount"),
    buy: action("buy"),
    restore: action("restore"),
  };
  return { gate, pressed };
}

const buttons = () =>
  [...document.querySelectorAll("button")].map((b) => b.textContent?.trim() ?? "");

const press = (label: string) =>
  fireEvent.click([...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label)!);

test("a suspended account shows delete and sign out on the lock rung", () => {
  render(<LockScreen reason="banned" gate={fakeGate().gate} />);
  expect(document.body.textContent).toContain("This account is suspended");
  expect(buttons()).toEqual(["Delete account", "Sign out"]);
  const page = document.querySelector('[data-slot="dialog-full-screen-content"]');
  const z = (page?.className ?? "").split(/\s+/).filter((c) => /^z-/.test(c));
  expect(z).toEqual([OVERLAY_Z.lock]);
  const rung = (name: keyof typeof OVERLAY_Z) => Number(/^z-\[?(\d+)/.exec(OVERLAY_Z[name])![1]);
  expect(rung("lock")).toBeGreaterThan(rung("anchored"));
  expect(rung("lockDialog")).toBeGreaterThan(rung("lock"));
});

test("delete asks first, on the rung above the lock page, then deletes", async () => {
  const { gate, pressed } = fakeGate();
  render(<LockScreen reason="banned" gate={gate} />);
  press("Delete account");
  expect(pressed).toEqual([]);
  const box = document.querySelector('[data-slot="alert-dialog-content"]');
  expect(box?.textContent).toContain("Delete your account?");
  expect((box?.className ?? "").split(/\s+/).filter((c) => /^z-/.test(c))).toEqual([OVERLAY_Z.lockDialog]);
  const confirm = [...box!.querySelectorAll("button")].find((b) => b.textContent === "Delete account")!;
  fireEvent.click(confirm);
  await waitFor(() => expect(pressed).toEqual(["deleteAccount"]));
});

test("the welcome screen shows legal links and lets the user skip into 1 free book", async () => {
  const { gate, pressed } = fakeGate();
  render(<SignInScreen gate={gate} googleAvailable appleAvailable emailAvailable />);
  expect(document.body.textContent).toContain("Welcome to Lumen");
  expect(document.body.textContent).toContain("Terms of Service");
  expect(document.body.textContent).toContain("Privacy Policy");
  press("Skip for now — try 1 book free");
  await waitFor(() => expect(pressed).toEqual(["dismissWelcome"]));
});

test("the native build can offer Apple without a Google client", async () => {
  const { gate } = fakeGate();
  const pressed: string[] = [];
  gate.signIn = async (provider) => {
    pressed.push(provider ?? "");
    return { ok: false, error: "cancelled" };
  };
  render(<SignInScreen gate={gate} googleAvailable={false} appleAvailable />);
  press("Continue with Apple");
  await waitFor(() => expect(pressed).toEqual(["apple"]));
  expect(document.body.textContent).not.toContain("That didn't work");
});

test("EmailOtpForm sends a code, verifies it, and surfaces errors", async () => {
  const calls: string[] = [];
  render(
    <EmailOtpForm
      requestCode={async (email) => {
        calls.push(`send:${email}`);
        return email.includes("@") ? { ok: true } : { ok: false, error: "invalid-email" };
      }}
      verifyCode={async (email, code) => {
        calls.push(`verify:${email}:${code}`);
        return code === "123456" ? { ok: true } : { ok: false, error: "invalid-code" };
      }}
      onSuccess={() => calls.push("done")}
    />,
  );
  const emailInput = document.querySelector('input[type="email"]') as HTMLInputElement;
  fireEvent.change(emailInput, { target: { value: "bad" } });
  press("Send code");
  await waitFor(() => expect(document.body.textContent).toContain("Enter a valid email address."));

  fireEvent.change(emailInput, { target: { value: "reader@example.com" } });
  press("Send code");
  await waitFor(() => expect(document.body.textContent).toContain("Enter the 6-digit code sent to reader@example.com"));

  const codeInput = document.querySelector('input[inputmode="numeric"]') as HTMLInputElement;
  fireEvent.change(codeInput, { target: { value: "000000" } });
  press("Verify & sign in");
  await waitFor(() => expect(document.body.textContent).toContain("That code didn't work."));

  fireEvent.change(codeInput, { target: { value: "123456" } });
  press("Verify & sign in");
  await waitFor(() => expect(calls).toContain("done"));
});

test("upgrade dialog asks signed-out users to sign in first, and can be dismissed", () => {
  const { gate, pressed } = fakeGate();
  render(<UpgradeDialog gate={gate} userId={null} googleAvailable emailAvailable />);
  expect(document.body.textContent).toContain("Unlock unlimited books with Lumen Pro");
  expect(document.body.textContent).toContain("Sign in first");
  press("Not now");
  expect(pressed).toEqual(["closeUpgrade"]);
});

test("upgrade dialog on web checkout shows Buy, then Refresh and browser note", async () => {
  const { gate, pressed } = fakeGate({ ok: true }, "web");
  render(<UpgradeDialog gate={gate} userId="u1" />);
  press("Buy · US$9.99");
  await waitFor(() => expect(document.body.textContent).toContain("Finish paying in your browser, then refresh."));
  press("Refresh");
  await waitFor(() => expect(pressed).toEqual(["buy", "refresh"]));
});

test("upgrade dialog with no purchase path shows note and Refresh", () => {
  render(<UpgradeDialog gate={fakeGate({ ok: true }, "none").gate} userId="u1" />);
  expect(document.body.textContent).toContain(
    "Buy in Lumen on iPhone, iPad or Android with the same account, then refresh.",
  );
  expect(buttons()).toContain("Refresh");
  expect(buttons()).not.toContain("Buy · US$9.99");
});

test("the sentences behind each state", () => {
  expect(lockTitleKey("banned")).toBe("shell.license.lock.bannedTitle");
  expect(lockBodyKey("banned")).toBe("shell.license.lock.bannedBody");
  expect(actionErrorKey("cancelled")).toBeNull();
  expect(actionErrorKey("pending")).toBe("shell.license.error.pending");
});

test("both shells mount the gate", () => {
  const src = join(dirname(fileURLToPath(import.meta.url)), "../../../../src");
  for (const shell of ["App.tsx", "PhoneApp.tsx"]) {
    expect(readFileSync(join(src, shell), "utf8")).toContain("<LicenseGate />");
  }
});
