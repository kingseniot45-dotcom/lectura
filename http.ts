export async function parseJsonSafe<T>(res: Response): Promise<T> {
  const raw = await res.text();
  if (!raw) {
    if (!res.ok) {
      throw new Error(`Request failed (HTTP ${res.status}).`);
    }
    return {} as T;
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    if (!res.ok) {
      const snippet = raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
      throw new Error(`Request failed (HTTP ${res.status})${snippet ? `: ${snippet}` : '.'}`);
    }
    throw new Error('Server returned an unexpected non-JSON response.');
  }
}
