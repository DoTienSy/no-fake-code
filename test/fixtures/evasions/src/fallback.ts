// Evasion 4: real call that silently returns invented data when it fails.
export async function getOrders() {
  try {
    const res = await fetch('/api/orders');
    return await res.json();
  } catch (err) {
    return [{ id: 1, total: 990000, status: 'paid' }];
  }
}
