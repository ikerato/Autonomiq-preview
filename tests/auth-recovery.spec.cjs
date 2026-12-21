const { test, expect } = require('@playwright/test');

const mockSupabase = `
globalThis.__authRecoveryState = { callback: null, resetCalls: [], updatedPasswords: [], signOutCalls: 0 };
function createClient() {
  const state = globalThis.__authRecoveryState;
  return {
    auth: {
      getSession: async () => ({ data: { session: null } }),
      resetPasswordForEmail: async (email, options) => {
        state.resetCalls.push({ email, redirectTo: options.redirectTo });
        return { error: null };
      },
      updateUser: async ({ password }) => {
        state.updatedPasswords.push(password);
        return { error: null };
      },
      signOut: async () => { state.signOutCalls += 1; return { error: null }; },
      onAuthStateChange: callback => {
        state.callback = callback;
        return { data: { subscription: { unsubscribe() {} } } };
      }
    }
  };
}
export { createClient };
`;

async function mockSupabaseModule(page) {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm', route =>
    route.fulfill({ status: 200, contentType: 'application/javascript', body: mockSupabase })
  );
}

test('password reset request uses the exact deployed app URL as redirect target', async ({ page }) => {
  await mockSupabaseModule(page);
  await page.goto('http://127.0.0.1:4173/', { waitUntil: 'networkidle' });
  await page.evaluate(() => history.replaceState({}, document.title, '/Autonomiq/'));
  await page.locator('#email').fill('qa@example.com');
  await page.locator('#resetPasswordButton').click();

  await expect(page.locator('#authMessage')).toContainText('password reset link has been sent');
  const state = await page.evaluate(() => globalThis.__authRecoveryState);
  expect(state.resetCalls).toHaveLength(1);
  expect(state.resetCalls[0].email).toBe('qa@example.com');
  expect(state.resetCalls[0].redirectTo).toBe('http://127.0.0.1:4173/Autonomiq/');
});

test('PASSWORD_RECOVERY event opens the password form and updates the password safely', async ({ page }) => {
  await mockSupabaseModule(page);
  await page.goto('http://127.0.0.1:4173/#type=recovery', { waitUntil: 'networkidle' });
  await page.evaluate(() => history.replaceState({}, document.title, '/Autonomiq/#type=recovery'));
  await page.evaluate(() => globalThis.__authRecoveryState.callback('PASSWORD_RECOVERY', null));

  await expect(page.locator('#passwordRecoverySection')).toBeVisible();
  await page.locator('#newPassword').fill('new-safe-password');
  await page.locator('#confirmNewPassword').fill('different-password');
  await page.locator('#passwordRecoveryForm').evaluate(form => form.requestSubmit());
  await expect(page.locator('#passwordRecoveryMessage')).toContainText('passwords do not match');

  await page.locator('#confirmNewPassword').fill('new-safe-password');
  await page.locator('#passwordRecoveryForm').evaluate(form => form.requestSubmit());
  await expect(page.locator('#authSection')).toBeVisible();
  await expect(page.locator('#authMessage')).toContainText('Password updated');
  const state = await page.evaluate(() => globalThis.__authRecoveryState);
  expect(state.updatedPasswords).toEqual(['new-safe-password']);
  expect(state.signOutCalls).toBe(1);
});
