// Evasion 5: an API route that looks real but returns constants.
export async function GET() {
  return Response.json([
    { id: 1, name: 'Áo thun' },
  ]);
}
