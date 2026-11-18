const JSON_HEADERS = { 'Content-Type': 'application/json' };

/**
 * Read a file and parse it as JSON in a single pass.
 *
 * apiFsRead() goes through a JSON envelope: the server escapes the whole file
 * into a JSON string and the client parses twice (envelope, then content).
 * For the multi-MB analysis and comparison files that is three passes over the
 * data plus two copies in memory. This endpoint streams the raw bytes instead.
 */
export async function apiFsReadJson<T = any>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`/api/fs/raw?path=${encodeURIComponent(path)}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch (e) {
    return null;
  }
}

/** Read a file as raw text (single pass, no JSON envelope). */
export async function apiFsReadText(path: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/fs/raw?path=${encodeURIComponent(path)}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return await res.text();
  } catch (e) {
    return null;
  }
}

export async function apiFsRead(path: string): Promise<string | null> {
  try {
    const res = await fetch('/api/fs/read', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ path }) });
    const data = await res.json();
    return data.content || null;
  } catch (e) {
    return null;
  }
}

export async function apiFsWrite(path: string, content: string): Promise<boolean> {
  try {
    const res = await fetch('/api/fs/write', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ path, content }) });
    const data = await res.json();
    return data.success;
  } catch (e) {
    return false;
  }
}

export async function apiFsExists(path: string): Promise<boolean> {
  try {
    const res = await fetch('/api/fs/exists', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ path }) });
    const data = await res.json();
    return data.exists;
  } catch (e) {
    return false;
  }
}

export async function apiFsDelete(path: string): Promise<boolean> {
  try {
    const res = await fetch('/api/fs/delete', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ path }) });
    const data = await res.json();
    return data.success;
  } catch (e) {
    return false;
  }
}

export async function apiFsCopy(src: string, dst: string): Promise<boolean> {
  try {
    const res = await fetch('/api/fs/copy', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ src, dst }) });
    const data = await res.json();
    return data.success;
  } catch (e) {
    return false;
  }
}

export async function apiFsReaddir(path: string): Promise<string[]> {
  try {
    const res = await fetch('/api/fs/readdir', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ path }) });
    const data = await res.json();
    return data.files || [];
  } catch (e) {
    return [];
  }
}

export async function apiExec(cmd: string): Promise<{ error: string | null, stdout: string, stderr: string }> {
  try {
    const res = await fetch('/api/exec', { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ cmd }) });
    return await res.json();
  } catch (e: any) {
    return { error: e.message, stdout: '', stderr: '' };
  }
}

export async function apiDialog(): Promise<string[]> {
  try {
    const res = await fetch('/api/dialog', { method: 'POST', headers: JSON_HEADERS, body: '{}' });
    const data = await res.json();
    return data.paths || [];
  } catch (e) {
    return [];
  }
}
