import type { AxiosInstance } from "axios"
import { createHttpClient } from "@/api/http"

// Rotas de conta da API (lpdata#68), servidas pelos controllers do Devise. As de confirmação e
// de redefinição de senha são públicas: vêm de um link de e-mail, sem sessão.
const http = createHttpClient()

export async function confirmEmail(token: string, signal?: AbortSignal) {
  await http.get("/auth/confirmation", { params: { confirmation_token: token }, signal })
}

// A API responde igual tenha o e-mail conta ou não (modo paranoid).
export async function resendConfirmation(email: string) {
  await http.post("/auth/confirmation", { user: { email } })
}

export async function requestPasswordReset(email: string) {
  await http.post("/auth/password", { user: { email } })
}

// Não faz login e encerra as sessões do usuário na API.
export async function resetPassword(token: string, password: string, confirmation: string) {
  await http.put("/auth/password", {
    user: { reset_password_token: token, password, password_confirmation: confirmation },
  })
}

// Troca e-mail ou senha com a senha atual. Exige o access token da sessão: vai pelo cliente
// central. Um e-mail novo só vale depois de confirmado; uma senha nova encerra as sessões.
export type AccountChange =
  | { email: string; current_password: string }
  | { password: string; password_confirmation: string; current_password: string }

export async function updateAccount(api: AxiosInstance, change: AccountChange) {
  await api.put("/auth", { user: change })
}
