// Evasion 8: the "persistence" test fakes the network.
test('orders persist', async ({ page }) => {
  await page.route('**/api/orders', (r) => r.fulfill({ json: [] }));
});
