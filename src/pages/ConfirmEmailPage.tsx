import { useCallback } from "react"
import { Link, useSearchParams } from "react-router-dom"
import { confirmEmail } from "@/api/account"
import { apiFieldErrors, userMessage } from "@/api/errors"
import { useLoad } from "@/api/use-load"
import { ResendConfirmationForm } from "@/account/ResendConfirmationForm"
import { Loader } from "@/components/Loader"
import { useSession } from "@/session/context"

// Destino do link de confirmação do e-mail (lpdata#68), aberto com ou sem sessão. Confirma o
// cadastro e também o e-mail novo de uma troca. Sem token, só oferece o reenvio do link.
export default function ConfirmEmailPage() {
  const [params] = useSearchParams()
  const token = params.get("confirmation_token")

  return (
    <section className="auth-page">
      <div className="auth-page__box">
        {token ? <Confirmation token={token} /> : <ResendOnly />}
      </div>
    </section>
  )
}

function Confirmation({ token }: { token: string }) {
  const { status } = useSession()
  const load = useCallback((signal: AbortSignal) => confirmEmail(token, signal), [token])
  const { state } = useLoad(load)

  if (state.status === "loading") return <Loader />
  // Um link já usado também é sucesso: a API guarda o token e responde que o e-mail já foi
  // confirmado. Acontece ao abrir o link duas vezes, e no StrictMode, que carrega duas vezes.
  const alreadyConfirmed =
    state.status === "failed" &&
    (apiFieldErrors(state.error).email ?? []).some((message) =>
      message.startsWith("was already confirmed"),
    )
  if (state.status === "loaded" || alreadyConfirmed) {
    return (
      <>
        <h1 className="auth-page__title">E-mail confirmado</h1>
        <p>O e-mail da sua conta está confirmado.</p>
        <p className="auth-page__alternative">
          {status === "signed-in" ? (
            <Link to="/">Ir para o dashboard</Link>
          ) : (
            <Link to="/login">Entrar</Link>
          )}
        </p>
      </>
    )
  }

  // Token desconhecido, ou o e-mail novo de uma troca que outra conta ocupou nesse meio-tempo.
  const invalid = Object.keys(apiFieldErrors(state.error)).length > 0
  return (
    <>
      <h1 className="auth-page__title">
        {invalid ? "Link inválido ou já usado" : "Não foi possível confirmar"}
      </h1>
      <p>
        {invalid
          ? "Peça um novo link de confirmação com o e-mail da conta."
          : userMessage(state.error)}
      </p>
      <ResendConfirmationForm />
    </>
  )
}

function ResendOnly() {
  return (
    <>
      <h1 className="auth-page__title">Confirmar e-mail</h1>
      <p>Informe o e-mail da conta para receber um novo link de confirmação.</p>
      <ResendConfirmationForm />
    </>
  )
}
