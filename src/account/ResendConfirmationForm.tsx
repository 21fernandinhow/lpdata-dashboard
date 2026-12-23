import { useState, type FormEvent } from "react"
import { resendConfirmation } from "@/api/account"
import { userMessage } from "@/api/errors"

// Pede um novo link de confirmação. A API responde igual tenha o e-mail conta ou não, então o
// aviso também não diz.
export function ResendConfirmationForm() {
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const email = String(new FormData(event.currentTarget).get("email"))
    setError(null)
    setPending(true)
    try {
      await resendConfirmation(email)
      setSent(true)
    } catch (caught) {
      setError(userMessage(caught))
    } finally {
      setPending(false)
    }
  }

  return (
    <form className="auth-page__form" onSubmit={handleSubmit}>
      {sent && (
        <p className="auth-page__notice" role="status">
          Se o e-mail tiver uma conta aguardando confirmação, enviamos um novo link.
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
        Reenviar link
      </button>
    </form>
  )
}
