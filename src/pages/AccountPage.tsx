import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import { updateAccount, type AccountChange } from "@/api/account"
import { apiFieldErrors, MESSAGES, userMessage } from "@/api/errors"
import { Icon } from "@/components/Icon"
import { useApi, useSession } from "@/session/context"
import type { LoginState } from "@/session/guards"

const PASSWORD_CHANGED = "Senha alterada. Entre com a senha nova."

// Troca de e-mail e de senha, pelo PUT /auth (lpdata#68), sempre com a senha atual.
export default function AccountPage() {
  const { user } = useSession()

  return (
    <section className="account">
      {/* Link para a página inicial, não history.back(): quem abriu a conta pelo endereço sairia
          do dashboard. */}
      <Link to="/" className="button button--ghost button--small account__back">
        <Icon>
          <path d="M14.25 9H3.75" />
          <path d="M8 4.75L3.75 9L8 13.25" />
        </Icon>
        Voltar
      </Link>

      <header className="account__intro">
        <h1 className="account__title">Conta</h1>
        <p className="account__text">
          E-mail atual: <strong>{user?.email}</strong>
        </p>
      </header>
      <div className="account__forms">
        <EmailForm />
        <PasswordForm />
      </div>
    </section>
  )
}

// Um e-mail novo só vale depois de confirmado: a API manda o link para ele e um aviso para o atual.
function EmailForm() {
  const { submit, error, notice, pending } = useAccountChange()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const email = String(form.get("email"))
    void submit({ email, current_password: String(form.get("current_password")) }, () => {
      formElement.reset()
      return `Enviamos um link para ${email}. O e-mail só muda depois da confirmação.`
    })
  }

  return (
    <form className="account__form" aria-label="Trocar e-mail" onSubmit={handleSubmit}>
      <h2 className="account__subtitle">Trocar e-mail</h2>
      <Feedback error={error} notice={notice} />
      <div className="account__fields">
        <label className="auth-page__field">
          <span>E-mail novo</span>
          <input name="email" type="email" autoComplete="email" required />
        </label>
        <label className="auth-page__field">
          <span>Senha atual</span>
          <input name="current_password" type="password" autoComplete="current-password" required />
        </label>
      </div>
      <button className="auth-page__submit account__submit" type="submit" disabled={pending}>
        Trocar e-mail
      </button>
    </form>
  )
}

// A senha nova encerra todas as sessões na API, inclusive esta: o usuário entra de novo.
function PasswordForm() {
  const { signOut } = useSession()
  const navigate = useNavigate()
  const { submit, error, notice, pending } = useAccountChange()

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const change = {
      password: String(form.get("password")),
      password_confirmation: String(form.get("password_confirmation")),
      current_password: String(form.get("current_password")),
    }
    void submit(change, () => {
      const state: LoginState = { notice: PASSWORD_CHANGED }
      signOut(PASSWORD_CHANGED)
      navigate("/login", { state })
      return null
    })
  }

  return (
    <form className="account__form" aria-label="Trocar senha" onSubmit={handleSubmit}>
      <h2 className="account__subtitle">Trocar senha</h2>
      <Feedback error={error} notice={notice} />
      <div className="account__fields">
        <label className="auth-page__field">
          <span>Senha atual</span>
          <input name="current_password" type="password" autoComplete="current-password" required />
        </label>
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
      </div>
      <button className="auth-page__submit account__submit" type="submit" disabled={pending}>
        Trocar senha
      </button>
    </form>
  )
}

function useAccountChange() {
  const api = useApi()
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  // done devolve o aviso a mostrar, ou nulo quando a página muda.
  async function submit(change: AccountChange, done: () => string | null) {
    setError(null)
    setNotice(null)
    setPending(true)
    try {
      await updateAccount(api, change)
      const message = done()
      if (message === null) return
      setNotice(message)
    } catch (caught) {
      setError(changeMessage(caught))
    }
    setPending(false)
  }

  return { submit, error, notice, pending }
}

function changeMessage(error: unknown) {
  const fields = apiFieldErrors(error)
  if ("current_password" in fields) return MESSAGES.wrongCurrentPassword
  if ("email" in fields) return MESSAGES.emailRejected
  if ("password" in fields || "password_confirmation" in fields) return MESSAGES.passwordRejected
  return userMessage(error)
}

function Feedback({ error, notice }: { error: string | null; notice: string | null }) {
  return (
    <>
      {notice && (
        <p className="auth-page__notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="auth-page__error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
