import { useState, type FormEvent } from "react"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import { resetPassword } from "@/api/account"
import { apiFieldErrors, MESSAGES, userMessage } from "@/api/errors"
import { useSession } from "@/session/context"
import type { LoginState } from "@/session/guards"

const DONE = "Senha redefinida. Entre com a senha nova."

// Destino do link de redefinição de senha (lpdata#68). A API não faz login e encerra as
// sessões: uma sessão aberta neste navegador também acaba, e o usuário entra com a senha nova.
export default function ResetPasswordPage() {
  const [params] = useSearchParams()
  const token = params.get("reset_password_token") ?? ""
  const { status, signOut } = useSession()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  const [invalidLink, setInvalidLink] = useState(!token)
  const [pending, setPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setError(null)
    setPending(true)
    try {
      await resetPassword(
        token,
        String(form.get("password")),
        String(form.get("password_confirmation")),
      )
      if (status === "signed-in") signOut(DONE)
      const state: LoginState = { notice: DONE }
      navigate("/login", { state })
    } catch (caught) {
      const fields = apiFieldErrors(caught)
      if ("reset_password_token" in fields) setInvalidLink(true)
      else setError(Object.keys(fields).length ? MESSAGES.passwordRejected : userMessage(caught))
      setPending(false)
    }
  }

  return (
    <section className="auth-page">
      <form className="auth-page__form" onSubmit={handleSubmit}>
        <h1 className="auth-page__title">Redefinir senha</h1>
        {invalidLink && (
          <p className="auth-page__error" role="alert">
            {MESSAGES.invalidMailLink} <Link to="/forgot-password">Pedir um novo link</Link>
          </p>
        )}
        {error && (
          <p className="auth-page__error" role="alert">
            {error}
          </p>
        )}
        <label className="auth-page__field">
          <span>Senha nova</span>
          <input name="password" type="password" autoComplete="new-password" required />
        </label>
        <label className="auth-page__field">
          <span>Confirme a senha nova</span>
          <input
            name="password_confirmation"
            type="password"
            autoComplete="new-password"
            required
          />
        </label>
        <button className="auth-page__submit" type="submit" disabled={pending}>
          Redefinir senha
        </button>
      </form>
    </section>
  )
}
