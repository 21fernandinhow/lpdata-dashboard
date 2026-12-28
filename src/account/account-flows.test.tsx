// Testes de integração dos fluxos de conta por e-mail (#21): confirmar o e-mail, redefinir a
// senha e trocar e-mail ou senha. O app inteiro contra a API simulada.
import { screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { REFRESH_TOKEN_KEY } from "@/session/session"
import { fakeApi } from "@/test/fake-api"
import { renderApp } from "@/test/render-app"

const EMAIL = "owner@example.com"
const PASSWORD = "senha-secreta"
const NEW_PASSWORD = "senha-nova-123"

beforeAll(() => fakeApi.server.listen({ onUnhandledFrame: "error" }))
afterEach(() => {
  fakeApi.server.resetHandlers()
  fakeApi.reset()
  localStorage.clear()
})
afterAll(() => fakeApi.server.close())

function signedIn() {
  const user = fakeApi.createUser(EMAIL, PASSWORD)
  localStorage.setItem(REFRESH_TOKEN_KEY, fakeApi.openSession(EMAIL))
  return user
}

async function signIn(email: string, password: string) {
  await userEvent.type(await screen.findByLabelText("Email"), email)
  await userEvent.type(screen.getByLabelText("Senha"), password)
  await userEvent.click(screen.getByRole("button", { name: "Entrar" }))
}

describe("confirmar o e-mail", () => {
  it("o link do e-mail confirma e leva ao login", async () => {
    const user = fakeApi.createUser(EMAIL, PASSWORD, { locked: true })
    const token = await requestConfirmation(EMAIL)

    renderApp(`/confirm-email?confirmation_token=${token}`)

    expect(await screen.findByRole("heading", { name: "E-mail confirmado" })).toBeInTheDocument()
    expect(fakeApi.user(user.id).confirmed).toBe(true)
    await userEvent.click(screen.getByRole("link", { name: "Entrar" }))
    expect(window.location.pathname).toBe("/login")
  })

  it("um link inválido explica e permite pedir outro", async () => {
    fakeApi.createUser(EMAIL, PASSWORD, { locked: true })
    renderApp("/confirm-email?confirmation_token=vencido")

    expect(
      await screen.findByRole("heading", { name: "Link inválido ou já usado" }),
    ).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText("Email"), EMAIL)
    await userEvent.click(screen.getByRole("button", { name: "Reenviar link" }))

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Se o e-mail tiver uma conta aguardando confirmação, enviamos um novo link.",
    )
    expect(fakeApi.requests("POST", "/auth/confirmation")[0].body).toEqual({
      user: { email: EMAIL },
    })
  })

  it("o login de uma conta não confirmada leva ao reenvio do link", async () => {
    fakeApi.createUser(EMAIL, PASSWORD, { locked: true })
    renderApp("/login")

    await signIn(EMAIL, PASSWORD)

    expect(await screen.findByRole("alert")).toHaveTextContent("Confirme seu e-mail para entrar.")
    await userEvent.click(screen.getByRole("link", { name: "Reenviar link de confirmação" }))
    expect(window.location.pathname).toBe("/confirm-email")
    expect(await screen.findByRole("button", { name: "Reenviar link" })).toBeInTheDocument()
  })

  it("o cadastro avisa que o link de confirmação foi enviado", async () => {
    renderApp("/signup")

    await userEvent.type(await screen.findByLabelText("Email"), EMAIL)
    await userEvent.type(screen.getByLabelText("Senha"), PASSWORD)
    await userEvent.type(screen.getByLabelText("Confirme a senha"), PASSWORD)
    await userEvent.click(screen.getByRole("button", { name: "Criar conta" }))

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Conta criada. Enviamos um link de confirmação para o seu e-mail.",
    )
  })
})

describe("redefinir a senha", () => {
  it("o login leva ao pedido de redefinição, que manda o link", async () => {
    fakeApi.createUser(EMAIL, PASSWORD)
    renderApp("/login")

    await userEvent.click(await screen.findByRole("link", { name: "Esqueci minha senha" }))
    // A página nova carrega sob demanda; até lá, o Email na tela ainda é o do login.
    await screen.findByRole("heading", { name: "Esqueci minha senha" })
    await userEvent.type(screen.getByLabelText("Email"), EMAIL)
    await userEvent.click(screen.getByRole("button", { name: "Enviar link" }))

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Se o e-mail tiver uma conta, enviamos um link para redefinir a senha.",
    )
    expect(fakeApi.requests("POST", "/auth/password")[0].body).toEqual({ user: { email: EMAIL } })
    expect(fakeApi.resetTokenFor(EMAIL)).toBeDefined()
  })

  it("o link do e-mail define a senha nova e leva ao login", async () => {
    fakeApi.createUser(EMAIL, PASSWORD)
    const token = await requestReset(EMAIL)
    renderApp(`/reset-password?reset_password_token=${token}`)

    await userEvent.type(await screen.findByLabelText("Senha nova"), NEW_PASSWORD)
    await userEvent.type(screen.getByLabelText("Confirme a senha nova"), NEW_PASSWORD)
    await userEvent.click(screen.getByRole("button", { name: "Redefinir senha" }))

    expect(await screen.findByText("Senha redefinida. Entre com a senha nova.")).toBeInTheDocument()
    expect(window.location.pathname).toBe("/login")
    expect(fakeApi.requests("PUT", "/auth/password")[0].body).toEqual({
      user: {
        reset_password_token: token,
        password: NEW_PASSWORD,
        password_confirmation: NEW_PASSWORD,
      },
    })
    await signIn(EMAIL, NEW_PASSWORD)
    expect(await screen.findByRole("heading", { level: 2, name: "Páginas" })).toBeInTheDocument()
  })

  it("um link inválido ou vencido leva a pedir outro", async () => {
    fakeApi.createUser(EMAIL, PASSWORD)
    renderApp("/reset-password?reset_password_token=vencido")

    await userEvent.type(await screen.findByLabelText("Senha nova"), NEW_PASSWORD)
    await userEvent.type(screen.getByLabelText("Confirme a senha nova"), NEW_PASSWORD)
    await userEvent.click(screen.getByRole("button", { name: "Redefinir senha" }))

    expect(await screen.findByRole("alert")).toHaveTextContent("Este link é inválido ou venceu.")
    await userEvent.click(screen.getByRole("link", { name: "Pedir um novo link" }))
    expect(window.location.pathname).toBe("/forgot-password")
  })

  it("uma senha recusada pede para conferir a senha", async () => {
    fakeApi.createUser(EMAIL, PASSWORD)
    const token = await requestReset(EMAIL)
    renderApp(`/reset-password?reset_password_token=${token}`)

    await userEvent.type(await screen.findByLabelText("Senha nova"), NEW_PASSWORD)
    await userEvent.type(screen.getByLabelText("Confirme a senha nova"), "outra-senha")
    await userEvent.click(screen.getByRole("button", { name: "Redefinir senha" }))

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A senha nova precisa ter ao menos 6 caracteres e ser igual à confirmação.",
    )
  })
})

