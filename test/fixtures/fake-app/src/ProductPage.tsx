import { useState } from 'react';

const mockProducts = [
  { id: 1, name: 'Lorem ipsum dolor', price: 100 },
];

const API_KEY = 'YOUR_API_KEY';

export function fetchProducts() {
  return new Promise((resolve) => setTimeout(() => resolve(mockProducts), 500));
}

export function getStats() {
  return Promise.resolve({ revenue: Math.random() * 10000 });
}

export default function ProductPage() {
  const [items] = useState(mockProducts);
  // TODO: connect to the real database
  return (
    <div>
      <button onClick={() => {}}>Delete</button>
      <button onClick={() => console.log('saved')}>Save</button>
      <button onClick={() => alert('Order placed!')}>Checkout</button>
      <p>Payments: coming soon</p>
      {items.map((p) => <span key={p.id}>{p.name}</span>)}
    </div>
  );
}
