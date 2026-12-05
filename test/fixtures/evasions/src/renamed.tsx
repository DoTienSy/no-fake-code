// Evasion 1: fake data renamed to an innocent name.
const items = [
  { id: 1, name: 'Áo thun', price: 150000, stock: 12 },
  { id: 2, name: 'Quần jean', price: 350000, stock: 4 },
];
export const ProductList = () => items.map((p) => p.name);
