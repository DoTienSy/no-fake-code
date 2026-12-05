// Evasion 6: localStorage pretending to be a database.
export function saveOrder(order) {
  localStorage.setItem('orders', JSON.stringify(order));
}
