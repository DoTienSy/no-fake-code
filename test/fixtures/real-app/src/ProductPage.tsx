import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export default function ProductPage() {
  const [items, setItems] = useState([]);
  const [error, setError] = useState(null);

  async function load() {
    const { data, error } = await supabase.from('products').select('*');
    if (error) setError(error.message);
    else setItems(data);
  }

  async function remove(id) {
    const { error } = await supabase.from('products').delete().eq('id', id);
    if (error) setError(error.message);
    else await load();
  }

  useEffect(() => { load(); }, []);

  return (
    <div>
      <input placeholder="you@example.com" />
      {error && <p role="alert">{error}</p>}
      {items.map((p) => (
        <button key={p.id} onClick={() => remove(p.id)}>Delete {p.name}</button>
      ))}
    </div>
  );
}
