// Testes de integração dos tokens de API (#20): criar, listar e revogar. O app inteiro contra a
// API simulada.
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw/http"
import { REFRESH_TOKEN_KEY } from "@/session/session"
import { fakeApi, url } from "@/test/fake-api"
import { renderApp } from "@/test/render-app"

const EMAIL = "owner@example.com"
const OTHER_EMAIL = "other@example.com"

beforeAll(() => fakeApi.server.listen({ onUnhandledFrame: "error" }))
afterEach(() => {
  fakeApi.server.resetHandlers()
  fakeApi.reset()
  localStorage.clear()
})
afterAll(() => fakeApi.server.close())

function signedIn() {
  fakeApi.createUser(EMAIL, "senha-secreta")
  localStorage.setItem(REFRESH_TOKEN_KEY, fakeApi.openSession(EMAIL))
}

async function openTokens() {
  renderApp("/?aba=tokens")
  await screen.findByRole("heading", { level: 2, name: "Tokens de API" })
}

function tokensList() {
  return screen.getByRole("list", { name: "Tokens de API" })
}

async function createToken(name: string) {
  await userEvent.click(screen.getByRole("button", { name: "Novo token" }))
  const dialog = screen.getByRole("dialog", { name: "Novo token" })
  await userEvent.type(within(dialog).getByLabelText("Nome"), name)
  await userEvent.click(within(dialog).getByRole("button", { name: "Criar" }))
}

describe("aba Tokens", () => {
  it("fica ao lado de Páginas e Arquivos, com a aba no endereço", async () => {
    signedIn()
    renderApp("/")
    const tabs = await screen.findByRole("navigation", { name: "Seções do dashboard" })

    await userEvent.click(within(tabs).getByRole("link", { name: "Tokens" }))

    expect(
      await screen.findByRole("heading", { level: 2, name: "Tokens de API" }),
    ).toBeInTheDocument()
    expect(window.location.search).toBe("?aba=tokens")
    const tokenTabs = screen.getByRole("navigation", { name: "Seções do dashboard" })
    expect(within(tokenTabs).getByRole("link", { name: "Tokens" })).toHaveAttribute(
      "aria-current",
      "page",
    )
  })

  it("aponta para a documentação do servidor MCP", async () => {
    signedIn()
    await openTokens()

    expect(screen.getByRole("link", { name: "Como conectar um agente" })).toHaveAttribute(
      "href",
      "https://lpdata.io/mcp-server",
    )
  })
})

describe("lista de tokens", () => {
  it("mostra só os tokens do usuário, com nome, criação e último uso, sem o valor", async () => {
    fakeApi.createUser(OTHER_EMAIL, "outra-senha")
    fakeApi.createApiToken(OTHER_EMAIL, "De outra conta")
    signedIn()
    fakeApi.createApiToken(EMAIL, "Claude Code no notebook", {
      createdAt: "2026-11-02T12:00:00Z",
      lastUsedAt: "2026-12-05T15:30:00Z",
    })
    fakeApi.createApiToken(EMAIL, "Script de deploy", { createdAt: "2026-12-01T12:00:00Z" })
    await openTokens()

    const items = within(tokensList()).getAllByRole("listitem")
    // Os mais novos primeiro.
    expect(items[0]).toHaveTextContent("Script de deploy")
    expect(items[0]).toHaveTextContent("Criado em 01/12/2026")
    expect(items[0]).toHaveTextContent("Nunca usado")
    expect(items[1]).toHaveTextContent("Claude Code no notebook")
    expect(items[1]).toHaveTextContent("Criado em 02/11/2026")
    expect(items[1]).toHaveTextContent("Último uso em 05/12/2026")
    expect(screen.queryByText("De outra conta")).not.toBeInTheDocument()
    expect(document.body).not.toHaveTextContent("lpd_")
  })

  it("sem tokens, explica para que servem", async () => {
    signedIn()
    await openTokens()

    expect(screen.getByText("Você ainda não criou tokens de API.")).toBeInTheDocument()
  })

  it("erro ao listar mostra a mensagem e tenta de novo", async () => {
    signedIn()
    fakeApi.createApiToken(EMAIL, "Claude Code no notebook")
    fakeApi.server.use(
      http.get(url("/auth/api_tokens"), () => HttpResponse.error(), { once: true }),
    )
    renderApp("/?aba=tokens")

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Sem conexão com a API. Confira sua internet.",
    )
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }))

    expect(await screen.findByText("Claude Code no notebook")).toBeInTheDocument()
  })
})

