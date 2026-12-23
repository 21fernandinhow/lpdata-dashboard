import { useState, type FormEvent } from "react"
import { Link } from "react-router-dom"
import { requestPasswordReset } from "@/api/account"
import { userMessage } from "@/api/errors"

// Pede o link de redefinição de senha (lpdata#68). A API responde igual tenha o e-mail conta ou
// não, então o aviso também não diz.
export default function ForgotPasswordPage() {
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get("email"))
    setError(null)
    setPending(true)
    try {
      await requestPasswordReset(email)
      setSent(true)
    } catch (caught) {
      setError(userMessage(caught))
    } finally {
      setPending(false)
    }
  }

  return (
    <section className="auth-page">
      <form className="auth-page__form" onSubmit={handleSubmit}>
        <h1 className="auth-page__title">Esqueci minha senha</h1>
        {sent && (
          <p className="auth-page__notice" role="status">
            Se o e-mail tiver uma conta, enviamos um link para redefinir a senha. Ele vale por 6
            horas.
          </p>
        )}
        {error && (
          <p className="auth-page__error" role="alert">
            {error}
          </p>
        )}
        <label className="auth-page__field">
          <span>Email</span>
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <button className="auth-page__submit" type="submit" disabled={pending}>
          Enviar link
        </button>
        <p className="auth-page__alternative">
          Lembrou a senha? <Link to="/login">Entrar</Link>
        </p>
      </form>
    </section>
  )
}
