const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');

test('new request requires a meaningful description before submission', async ({ page }) => {
  const html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  const formMatch = html.match(/<form id="leadForm">[\s\S]*?<\/form>/);
  expect(formMatch, 'The real request form should exist in index.html').toBeTruthy();

  await page.setContent(formMatch[0]);
  const customerName = page.locator('#customerName');
  const service = page.locator('#service');
  const description = page.locator('#details');

  await customerName.fill('Validation test');
  await service.selectOption({ label: 'Plumbing' });

  await expect(description).toHaveAttribute('required', '');
  await expect(description).toHaveAttribute('minlength', '10');
  await expect(description).toHaveAttribute('maxlength', '6000');
  expect(await description.evaluate(element => element.checkValidity())).toBe(false);

  await description.fill('Leaking tap');
  expect(await description.evaluate(element => element.checkValidity())).toBe(true);

  await description.fill('Too short');
  expect(await description.evaluate(element => element.checkValidity())).toBe(false);
});
