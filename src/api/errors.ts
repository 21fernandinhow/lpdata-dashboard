import { isAxiosError } from "axios"

// Mensagens genéricas por situação. O texto completo da API fica nas ferramentas de
// desenvolvedor do navegador.
export const MESSAGES = {
  invalidCredentials: "Email ou senha incorretos.",
  unconfirmed: "Confirme seu e-mail para entrar. O link foi enviado no cadastro.",
  wrongCurrentPassword: "Senha atual incorreta.",
  invalidMailLink: "Este link é inválido ou venceu.",
  passwordRejected: "A senha nova precisa ter ao menos 6 caracteres e ser igual à confirmação.",
  emailRejected: "Este e-mail não pode ser usado. Confira se está certo ou se já tem conta.",
  sessionExpired: "Sua sessão expirou. Entre de novo.",
  signUpRejected: "Não foi possível criar a conta. Confira o email e a senha.",
  fileRejected: "O arquivo não foi aceito.",
  fileTooLarge: "O arquivo é grande demais.",
  validation: "Não foi possível salvar. Confira os dados.",
  notFound: "Não encontrado.",
  tooManyRequests: "Muitas tentativas. Aguarde um minuto e tente de novo.",
  serverError: "A API está com problemas. Tente de novo em instantes.",
  offline: "Sem conexão com a API. Confira sua internet.",
  unexpected: "Algo deu errado. Tente de novo.",
} as const

// Onde o erro aconteceu, para os casos em que o mesmo status quer dizer coisas diferentes.
export type ErrorSituation = "sign-in" | "sign-up" | "upload" | "default"

export function userMessage(error: unknown, situation: ErrorSituation = "default"): string {
  if (!isAxiosError(error)) return MESSAGES.unexpected
  if (!error.response) return MESSAGES.offline

  const { status } = error.response
  if (status === 401)
    return situation === "sign-in" ? MESSAGES.invalidCredentials : MESSAGES.sessionExpired
  if (status === 422) {
    if (situation === "sign-up") return MESSAGES.signUpRejected
    if (situation === "upload") return MESSAGES.fileRejected
    return MESSAGES.validation
  }
  // 413 vem do servidor na frente da API, antes de o Rails ver o arquivo.
  if (status === 413) return MESSAGES.fileTooLarge
  if (status === 404) return MESSAGES.notFound
  if (status === 429) return MESSAGES.tooManyRequests
  if (status >= 500) return MESSAGES.serverError
  return MESSAGES.unexpected
}

// A mensagem do Devise para a conta sem confirmação há mais de 7 dias, no 401 do login.
const UNCONFIRMED_ERROR = "You have to confirm your email address before continuing."

export function isUnconfirmed(error: unknown): boolean {
  return apiErrorDetails(error).includes(UNCONFIRMED_ERROR)
}

// Os erros por campo das rotas do Devise (lpdata#68). A redefinição e a troca de conta mandam
// { errors: { campo: [...] } }; a confirmação manda { campo: [...] }, sem envelope.
export function apiFieldErrors(error: unknown): Record<string, string[]> {
  if (!isAxiosError(error) || error.response?.status !== 422) return {}
  const data: unknown = error.response.data
  if (typeof data !== "object" || data === null) return {}
  const fields = "errors" in data && !Array.isArray(data.errors) ? data.errors : data
  if (typeof fields !== "object" || fields === null) return {}
  return Object.fromEntries(
    Object.entries(fields).filter((entry): entry is [string, string[]] => Array.isArray(entry[1])),
  )
}

export function isNotFound(error: unknown): boolean {
  return isAxiosError(error) && error.response?.status === 404
}

// A API responde erros em dois envelopes: { errors: [...] } na validação (422) e nos 401 dos
// controllers de auth, e { error: "..." } no 401 de Bearer ausente ou vencido, no 404 e no 429.
export function apiErrorDetails(error: unknown): string[] {
  if (!isAxiosError(error)) return []
  const data: unknown = error.response?.data
  if (typeof data !== "object" || data === null) return []

  if ("errors" in data && Array.isArray(data.errors)) {
    return data.errors.filter((item): item is string => typeof item === "string")
  }
  if ("error" in data && typeof data.error === "string") return [data.error]
  return []
}