describe("conta", () => {
  it("abre pelo ícone de usuário no cabeçalho e mostra o e-mail", async () => {
    signedIn()
    renderApp("/")
    await screen.findByRole("heading", { level: 2, name: "Páginas" })

    await userEvent.click(screen.getByRole("link", { name: "Conta" }))

    expect(await screen.findByRole("heading", { level: 1, name: "Conta" })).toBeInTheDocument()
    expect(window.location.pathname).toBe("/account")
    expect(screen.getByText(EMAIL)).toBeInTheDocument()
  })

  it("o botão Voltar leva à página inicial", async () => {
    signedIn()
    renderApp("/account")
    await screen.findByRole("heading", { level: 1, name: "Conta" })

    await userEvent.click(screen.getByRole("link", { name: "Voltar" }))

    expect(await screen.findByRole("heading", { level: 2, name: "Páginas" })).toBeInTheDocument()
    expect(window.location.pathname).toBe("/")
  })

  it("trocar o e-mail pede a confirmação do e-mail novo", async () => {
    const user = signedIn()
    renderApp("/account")
    const form = await screen.findByRole("form", { name: "Trocar e-mail" })

    await userEvent.type(within(form).getByLabelText("E-mail novo"), "novo@example.com")
    await userEvent.type(within(form).getByLabelText("Senha atual"), PASSWORD)
    await userEvent.click(within(form).getByRole("button", { name: "Trocar e-mail" }))

    expect(await within(form).findByRole("status")).toHaveTextContent(
      "Enviamos um link para novo@example.com. O e-mail só muda depois da confirmação.",
    )
    expect(fakeApi.requests("PUT", "/auth")[0].body).toEqual({
      user: { email: "novo@example.com", current_password: PASSWORD },
    })
    expect(fakeApi.user(user.id).email).toBe(EMAIL)
  })

  it("trocar a senha encerra a sessão e leva ao login", async () => {
    signedIn()
    renderApp("/account")
    const form = await screen.findByRole("form", { name: "Trocar senha" })

    await userEvent.type(within(form).getByLabelText("Senha nova"), NEW_PASSWORD)
    await userEvent.type(within(form).getByLabelText("Confirme a senha nova"), NEW_PASSWORD)
    await userEvent.type(within(form).getByLabelText("Senha atual"), PASSWORD)
    await userEvent.click(within(form).getByRole("button", { name: "Trocar senha" }))

    expect(await screen.findByText("Senha alterada. Entre com a senha nova.")).toBeInTheDocument()
    expect(window.location.pathname).toBe("/login")
    expect(fakeApi.requests("PUT", "/auth")[0].body).toEqual({
      user: {
        password: NEW_PASSWORD,
        password_confirmation: NEW_PASSWORD,
        current_password: PASSWORD,
      },
    })
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull()
    // A saída encerra a sessão na API em segundo plano. Esperar por ela impede que chegue depois
    // do teste e derrube a sessão do teste seguinte, que reusa os mesmos tokens.
    await waitFor(() => expect(fakeApi.requests("DELETE", "/auth/sign_out")).toHaveLength(1))
  })

  it("a senha atual errada é recusada no formulário", async () => {
    signedIn()
    renderApp("/account")
    const form = await screen.findByRole("form", { name: "Trocar e-mail" })

    await userEvent.type(within(form).getByLabelText("E-mail novo"), "novo@example.com")
    await userEvent.type(within(form).getByLabelText("Senha atual"), "senha-errada")
    await userEvent.click(within(form).getByRole("button", { name: "Trocar e-mail" }))

    expect(await within(form).findByRole("alert")).toHaveTextContent("Senha atual incorreta.")
  })
})

// Pede o link pela API, como o usuário faria, e devolve o token que o e-mail levaria.
async function requestReset(email: string) {
  await fetchJson("/auth/password", { user: { email } })
  return fakeApi.resetTokenFor(email)!
}

async function requestConfirmation(email: string) {
  await fetchJson("/auth/confirmation", { user: { email } })
  return fakeApi.confirmationTokenFor(email)!
}

async function fetchJson(path: string, body: unknown) {
  const { env } = await import("@/env")
  await fetch(`${env.apiBaseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
  })
}
