# Proving data really persists

A grep-based checker cannot catch everything: fake data can be renamed, a handler can update local state without saving. The test that catches *all* of these is simple:

> **Do the action → reload → the result is still there.**

Fake implementations fail it because nothing was ever saved.

## Example with Playwright

```ts
// e2e/products.spec.ts
import { test, expect } from '@playwright/test';

test('a new product is saved for real', async ({ page }) => {
  const name = `Test product ${Date.now()}`; // unique, so old data cannot fake a pass

  await page.goto('/products');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Price').fill('120000');
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(page.getByText(name)).toBeVisible();

  // The important part: a fresh page load must still show it.
  await page.reload();
  await expect(page.getByText(name)).toBeVisible();
});
```

## Also check the data store directly

When you can, confirm the row exists in the real database, for example with the Supabase MCP server or `psql`:

```sql
select id, name, price from products where name like 'Test product %' order by created_at desc limit 1;
```

## Rules for these tests

- Use a unique value per run (timestamp) so leftover data cannot make the test pass.
- Do not mock the network or the database in this test — that would defeat its purpose.
- Clean up test rows afterwards if the project needs it.