describe("criar", () => {
  it("mostra o token uma única vez, com botão de copiar, e ele entra na lista", async () => {
    const user = userEvent.setup()
    signedIn()
    await openTokens()

    await createToken("Claude Code no notebook")

    const reveal = await screen.findByRole("dialog", { name: "Token criado" })
    const [created] = fakeApi.apiTokens()
    expect(within(reveal).getByText(created.token)).toBeInTheDocument()
    expect(reveal).toHaveTextContent("não vai aparecer de novo")
    expect(fakeApi.requests("POST", "/auth/api_tokens")[0].body).toEqual({
      api_token: { name: "Claude Code no notebook" },
    })

    await user.click(within(reveal).getByRole("button", { name: "Copiar token" }))
    expect(await navigator.clipboard.readText()).toBe(created.token)

    await user.click(within(reveal).getByRole("button", { name: "Copiei o token" }))
    expect(screen.queryByRole("dialog", { name: "Token criado" })).not.toBeInTheDocument()
    expect(within(tokensList()).getByText("Claude Code no notebook")).toBeInTheDocument()
    expect(document.body).not.toHaveTextContent(created.token)
  })

  it("depois de sair da tela, o token não aparece mais", async () => {
    signedIn()
    const first = renderApp("/?aba=tokens")
    await screen.findByRole("heading", { level: 2, name: "Tokens de API" })
    await createToken("Claude Code no notebook")
    await screen.findByRole("dialog", { name: "Token criado" })
    const [created] = fakeApi.apiTokens()
    first.unmount()

    renderApp("/?aba=tokens")
    await screen.findByText("Claude Code no notebook")

    expect(document.body).not.toHaveTextContent(created.token)
  })

  it("nome em branco mostra o erro no dialog, que continua aberto", async () => {
    signedIn()
    await openTokens()

    await createToken("   ")

    const dialog = screen.getByRole("dialog", { name: "Novo token" })
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Dê um nome ao token, como o lugar onde ele vai ser usado.",
    )
    expect(fakeApi.apiTokens()).toHaveLength(0)
  })
})

describe("revogar", () => {
  it("pede confirmação avisando que quem usa o token para na hora, e remove da lista", async () => {
    signedIn()
    const token = fakeApi.createApiToken(EMAIL, "Claude Code no notebook")
    fakeApi.createApiToken(EMAIL, "Script de deploy")
    await openTokens()

    await userEvent.click(screen.getByRole("button", { name: "Revogar Claude Code no notebook" }))
    const dialog = screen.getByRole("dialog", { name: "Revogar token" })
    expect(dialog).toHaveTextContent("Claude Code no notebook")
    expect(dialog).toHaveTextContent("param de funcionar na hora")
    await userEvent.click(within(dialog).getByRole("button", { name: "Revogar" }))

    await vi.waitFor(() =>
      expect(within(tokensList()).queryByText("Claude Code no notebook")).not.toBeInTheDocument(),
    )
    expect(within(tokensList()).getByText("Script de deploy")).toBeInTheDocument()
    expect(fakeApi.requests("DELETE", `/auth/api_tokens/${token.id}`)).toHaveLength(1)
    expect(fakeApi.apiTokens().map(({ name }) => name)).toEqual(["Script de deploy"])
  })
})
