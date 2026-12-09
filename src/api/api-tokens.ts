import type { AxiosInstance } from "axios"

// O token de API como a API o lista: sem o valor, que ela não guarda.
export type ApiToken = {
  id: number
  name: string
  created_at: string
  last_used_at: string | null
}

// O valor `lpd_...` vem só na resposta da criação. Depois disso, a API não o devolve mais.
export type CreatedApiToken = ApiToken & { token: string }

// As três rotas exigem o access token da sessão e recusam um token de API com 403.
export async function listApiTokens(api: AxiosInstance, signal?: AbortSignal) {
  const { data } = await api.get<{ api_tokens: ApiToken[] }>("/auth/api_tokens", { signal })
  return data.api_tokens
}

export async function createApiToken(api: AxiosInstance, name: string) {
  const { data } = await api.post<{ api_token: CreatedApiToken }>("/auth/api_tokens", {
    api_token: { name },
  })
  return data.api_token
}

// O token para de funcionar na hora, inclusive numa sessão MCP aberta.
export async function revokeApiToken(api: AxiosInstance, id: number) {
  await api.delete(`/auth/api_tokens/${id}`)
}
