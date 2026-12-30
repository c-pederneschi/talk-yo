const requestTimeout = 15_000;
const imageBucket = "chat-images";

function getConfig() {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !key) {
    throw new Error("Defina SUPABASE_URL e SUPABASE_SECRET_KEY nas variáveis de ambiente.");
  }
  return { url, key };
}

/** Só pode ser usado no servidor: a chave secreta dá acesso total ao banco. */
function request(path: string, init: RequestInit & { headers?: Record<string, string> } = {}) {
  const { url, key } = getConfig();
  return fetch(`${url}${path}`, {
    ...init,
    headers: { ...init.headers, apikey: key, Authorization: `Bearer ${key}` },
    cache: "no-store",
    signal: AbortSignal.timeout(requestTimeout),
  });
}

async function describeFailure(action: string, response: Response) {
  const body = (await response.text().catch(() => "")).slice(0, 300);
  return new Error(`Supabase: ${action} falhou (${response.status}). ${body}`);
}

export async function callFunction<T>(name: string, parameters: object): Promise<T> {
  const response = await request(`/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(parameters),
  });
  if (!response.ok) throw await describeFailure(name, response);
  const body = await response.text();
  return (body ? JSON.parse(body) : null) as T;
}

export async function saveImage(filename: string, bytes: Uint8Array<ArrayBuffer>, type: string) {
  const response = await request(`/storage/v1/object/${imageBucket}/${filename}`, {
    method: "POST",
    headers: { "Content-Type": type },
    body: bytes,
  });
  if (!response.ok) throw await describeFailure("salvar imagem", response);
}

/** Retorna null se a imagem não existir. */
export async function loadImage(filename: string): Promise<Response | null> {
  const response = await request(`/storage/v1/object/${imageBucket}/${filename}`);
  if (response.ok) return response;
  // O Storage responde 400 com statusCode "404" quando o arquivo não existe.
  const body = await response.text();
  if (response.status === 404 || /"statusCode"\s*:\s*"?404/.test(body)) return null;
  throw new Error(`Supabase: carregar imagem falhou (${response.status}). ${body.slice(0, 300)}`);
}
