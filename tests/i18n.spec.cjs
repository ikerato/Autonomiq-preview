const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
const preferencesMigration = fs.readFileSync(
  path.join(process.cwd(), 'supabase/migrations/202612200003_user_interface_preferences.sql'),
  'utf8'
);

test('user preferences migration enforces per-user RLS and supported locales', async () => {
  expect(preferencesMigration).toContain('user_id uuid primary key references auth.users(id) on delete cascade');
  expect(preferencesMigration).toContain("check (interface_language in ('en', 'es', 'fr', 'it', 'de'))");
  expect(preferencesMigration).toContain('alter table public.user_preferences enable row level security');
  expect(preferencesMigration).toContain('using (user_id = auth.uid())');
  expect(preferencesMigration).toContain('with check (user_id = auth.uid())');
  expect(preferencesMigration).toContain('to authenticated');
  expect(preferencesMigration).not.toContain('to anon');
});

test('every translation key is present in all five supported languages', async () => {
  const start = source.indexOf('const interfaceTranslations =');
  const end = source.indexOf('function tr(', start);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  const dictionariesSource = source.slice(start, end) + '\n' +
    'globalThis.__i18nDictionaries = { interfaceTranslations, extendedInterfaceTranslations, finalViewTranslations };';
  const sandbox = {};
  vm.runInNewContext(dictionariesSource, sandbox);
  const dictionaries = sandbox.__i18nDictionaries;
  const languages = ['en', 'es', 'fr', 'it', 'de'];
  const merged = Object.fromEntries(languages.map(language => [
    language,
    Object.assign({}, dictionaries.interfaceTranslations[language],
      dictionaries.extendedInterfaceTranslations[language],
      dictionaries.finalViewTranslations[language])
  ]));
  const allKeys = new Set(languages.flatMap(language => Object.keys(merged[language])));
  const missing = Object.fromEntries(languages.map(language => [
    language, [...allKeys].filter(key => !merged[language][key])
  ]));
  expect(missing).toEqual({ en: [], es: [], fr: [], it: [], de: [] });
  const runtimeKeys = [...source.matchAll(/tr\(['"]([^'"]+)['"]/g)].map(match => match[1]);
  for (const language of languages) {
    for (const key of runtimeKeys) expect(merged[language][key], 'Missing runtime translation ' + key + ' in ' + language).toBeTruthy();
  }
});

test('dynamic interface message keys are translated in all five locales', async () => {
  const start = source.indexOf('const interfaceTranslations =');
  const end = source.indexOf('function tr(', start);
  const dictionariesSource = source.slice(start, end) + '\n' +
    'globalThis.__i18nDictionaries = { interfaceTranslations, extendedInterfaceTranslations, finalViewTranslations };';
  const sandbox = {};
  vm.runInNewContext(dictionariesSource, sandbox);
  const dictionaries = sandbox.__i18nDictionaries;
  const requiredKeys = [
    'companyLoadFailedPrefix','responseWaitFailedPrefix','requestsLoadFailedPrefix',
    'requestStatusUpdateFailed','requestStatusUpdated','requestReplySaveFailed',
    'requestReplyUpdated','customersLoadFailed','customerNameRequired','customerUpdated',
    'comingSoon','requiredFields','appointmentSaving','appointmentSaveFailedPrefix',
    'appointmentSaved','companyNameRequired','companyNameUpdated','signingIn',
    'creatingAccount','confirmAccountEmail','accountCreated','creatingCompany',
    'pleaseLogInAgain','savingRequest','requestSavedAnalyzing','requestSavedAnalyzed',
    'notificationsLoadFailed','noNewNotifications','upcomingAppointmentsLoadFailed',
    'noUpcomingAppointments','customerProfileLoadFailed','customerActivityLoadFailed',
    'customerRequestsCheckFailed','customerDeleteBlocked','customerDeleteConfirm',
    'customerDeleteFailedPrefix','appointmentUpdateFailedPrefix','companyPrefix',
    'emailPrefix','phonePrefix','customerFallback','serviceFallback','profileView',
    'deleteAction','companySaveFailedPrefix','authErrorPrefix','companyCreateFailedPrefix',
    'customerCreateFailedPrefix','followUpsLoadFailedPrefix','noServiceRequestsYet',
    'noAppointmentsYet','noCustomersRegistered','refreshing','refreshInsights',
    'refreshFollowUps','refreshReminders','aiConnectionFailed','aiConnectionSuccess',
    'analysisSuccess','requestSaveFailedPrefix','accountCreateFailedPrefix',
        'updatingPassword','passwordResetEmailSent','passwordResetEmailFailedPrefix','newPasswordTitle','newPasswordLabel','confirmNewPasswordLabel','passwordsDoNotMatch','passwordMinLength','updatePassword','passwordUpdated','passwordUpdateFailedPrefix','resetPassword','resetPasswordHelp','sendResetLink','requestingPasswordReset',
    'languageSaveFailedPrefix','requestWaitingForCustomer','customerReminderRemoved',
    'requestSavedAnalysisFailed','analysisFailedWithDetailPrefix','analysisFailedSuffix','analysisFailedRetry'
  ];
  for (const language of ['en','es','fr','it','de']) {
    const merged = Object.assign({}, dictionaries.interfaceTranslations[language],
      dictionaries.extendedInterfaceTranslations[language],
      dictionaries.finalViewTranslations[language]);
    for (const key of requiredKeys) {
      expect(merged[key], 'Missing dynamic message ' + key + ' in ' + language).toBeTruthy();
    }
  }
});

test('dynamic message and alert calls do not contain untranslated string literals', async () => {
  const runtimeSource = source.slice(source.indexOf('function tr('));
  expect(runtimeSource).not.toMatch(/message\(\s*['"][^'"]+['"]\s*,\s*['"][A-Za-zÀ-ÿ]/);
  expect(runtimeSource).not.toMatch(/alert\(\s*['"][A-Za-zÀ-ÿ]/);
  expect(runtimeSource).not.toMatch(/confirm\(\s*['"][A-Za-zÀ-ÿ]/);
});

test('deployed Edge Function endpoint slug is consistent in frontend and every deployed test', async () => {
  const deployedSlug = 'autonomiq-ai';
  expect(source).toContain("'autonomiq-ai'");
  const testFiles = fs.readdirSync(path.join(process.cwd(), 'tests'))
    .filter(file => file.endsWith('.spec.cjs'));
  for (const file of testFiles) {
    const content = fs.readFileSync(path.join(process.cwd(), 'tests', file), 'utf8');
    if (file.includes('deployed-edge-function')) {
      expect(content, 'Deployed endpoint slug mismatch in ' + file).toContain(deployedSlug);
    }
  }
  const integrationTest = fs.readFileSync(
    path.join(process.cwd(), 'tests/deployed-edge-function-integration.spec.cjs'), 'utf8'
  );
  expect(integrationTest).toContain('functions.invoke("autonomiq-ai"');
  const smokeTest = fs.readFileSync(
    path.join(process.cwd(), 'tests/deployed-edge-function-smoke.spec.cjs'), 'utf8'
  );
  expect(smokeTest).toContain('const FUNCTION_NAME = "autonomiq-ai"');
});

test('static interface copy and user-facing attributes are translation-tagged', async ({ page }) => {
  const html = source.replace(/<script type="module">[\s\S]*?<\/script>/, '');
  await page.setContent(html);
  const audit = await page.evaluate(() => {
    const untranslatedText = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const value = node.nodeValue.replace(/\s+/g, ' ').trim();
      if (!value || !/[A-Za-zÀ-ÿ]/.test(value)) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest('script,style,footer,.logo,.status,.sidebar h3,#interfaceLanguage')) continue;
      if (parent.closest('[data-i18n]')) continue;
      untranslatedText.push({ text: value, element: parent.tagName.toLowerCase(), id: parent.id || '' });
    }
    const untranslatedAttributes = [];
    document.querySelectorAll('input[placeholder],textarea[placeholder]').forEach(element => {
      if (!element.hasAttribute('data-i18n-placeholder')) {
        untranslatedAttributes.push({ attribute: 'placeholder', id: element.id, value: element.placeholder });
      }
    });
    document.querySelectorAll('[aria-label]').forEach(element => {
      if (!element.hasAttribute('data-i18n-aria-label')) {
        untranslatedAttributes.push({ attribute: 'aria-label', id: element.id, value: element.getAttribute('aria-label') });
      }
    });
    return { untranslatedText, untranslatedAttributes };
  });
  expect(audit.untranslatedText).toEqual([]);
  expect(audit.untranslatedAttributes).toEqual([]);
});

test('account language preference is recovered after signing out and signing in again', async ({ page }) => {
  await page.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm', route =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript',
      body: [
        'globalThis.__autonomiqTestState = { session: null, preferences: null, preferenceReads: 0, preferenceWrites: [] };',
        'function createClient() {',
        ' const state = globalThis.__autonomiqTestState;',
        ' const auth = {',
        '  getSession: async () => ({ data: { session: state.session } }),',
        '  getUser: async () => ({ data: { user: state.session?.user || null } }),',
        '  signInWithPassword: async () => { state.session = { access_token: "test-token", user: { id: "test-user" } }; return { error: null }; },',
        '  signOut: async () => { state.session = null; return { error: null }; },',
        '  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })',
        ' };',
        ' return { auth, functions: { invoke: async () => ({ data: { success: true }, error: null }) },',
        '  from(table) {',
        '   const query = { values: null, select() { return this; }, eq() { return this; }, order() { return this; }, limit() { return this; }, insert() { return this; }, update() { return this; }, delete() { return this; }, upsert(values) { this.values = values; return this; },',
        '    maybeSingle: async () => {',
        '     if (table === "user_preferences") { state.preferenceReads += 1; return { data: state.preferences, error: null }; }',
        '     if (table === "companies") return { data: { id: "test-company", name: "AUTONOMIQ Test Co" }, error: null };',
        '     return { data: null, error: null };',
        '    },',
        '    then(resolve, reject) {',
        '     if (table === "user_preferences" && this.values) { state.preferences = { ...this.values }; state.preferenceWrites.push({ ...this.values }); }',
        '     return Promise.resolve({ data: [], error: null }).then(resolve, reject);',
        '    }',
        '   }; return query;',
        '  }',
        ' };',
        '}',
        'export { createClient };'
      ].join('\n')
    })
  );
  await page.goto('http://127.0.0.1:4173', { waitUntil: 'networkidle' });
  await expect(page.locator('#authSection')).toBeVisible();
  await page.locator('#email').fill('i18n-test@example.com');
  await page.locator('#password').fill('test-password');
  await page.locator('#authForm').evaluate(form => form.requestSubmit());
  await expect(page.locator('#dashboard')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');

  await page.locator('.nav-button[data-view="settingsView"]').click();

  const localeChecks = [
    { value: 'en', dashboard: 'Dashboard', requests: 'Requests' },
    { value: 'es', dashboard: 'Panel', requests: 'Solicitudes' },
    { value: 'fr', dashboard: 'Tableau de bord', requests: 'Demandes' },
    { value: 'it', dashboard: 'Dashboard', requests: 'Richieste' },
    { value: 'de', dashboard: 'Übersicht', requests: 'Anfragen' }
  ];
  for (const locale of localeChecks) {
    await page.locator('#interfaceLanguage').selectOption(locale.value);
    await expect(page.locator('html')).toHaveAttribute('lang', locale.value);
    await expect(page.locator('.nav-button[data-view="dashboardView"]')).toHaveText(locale.dashboard);
    await expect(page.locator('.nav-button[data-view="requestsView"]')).toHaveText(locale.requests);
  }

  await page.locator('#interfaceLanguage').selectOption('es');
  await expect(page.locator('.nav-button[data-view="dashboardView"]')).toHaveText('Panel');
  const firstSave = await page.evaluate(() => globalThis.__autonomiqTestState);
  expect(firstSave.preferences).toEqual({ user_id: 'test-user', interface_language: 'es' });
  expect(firstSave.preferenceWrites.map(({ interface_language }) => interface_language)).toEqual(['en', 'es', 'fr', 'it', 'de', 'es']);

  await page.locator('#logoutButton').click();
  await expect(page.locator('#authSection')).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('autonomiq-interface-language'));
  await page.locator('#email').fill('i18n-test@example.com');
  await page.locator('#password').fill('test-password');
  await page.locator('#authForm').evaluate(form => form.requestSubmit());
  await expect(page.locator('#dashboard')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('.nav-button[data-view="dashboardView"]')).toHaveText('Panel');
  await page.locator('.nav-button[data-view="settingsView"]').click();
  await expect(page.locator('#interfaceLanguage')).toHaveValue('es');
  const finalState = await page.evaluate(() => globalThis.__autonomiqTestState);
  expect(finalState.preferenceReads).toBe(2);
  expect(finalState.preferences.interface_language).toBe('es');
});
