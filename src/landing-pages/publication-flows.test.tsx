// Testes de integração da publicação de uma landing page (#13): identificador público, hosts
// permitidos e o que a Aplicação Consumidora recebe. O app inteiro contra a API simulada.
import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { REFRESH_TOKEN_KEY } from "@/session/session"
import { fakeApi } from "@/test/fake-api"
import { renderApp } from "@/test/render-app"

const EMAIL = "owner@example.com"
const DOCUMENT = { hero: { title: { value: "Olá", type: "string" } } }

beforeAll(() => fakeApi.server.listen({ onUnhandledFrame: "error" }))
afterEach(() => {
  fakeApi.server.resetHandlers()
  fakeApi.reset()
  localStorage.clear()
})
afterAll(() => fakeApi.server.close())

// Abre a landing page já com sessão, na aba de publicação.
async function openPublication() {
  fakeApi.createUser(EMAIL, "senha-secreta")
  localStorage.setItem(REFRESH_TOKEN_KEY, fakeApi.openSession(EMAIL))
  const page = fakeApi.createLandingPage(EMAIL, "Lançamento", DOCUMENT)
  renderApp(`/landing-pages/${page.id}`)
  await userEvent.click(await screen.findByRole("link", { name: "Publicação" }))
  return page
}

function publicUrlOf(publicId: number) {
  return `https://api.test.lpdata.io/landing_pages/${publicId}`
}

// A lista só existe com hosts: depois de adicionar, ela aparece quando a resposta do PATCH chega,
// por isso a busca espera (#28).
function findHostsList() {
  return screen.findByRole("list", { name: "Hosts permitidos" })
}

function hostsShown() {
  return within(screen.getByRole("list", { name: "Hosts permitidos" }))
    .queryAllByRole("listitem")
    .map((item) => item.firstChild?.textContent)
}

async function addHost(text: string) {
  await userEvent.type(screen.getByLabelText("Adicionar Host"), text)
  await userEvent.click(screen.getByRole("button", { name: "Adicionar host" }))
}

function patches(id: number) {
  return fakeApi.requests("PATCH", `/manage/landing_pages/${id}`)
}

describe("abas", () => {
  it("abre em Conteúdo, e a aba Publicação fica no endereço", async () => {
    const page = await openPublication()

    expect(window.location.search).toBe("?aba=publicacao")
    expect(screen.getByRole("link", { name: "Publicação" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByText(publicUrlOf(page.public_id))).toBeInTheDocument()

    await userEvent.click(screen.getByRole("link", { name: "Conteúdo" }))

    expect(window.location.search).toBe("")
    expect(screen.queryByText(publicUrlOf(page.public_id))).not.toBeInTheDocument()
  })

  it("voltar leva à lista", async () => {
    await openPublication()

    await userEvent.click(screen.getByRole("link", { name: "Voltar" }))

    expect(await screen.findByRole("heading", { level: 2, name: "Páginas" })).toBeInTheDocument()
  })
})

describe("URL pública", () => {
  it("mostra só a URL, copia e abre em nova aba", async () => {
    const user = userEvent.setup()
    const page = await openPublication()
    const url = publicUrlOf(page.public_id)

    expect(screen.getByText(url)).toBeInTheDocument()
    const open = screen.getByRole("link", { name: "Abrir em nova aba" })
    expect(open).toHaveAttribute("href", url)
    expect(open).toHaveAttribute("target", "_blank")

    await user.click(screen.getByRole("button", { name: "Copiar URL pública" }))
    expect(await navigator.clipboard.readText()).toBe(url)
    // O tooltip, que é o nome do botão, confirma a cópia.
    expect(screen.getByRole("button", { name: "Copiado" })).toBeInTheDocument()
  })

  it("a informação explica o identificador e abre a documentação", async () => {
    const page = await openPublication()

    const info = screen.getByRole("link", { name: "Sobre a URL pública" })

    expect(info).toHaveAccessibleDescription(new RegExp(`fim da URL: ${page.public_id}\\.`))
    expect(info).toHaveAccessibleDescription(/Clique para ver na documentação\.$/)
    expect(info).toHaveAttribute("href", "https://lpdata.io/public-content")
    expect(info).toHaveAttribute("target", "_blank")
  })
})

describe("hosts permitidos", () => {
  it("adicionar grava só allowed_hosts, sem alterar current_data", async () => {
    const page = await openPublication()
    expect(screen.getByText("Nenhum host cadastrado.")).toBeInTheDocument()

    await addHost("example.com")

    expect(await within(await findHostsList()).findByText("example.com")).toBeInTheDocument()
    expect(patches(page.id)[0].body).toEqual({ landing_page: { allowed_hosts: ["example.com"] } })
    expect(screen.getByLabelText("Adicionar Host")).toHaveValue("")

    await addHost("localhost:5173")

    await within(await findHostsList()).findByText("localhost:5173")
    expect(hostsShown()).toEqual(["example.com", "localhost:5173"])
    expect(fakeApi.landingPages()[0].allowed_hosts).toEqual(["example.com", "localhost:5173"])
    expect(fakeApi.landingPages()[0].current_data).toEqual(DOCUMENT)
  })

  it("de uma URL colada, grava só o host", async () => {
    const page = await openPublication()

    await addHost("https://Loja.Example.com:8443/promo?x=1")

    await within(await findHostsList()).findByText("loja.example.com:8443")
    expect(patches(page.id)[0].body).toEqual({
      landing_page: { allowed_hosts: ["loja.example.com:8443"] },
    })
  })

  it("remover grava a lista sem o host, sem alterar current_data", async () => {
    fakeApi.createUser(EMAIL, "senha-secreta")
    localStorage.setItem(REFRESH_TOKEN_KEY, fakeApi.openSession(EMAIL))
    const page = fakeApi.createLandingPage(EMAIL, "Lançamento", DOCUMENT)
    fakeApi.landingPages()[0].allowed_hosts = ["example.com", "localhost:5173"]
    renderApp(`/landing-pages/${page.id}?aba=publicacao`)

    await userEvent.click(await screen.findByRole("button", { name: "Remover example.com" }))

    expect(await within(await findHostsList()).findByText("localhost:5173")).toBeInTheDocument()
    expect(hostsShown()).toEqual(["localhost:5173"])
    expect(patches(page.id)[0].body).toEqual({
      landing_page: { allowed_hosts: ["localhost:5173"] },
    })
    expect(fakeApi.landingPages()[0].current_data).toEqual(DOCUMENT)
  })

  it("host repetido avisa sem chamar a API", async () => {
    const page = await openPublication()
    await addHost("example.com")
    await within(await findHostsList()).findByText("example.com")

    await addHost("EXAMPLE.com")

    expect(await screen.findByRole("alert")).toHaveTextContent("example.com já está na lista.")
    expect(patches(page.id)).toHaveLength(1)
  })

  it("a informação explica que os hosts mudam o limite, não quem lê, e abre a documentação", async () => {
    await openPublication()

    const info = screen.getByRole("link", { name: "Sobre os hosts permitidos" })

    expect(info).toHaveAccessibleDescription(/qualquer origem/)
    expect(info).toHaveAccessibleDescription(/limite de leituras maior/)
    expect(info).toHaveAccessibleDescription(/Clique para ver na documentação\.$/)
    expect(info).toHaveAttribute("href", "https://lpdata.io/landing-pages#hosts-permitidos")
  })
})
