const { test, expect } = require('@playwright/test');

test('AI Manager opens and renders mocked request insights', async ({ page }) => {
  // This end-to-end test covers navigation, CRUD actions, retries, and five-language UI checks.
  // Give the full browser flow enough time on slower GitHub-hosted runners.
  test.setTimeout(90_000);
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: `
        const oldDate = new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString();
        const recentDate = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
        const requests = [
          { id: 'r1', service_type: 'Plumbing', description: 'Water is leaking under the kitchen sink.', status: 'pending', ai_category: 'Plumbing', ai_priority: 'high', ai_summary: 'Urgent leak reported', ai_processed_at: recentDate, created_at: oldDate, follow_up_completed: false, reviewed_at: null, customers: { name: 'Test High Priority' } },
          { id: 'r2', service_type: 'Electrical', description: 'The outlet is not working.', status: 'pending', ai_category: null, ai_priority: null, ai_summary: null, ai_processed_at: null, created_at: recentDate, customers: { name: 'Test Review Request' } },
          { id: 'r3', service_type: 'Heating', description: 'The completed heating repair.', status: 'completed', ai_category: 'Heating', ai_priority: 'high', ai_summary: 'Completed job', ai_processed_at: recentDate, created_at: oldDate, follow_up_completed: false, customers: { name: 'Completed Request' } }
        ];
        globalThis.__autonomiqTestState = { requests, updates: [], preferences: null, preferenceWrites: [], invokeCalls: 0, failNextInvoke: false, nextInvokeMode: null };
        function createClient() {
          const auth = {
            getSession: async () => ({ data: { session: { access_token: 'test-token', user: { id: 'test-user' } } } }),
            getUser: async () => ({ data: { user: { id: 'test-user' } } }),
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            signOut: async () => ({ error: null })
          };
          return {
            auth,
            functions: {
              invoke: async () => {
                const state = globalThis.__autonomiqTestState;
                state.invokeCalls += 1;
                const mode = state.nextInvokeMode;
                state.nextInvokeMode = null;
                if (state.failNextInvoke || mode === 'returned-error') {
                  state.failNextInvoke = false;
                  return { data: null, error: { message: 'Simulated temporary network failure' } };
                }
                if (mode === 'unsuccessful-result') {
                  return {
                    data: { success: false, error: 'Gemini quota temporarily unavailable' },
                    error: null
                  };
                }
                if (mode === 'rate-limit') {
                  return {
                    data: null,
                    error: { message: 'Rate limit exceeded (429). Retry later.' }
                  };
                }
                if (mode === 'unexpected-response') {
                  return { data: { unexpected: true }, error: null };
                }
                if (mode === 'thrown-exception') {
                  throw new Error('Simulated connection interruption');
                }
                return {
                  data: { success: true, analysis: { ai_priority: 'medium' } },
                  error: null
                };
              }
            },
            from(table) {
              const query = {
                filters: {},
                select() { return this; },
                eq(column, value) { this.filters[column] = value; return this; },
                gte(column, value) { this.filters[column] = value; return this; },
                lt(column, value) { this.filters[column] = value; return this; },
                order() { return this; },
                limit() { return this; },
                insert() { return this; },
                upsert(values) { this.upsertValues = values; return this; },
                update(values) { this.updateValues = values; return this; },
                delete() { return this; },
                maybeSingle: async () => ({ data: table === 'companies' ? { id: 'test-company', name: 'AUTONOMIQ Test Co' } : (table === 'user_preferences' ? globalThis.__autonomiqTestState.preferences : null), error: null }),
                single: async () => ({ data: { id: 'test-row' }, error: null }),
                then(resolve, reject) {
                  if (table === 'user_preferences' && this.upsertValues) {
                    globalThis.__autonomiqTestState.preferences = { ...this.upsertValues };
                    globalThis.__autonomiqTestState.preferenceWrites.push({ ...this.upsertValues });
                  }
                  if (table === 'service_requests' && this.updateValues) {
                    globalThis.__autonomiqTestState.updates.push({
                      values: { ...this.updateValues },
                      filters: { ...this.filters }
                    });
                    const target = requests.find(item => item.id === this.filters.id);
                    if (target) Object.assign(target, this.updateValues);
                  }
                  const data = table === 'service_requests' ? requests : [];
                  return Promise.resolve({ data, error: null }).then(resolve, reject);
                }
              };
              return query;
            }
          };
        }
        export { createClient };
      `
    })
  );

  await page.goto('http://127.0.0.1:4173', { waitUntil: 'networkidle' });
  await expect(page.locator('#dashboard')).not.toHaveClass(/hidden/);
  await page.getByRole('button', { name: 'AI Manager' }).click();

  await expect(page.locator('#aiManagerView')).not.toHaveClass(/hidden/);
  await expect(page.locator('#aiHighPriorityCount')).toHaveText('1');
  await expect(page.locator('#aiOverdueCount')).toHaveText('1');
  await expect(page.locator('#aiUnanalyzedCount')).toHaveText('1');
  await expect(page.locator('#aiOpenCount')).toHaveText('2');
  await expect(page.locator('#aiPriorityList')).toContainText('Test High Priority');
  await expect(page.locator('#aiFollowUpList')).toContainText('Test High Priority');
  await expect(page.locator('#aiOpportunityList')).toContainText('Test Review Request');
  await page.getByRole('button', { name: 'Mark as reviewed' }).click();
  await expect(page.locator('#aiOpportunityList')).not.toContainText('Test Review Request');
  const reviewResult = await page.evaluate(() => {
    const request = globalThis.__autonomiqTestState.requests.find(item => item.id === 'r2');
    const update = globalThis.__autonomiqTestState.updates.find(item => item.filters.id === 'r2');
    return { request, update };
  });
  expect(reviewResult.request.status).toBe('pending');
  expect(reviewResult.request.reviewed_at).toBeTruthy();
  expect(reviewResult.request.reviewed_by).toBe('test-user');
  expect(reviewResult.update.filters.company_id).toBe('test-company');
  expect(reviewResult.update.values.reviewed_by).toBe('test-user');

  await page.getByRole('button', { name: 'Mark follow-up as completed' }).click();
  await expect(page.locator('#aiOverdueCount')).toHaveText('0');
  const followUpResult = await page.evaluate(() => {
    const request = globalThis.__autonomiqTestState.requests.find(item => item.id === 'r1');
    const update = globalThis.__autonomiqTestState.updates.find(item => item.filters.id === 'r1');
    return { request, update };
  });
  expect(followUpResult.request.status).toBe('pending');
  expect(followUpResult.request.follow_up_completed).toBe(true);
  expect(followUpResult.request.follow_up_completed_at).toBeTruthy();
  expect(followUpResult.update.filters.company_id).toBe('test-company');
  await expect(page.locator('#aiPriorityList')).toContainText('Original request: Water is leaking under the kitchen sink.');
  await page.getByRole('button', { name: 'Open in Requests' }).first().click();
  await expect(page.locator('#requestsView')).not.toHaveClass(/hidden/);
  await expect(page.locator('tr[data-request-id="r1"]')).toBeVisible();
  await page.getByRole('button', { name: 'AI Manager' }).click();
  await expect(page.locator('#aiManagerView')).toBeVisible();
  await page.screenshot({ path: 'artifacts/ai-manager-desktop.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#aiManagerView')).toBeVisible();
  const mobileWidths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth,
    navButtons: Array.from(document.querySelectorAll('.sidebar .nav-button')).map(button => {
      const rect = button.getBoundingClientRect();
      return { top: rect.top, height: rect.height };
    }),
    sidebar: (() => {
      const element = document.querySelector('.sidebar');
      return { clientWidth: element.clientWidth, scrollWidth: element.scrollWidth, overflowX: getComputedStyle(element).overflowX };
    })()
  }));
  expect(mobileWidths.page).toBeLessThanOrEqual(mobileWidths.viewport);
  expect(mobileWidths.sidebar.overflowX).toBe('auto');
  expect(mobileWidths.sidebar.scrollWidth).toBeGreaterThan(mobileWidths.sidebar.clientWidth);
  expect(Math.max(...mobileWidths.navButtons.map(item => item.top)) - Math.min(...mobileWidths.navButtons.map(item => item.top))).toBeLessThanOrEqual(2);
  await page.screenshot({ path: 'artifacts/ai-manager-mobile.png', fullPage: true });

  await page.getByRole('button', { name: 'Refresh insights' }).click();
  await expect(page.locator('#aiHighPriorityCount')).toHaveText('1');

  await page.evaluate(() => {
    globalThis.__autonomiqTestState.failNextInvoke = true;
  });
  await page.locator('.nav-button[data-view="requestsView"]').click();
  const retryButton = page.getByRole('button', { name: 'Analyze with AI' }).first();
  await retryButton.click();
  const retry = page.getByRole('button', { name: 'Retry analysis' }).first();
  await expect(retry).toBeEnabled();
  await expect(page.locator('#leadMessage')).toContainText('Simulated temporary network failure');

  await retry.click();
  await expect(page.locator('#leadMessage')).toContainText('Request analyzed successfully.');
  const invocationCount = await page.evaluate(() => globalThis.__autonomiqTestState.invokeCalls);
  expect(invocationCount).toBe(2);

  await page.evaluate(() => {
    globalThis.__autonomiqTestState.nextInvokeMode = 'unsuccessful-result';
  });
  await page.getByRole('button', { name: 'Analyze with AI' }).first().click();
  const quotaRetry = page.getByRole('button', { name: 'Retry analysis' }).first();
  await expect(quotaRetry).toBeEnabled();
  await expect(page.locator('#leadMessage')).toContainText('Gemini quota temporarily unavailable');
  await quotaRetry.click();
  await expect(page.locator('#leadMessage')).toContainText('Request analyzed successfully.');

  await page.evaluate(() => {
    globalThis.__autonomiqTestState.nextInvokeMode = 'thrown-exception';
  });
  await page.getByRole('button', { name: 'Analyze with AI' }).first().click();
  const connectionRetry = page.getByRole('button', { name: 'Retry analysis' }).first();
  await expect(connectionRetry).toBeEnabled();
  await expect(page.locator('#leadMessage')).toContainText('Check your connection and retry.');
  await connectionRetry.click();
  await expect(page.locator('#leadMessage')).toContainText('Request analyzed successfully.');

  const finalInvocationCount = await page.evaluate(() => globalThis.__autonomiqTestState.invokeCalls);
  expect(finalInvocationCount).toBe(6);

  // Interface language is stored against the signed-in account, not only this browser.
  await page.locator('.nav-button[data-view="settingsView"]').click();
  await page.locator('#interfaceLanguage').selectOption('es');
  await expect(page.locator('.nav-button[data-view="dashboardView"]')).toHaveText('Panel');
  const savedPreference = await page.evaluate(() => globalThis.__autonomiqTestState.preferences);
  expect(savedPreference).toEqual({ user_id: 'test-user', interface_language: 'es' });

  // Verify the primary navigation is translated in all supported interface languages.
  const languageChecks = [
    ['en', 'Dashboard'],
    ['es', 'Panel'],
    ['fr', 'Tableau de bord'],
    ['it', 'Dashboard'],
    ['de', 'Übersicht']
  ];
  for (const [language, expectedLabel] of languageChecks) {
    await page.locator('#interfaceLanguage').selectOption(language);
    await expect(page.locator('.nav-button[data-view="dashboardView"]')).toHaveText(expectedLabel);
  }

  // Return to English before exercising the English-labelled request form.
  await page.locator('#interfaceLanguage').selectOption('en');
  // Return to the Dashboard so the new-request form is visible and interactable.
  await page.locator('.nav-button[data-view="dashboardView"]').click();
  await expect(page.locator('#dashboardView')).toBeVisible();

  // A request must remain saved even when automatic AI analysis returns a failure.
  await page.evaluate(() => {
    globalThis.__autonomiqTestState.nextInvokeMode = 'unsuccessful-result';
  });
  await page.locator('#customerName').fill('Automatic analysis quota test');
  await page.locator('#service').selectOption({ label: 'Plumbing' });
  await page.locator('#details').fill('The kitchen tap is leaking slowly.');
  await page.locator('#leadForm').evaluate(form => form.requestSubmit());
  await expect(page.locator('#leadMessage')).toContainText(
    'Request saved, but automatic analysis failed.'
  );

  // A thrown connection error must produce the same safe fallback.
  await page.evaluate(() => {
    globalThis.__autonomiqTestState.nextInvokeMode = 'thrown-exception';
  });
  await page.locator('#customerName').fill('Automatic analysis connection test');
  await page.locator('#service').selectOption({ label: 'Plumbing' });
  await page.locator('#details').fill('The bathroom tap is dripping slowly.');
  await page.locator('#leadForm').evaluate(form => form.requestSubmit());
  await expect(page.locator('#leadMessage')).toContainText(
    'Request saved, but automatic analysis failed.'
  );

  const automaticInvocationCount = await page.evaluate(() => globalThis.__autonomiqTestState.invokeCalls);
  expect(automaticInvocationCount).toBe(8);

  // A rate-limit response should remain recoverable and allow a later retry.
  await page.evaluate(() => {
    globalThis.__autonomiqTestState.nextInvokeMode = 'rate-limit';
  });
  await page.locator('.nav-button[data-view="requestsView"]').click();
  await page.getByRole('button', { name: 'Analyze with AI' }).first().click();
  const rateLimitRetry = page.getByRole('button', { name: 'Retry analysis' }).first();
  await expect(rateLimitRetry).toBeEnabled();
  await expect(page.locator('#leadMessage')).toContainText('429');
  await rateLimitRetry.click();
  await expect(page.locator('#leadMessage')).toContainText('Request analyzed successfully.');

  // An unexpected but valid JSON shape must not be treated as a successful analysis.
  await page.evaluate(() => {
    globalThis.__autonomiqTestState.nextInvokeMode = 'unexpected-response';
  });
  await page.getByRole('button', { name: 'Analyze with AI' }).first().click();
  const unexpectedRetry = page.getByRole('button', { name: 'Retry analysis' }).first();
  await expect(unexpectedRetry).toBeEnabled();
  await expect(page.locator('#leadMessage')).toContainText('Analysis failed. You can retry.');
  await unexpectedRetry.click();
  await expect(page.locator('#leadMessage')).toContainText('Request analyzed successfully.');

  const hardenedInvocationCount = await page.evaluate(() => globalThis.__autonomiqTestState.invokeCalls);
  expect(hardenedInvocationCount).toBe(12);

  // Verify interface and dynamically rendered AI Manager text in all supported languages.
  const languageCases = [
    { code: 'en', nav: 'AI Manager', title: 'AI Manager', refresh: 'Refresh insights', open: 'Open in Requests' },
    { code: 'es', nav: 'Gestor IA', title: 'Gestor de IA', refresh: 'Actualizar análisis', open: 'Abrir en Solicitudes' },
    { code: 'fr', nav: 'Gestionnaire IA', title: 'Gestionnaire IA', refresh: 'Actualiser les analyses', open: 'Ouvrir les demandes' },
    { code: 'it', nav: 'Gestore IA', title: 'Gestore IA', refresh: 'Aggiorna analisi', open: 'Apri richieste' },
    { code: 'de', nav: 'KI-Manager', title: 'KI-Manager', refresh: 'Einblicke aktualisieren', open: 'Anfragen öffnen' }
  ];

  for (const language of languageCases) {
    await page.locator('.nav-button[data-view="settingsView"]').click();
    await page.locator('#interfaceLanguage').selectOption(language.code);
    await expect(page.locator('html')).toHaveAttribute('lang', language.code);
    await expect(page.locator('.nav-button[data-view="aiManagerView"]')).toContainText(language.nav);
    await page.locator('.nav-button[data-view="aiManagerView"]').click();
    await expect(page.locator('#aiManagerView h2')).toHaveText(language.title);
    await expect(page.locator('#refreshAiManager')).toHaveText(language.refresh);
    await expect(page.locator('#aiPriorityList')).toContainText(language.open);
  }

  // Capture every primary module at desktop and mobile widths, and guard against page-level overflow.
  await page.locator('.nav-button[data-view="settingsView"]').click();
  await page.locator('#interfaceLanguage').selectOption('en');
  await page.setViewportSize({ width: 1440, height: 1000 });
  const modules = [
    ['dashboardView', 'dashboard'],
    ['customersView', 'customers'],
    ['requestsView', 'requests'],
    ['aiManagerView', 'ai-manager'],
    ['automationsView', 'automations'],
    ['calendarView', 'calendar'],
    ['analyticsView', 'analytics'],
    ['settingsView', 'settings']
  ];

  for (const [view, name] of modules) {
    await page.locator(`.nav-button[data-view="${view}"]`).click();
    await expect(page.locator(`#${view}`)).toBeVisible();
    await page.screenshot({ path: `artifacts/interface-${name}-desktop.png`, fullPage: true });
  }

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [view, name] of modules) {
    await page.locator(`.nav-button[data-view="${view}"]`).click();
    await expect(page.locator(`#${view}`)).toBeVisible();
    const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(pageWidth, `Unexpected page-level horizontal overflow in ${view}`).toBeLessThanOrEqual(391);
    await page.screenshot({ path: `artifacts/interface-${name}-mobile.png`, fullPage: true });
  }

  // Visit all eight modules in every supported locale, not only the AI Manager.
  const allLocales = ['en', 'es', 'fr', 'it', 'de'];
  for (const locale of allLocales) {
    await page.locator('.nav-button[data-view="settingsView"]').click();
    await page.locator('#interfaceLanguage').selectOption(locale);
    await expect(page.locator('html')).toHaveAttribute('lang', locale);

    for (const [view, name] of modules) {
      const nav = page.locator(`.nav-button[data-view="${view}"]`);
      await expect(nav).toBeVisible();
      await nav.click();
      const section = page.locator(`#${view}`);
      await expect(section).toBeVisible();
      const heading = section.locator('h2').first();
      await expect(heading).toBeVisible();
      await expect(heading).not.toBeEmpty();
      const translationAudit = await section.evaluate(element => ({
        emptyTranslatedNodes: [...element.querySelectorAll('[data-i18n]')]
          .filter(node => !node.textContent.trim()).length,
        untranslatedKeyLeaks: [...element.querySelectorAll('[data-i18n]')]
          .filter(node => node.textContent.trim() === node.getAttribute('data-i18n')).length,
        language: document.documentElement.lang
      }));
      expect(translationAudit.language, `${name} language attribute`).toBe(locale);
      expect(translationAudit.emptyTranslatedNodes, `${name} has empty translated text in ${locale}`).toBe(0);
      expect(translationAudit.untranslatedKeyLeaks, `${name} exposes translation keys in ${locale}`).toBe(0);
    }
  }
});
